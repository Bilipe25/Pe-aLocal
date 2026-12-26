// @vitest-environment node
import { randomBytes, randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { STORE_PLANS } from '@/domain/entitlements/plans';
import { SIGNUP_METADATA_KEY } from '@/schemas/self-signup';

import { DEFAULT_PUSH_PREFERENCES } from '@/domain/notifications/push';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Faturas automáticas, avisos e pausa contra um Postgres de verdade, com datas
// simuladas. Só roda com BILLING_TEST_DATABASE_URL apontando para um banco local
// descartável, e não divide o banco com outro arquivo: a tarefa olha todas as lojas.
const databaseUrl = resolveTestDatabaseUrl(process.env.BILLING_TEST_DATABASE_URL);

const mocks = vi.hoisted(() => ({
  session: null as Record<string, unknown> | null,
  send: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/server/services/auth.service', () => ({
  validateCurrentSession: async () => mocks.session,
}));
vi.mock('next/cache', () => ({ unstable_cache: <T>(read: T) => read }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/server/services/web-push-sender', () => ({
  sendWebPushNotification: mocks.send,
  webPushFailure: () => ({ statusCode: 410, revoked: true }),
}));
vi.mock('@/server/database/client', async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('@prisma/client');
  let client: InstanceType<typeof PrismaClient> | undefined;
  return {
    getDb: () =>
      (client ??= new PrismaClient({
        adapter: new PrismaPg({ connectionString: process.env.BILLING_TEST_DATABASE_URL, max: 5 }),
      })),
  };
});

/** Meio-dia em São Paulo. */
const at = (day: string) => new Date(`${day}T15:00:00Z`);
const dayOf = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
const DAYS = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;

describe.skipIf(!databaseUrl)('ciclo da cobrança', { timeout: 20_000 }, async () => {
  if (!databaseUrl) return;
  const { getDb } = await import('@/server/database/client');
  const { runStoreBillingCycle } = await import('@/server/services/store-billing-cycle.service');
  const { setStoreBillingSituation } =
    await import('@/server/services/store-billing-situation.service');
  const invoices = await import('@/server/services/store-invoice.service');
  const settings = await import('@/server/services/platform-billing-settings.service');
  const { setSitePlanPrice, savePlatformPlan } = settings;
  const { getSiteOffer } = await import('@/server/queries/site-offer');
  const availability = await import('@/server/services/store-availability.service');
  const owner = await import('@/server/services/owner-billing.service');
  const { createOrder } = await import('@/server/repositories/order.repository');
  const { calculateCheckoutQuote } = await import('@/server/services/checkout-quote.service');
  const { transitionOrderInTransaction } = await import('@/server/services/order-workflow.service');
  const { completeSelfSignup } = await import('@/server/services/self-signup.service');
  const { createStoreForTenant } = await import('@/server/services/tenant.service');
  const db = getDb();
  const push = {} as never;

  let adminId = '';
  let ownerId = '';
  let scope = { tenantId: '', storeId: '' };
  let productId = '';
  let tableId = '';
  let tableToken = '';

  const asAdmin = () => {
    mocks.session = { userId: adminId, platformRole: 'SUPER_ADMIN', tenantRole: null };
  };
  const asOwner = () => {
    mocks.session = {
      userId: ownerId,
      platformRole: 'USER',
      tenantRole: 'OWNER',
      tenantId: scope.tenantId,
      permissionOverrides: {},
    };
  };
  async function createUser() {
    const id = randomUUID();
    await db.user.create({ data: { id, name: 'Pessoa', email: `${id}@exemplo.com` } });
    return id;
  }

  /** Loja aberta o dia todo, com um produto, uma mesa e o celular do dono e do atendente. */
  async function createStore() {
    const storeId = randomUUID();
    const tenant = await db.tenant.create({
      data: {
        name: 'Teste',
        status: 'ACTIVE',
        stores: {
          create: {
            id: storeId,
            name: 'Loja',
            slug: storeId,
            status: 'OPEN',
            isActive: true,
            phone: '79998601651',
            settings: {
              create: {
                pickupEnabled: true,
                deliveryEnabled: false,
                acceptsPix: false,
                acceptsCash: true,
                minOrderValue: 0,
              },
            },
            address: {
              create: {
                street: 'Rua A',
                number: '1',
                neighborhood: 'Centro',
                city: 'Aracaju',
                state: 'SE',
                zipCode: '49000000',
              },
            },
            openingHours: {
              create: DAYS.map((dayOfWeek) => ({
                dayOfWeek,
                openTime: '00:00',
                closeTime: '23:59',
                isActive: true,
              })),
            },
          },
        },
      },
    });
    const ids = { tenantId: tenant.id, storeId };
    await db.storeEntitlement.create({
      data: { ...ids, posEnabled: true, dineInQrEnabled: true },
    });
    const category = await db.category.create({ data: { ...ids, name: 'Lanches' } });
    const product = await db.product.create({
      data: { ...ids, categoryId: category.id, name: 'X-Burger', basePrice: 2500 },
    });
    productId = product.id;
    tableToken = randomBytes(32).toString('base64url');
    const table = await db.storeDiningTable.create({
      data: { ...ids, label: 'Mesa 1', labelNormalized: 'mesa 1', publicToken: tableToken },
    });
    tableId = table.id;
    for (const role of ['OWNER', 'ATTENDANT'] as const) {
      const userId = await createUser();
      if (role === 'OWNER') ownerId = userId;
      await db.tenantMember.create({ data: { tenantId: tenant.id, userId, role } });
      const device = randomUUID();
      const subscription = await db.webPushSubscription.create({
        data: {
          endpoint: `https://push.test/${role}/${device}`,
          endpointHash: randomBytes(32).toString('hex'),
          p256dh: 'p',
          auth: 'a',
          origin: 'https://pedidolocal.test',
        },
      });
      await db.storeStaffPushSubscription.create({
        data: { ...ids, userId, webPushSubscriptionId: subscription.id },
      });
    }
    return ids;
  }

  const cycle = (day: string) => runStoreBillingCycle(push, at(day));
  const subscription = () =>
    db.storeSubscription.findUniqueOrThrow({ where: { storeId: scope.storeId } });
  const storeInvoices = async () =>
    (
      await db.storeInvoice.findMany({
        where: { storeId: scope.storeId },
        orderBy: { dueOn: 'asc' },
      })
    ).map(({ periodKey, dueOn, amountCents, status }) => ({
      periodKey,
      dueOn: dayOf(dueOn),
      amountCents,
      status,
    }));
  const notices = () => mocks.send.mock.calls.map(([, call]) => call.payload.notification.title);
  const stateOn = async (day: string) =>
    (
      await availability.getEffectiveStoreAvailabilityForTenant(scope.tenantId, scope.storeId, {
        now: at(day),
      })
    ).state;
  const invoice = () => db.storeInvoice.findFirstOrThrow({ where: { storeId: scope.storeId } });
  const setTrial = (trialEndsOn: string, now: string) =>
    setStoreBillingSituation(scope, { situation: 'TRIAL', trialEndsOn }, at(now));
  const charge = (nextDueOn: string, now: string) =>
    setStoreBillingSituation(scope, { situation: 'ACTIVE', nextDueOn }, at(now));

  const items = () => [{ lineId: randomUUID(), productId, quantity: 1, notes: '', optionIds: [] }];
  type Channel = 'CARDAPIO' | 'PDV' | 'MESA';
  async function placeOrder(channel: Channel) {
    const slug = scope.storeId;
    const table = await db.storeDiningTable.findUniqueOrThrow({ where: { id: tableId } });
    const quoteInput =
      channel === 'MESA'
        ? { modality: 'DINE_IN' as const, items: items() }
        : { modality: 'PICKUP' as const, items: items() };
    const quote = await calculateCheckoutQuote(
      slug,
      quoteInput as never,
      {
        ...(channel === 'PDV' ? { channel: 'POS' as const } : {}),
        ...(channel === 'MESA' ? { diningTable: table } : {}),
      } as never,
    );
    const input = {
      ...quoteInput,
      customerName: 'Cliente',
      customerPhone: '(79) 99860-1651',
      paymentMethod: 'CASH',
      notes: '',
      expectedQuoteFingerprint: quote!.quoteFingerprint,
      idempotencyKey: randomUUID(),
      saveCustomerData: false,
      ...(channel === 'CARDAPIO' ? { identityMode: 'VISITOR' } : { paidNow: false }),
    } as never;
    if (channel === 'PDV') return createOrder({ input, pos: staff() });
    if (channel === 'MESA') return createOrder({ input, tableToken });
    return createOrder({ input, storeSlug: slug });
  }
  const staff = () => ({
    ...scope,
    userId: ownerId,
    userName: 'Pessoa',
    canConfirmPayment: true,
    canRefundPayment: false,
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    // Lojas de testes anteriores saem da conta sem apagar nada.
    await db.storeSubscription.updateMany({
      data: { billingSituation: 'EXEMPT', pausesOn: null },
    });
    await db.storeInvoice.updateMany({
      where: { status: 'PENDING' },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    adminId = await createUser();
    scope = await createStore();
    asAdmin();
    await db.platformPlan.update({ where: { id: 'monthly' }, data: { monthlyPriceCents: 4990 } });
    await setSitePlanPrice('PROFESSIONAL', { monthlyPriceCents: 4490 });
    await db.platformBillingSettings.update({
      where: { id: 'default' },
      data: {
        pixKeyType: 'EMAIL',
        pixKey: 'pix@pedidolocal.test',
        pixRecipientName: 'PedidoLocal',
        overdueDaysToPause: 7,
        autoPauseEnabled: true,
        autoPauseEnabledOn: new Date('2026-01-01'),
      },
    });
  });
  afterEach(() => vi.useRealTimers());

  it('loja em teste: avisa 5 dias antes, cria a primeira fatura no fim e só uma', async () => {
    await setTrial('2027-01-04', '2026-12-05');
    await cycle('2026-12-29');
    expect(notices()).toEqual([]);
    await cycle('2026-12-30');
    await cycle('2026-12-30');
    await cycle('2027-01-03');
    expect(notices()).toEqual(['Seu teste grátis termina em 5 dias']);
    expect(await storeInvoices()).toEqual([]);

    // Duas execuções ao mesmo tempo, no dia em que o teste acaba.
    await Promise.all([cycle('2027-01-04'), cycle('2027-01-04')]);
    await cycle('2027-01-04');
    const first = {
      periodKey: '2027-01',
      dueOn: '2027-01-07',
      amountCents: 4990,
      status: 'PENDING',
    };
    expect(await storeInvoices()).toEqual([first]);
    expect(await subscription()).toMatchObject({ billingSituation: 'ACTIVE', billingDay: 7 });

    await cycle('2027-01-30');
    expect(await storeInvoices()).toHaveLength(1);
    // Novo preço vale só para a próxima.
    await db.platformPlan.update({ where: { id: 'monthly' }, data: { monthlyPriceCents: 5990 } });
    await cycle('2027-01-31');
    expect(await storeInvoices()).toEqual([
      first,
      { periodKey: '2027-02', dueOn: '2027-02-07', amountCents: 5990, status: 'PENDING' },
    ]);
  });

  it('dia 31 e virada do ano seguem o dia fixo', async () => {
    await charge('2026-12-31', '2026-12-01');
    for (const day of ['2026-12-24', '2027-01-24', '2027-02-21', '2027-03-24']) await cycle(day);
    expect((await storeInvoices()).map(({ dueOn }) => dueOn)).toEqual([
      '2026-12-31',
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ]);
  });

  it.each([
    ['valor', () => db.platformPlan.updateMany({ data: { monthlyPriceCents: null } })],
    ['chave Pix', () => db.platformBillingSettings.updateMany({ data: { pixKey: null } })],
    [
      'recebedor',
      () => db.platformBillingSettings.updateMany({ data: { pixRecipientName: null } }),
    ],
  ])('sem %s não cria fatura', async (_name, remove) => {
    await setTrial('2027-01-04', '2026-12-05');
    await remove();
    await cycle('2027-01-10');
    expect(await storeInvoices()).toEqual([]);
    expect(await subscription()).toMatchObject({ billingSituation: 'TRIAL' });
  });

  it('mês que ficou para trás não vira duas faturas juntas, e a loja ganha prazo', async () => {
    await charge('2027-01-07', '2027-01-01');
    await cycle('2027-03-20');
    expect(await storeInvoices()).toEqual([
      { periodKey: '2027-03', dueOn: '2027-03-23', amountCents: 4990, status: 'PENDING' },
    ]);
    expect(dayOf((await subscription()).nextDueOn)).toBe('2027-04-07');
  });

  it('avisa o dono no vencimento, 3 dias depois e na véspera; pausa no 8º dia de atraso', async () => {
    await charge('2027-01-07', '2027-01-01');
    for (let day = 1; day <= 16; day += 1) {
      const date = `2027-01-${String(day).padStart(2, '0')}`;
      await cycle(date);
      await cycle(date);
    }
    expect(notices()).toEqual([
      'Sua fatura vence hoje',
      'Sua fatura está atrasada',
      'Sua loja será pausada amanhã',
    ]);
    // O atendente também recebe avisos de pedido, mas nunca os de cobrança.
    expect(mocks.send.mock.calls.every(([, call]) => call.endpoint.includes('/OWNER/'))).toBe(true);
    expect(await stateOn('2027-01-14')).toBe('OPEN');
    expect(await stateOn('2027-01-15')).toBe('ON_HOLD');
    // Meia-noite em São Paulo, não em UTC.
    const midnight = (time: string) =>
      availability.getEffectiveStoreAvailabilityForTenant(scope.tenantId, scope.storeId, {
        now: new Date(time),
      });
    expect((await midnight('2027-01-15T02:59:00Z')).state).not.toBe('ON_HOLD');
    expect((await midnight('2027-01-15T03:00:00Z')).state).toBe('ON_HOLD');
  });

  it('com a central ligada, só a véspera da pausa sai por aqui, sem valor e se a pessoa quiser', async () => {
    vi.stubEnv('STORE_NOTIFICATIONS_ENABLED', 'true');
    try {
      await charge('2027-01-07', '2027-01-01');
      for (const day of ['01', '07', '10', '14']) await cycle(`2027-01-${day}`);
      expect(notices()).toEqual(['Sua loja será pausada amanhã']);
      expect(JSON.stringify(mocks.send.mock.calls)).not.toMatch(/R\$/);
      await db.notificationPreference.create({
        data: {
          tenantId: scope.tenantId,
          userId: ownerId,
          ...DEFAULT_PUSH_PREFERENCES,
          billing: false,
        },
      });
      await db.storeBillingEvent.deleteMany({
        where: { storeId: scope.storeId, type: 'NOTICE_PAUSE_TOMORROW' },
      });
      await cycle('2027-01-14');
      expect(notices()).toHaveLength(1);
    } finally {
      vi.stubEnv('STORE_NOTIFICATIONS_ENABLED', 'false');
    }
  });

  it('de madrugada só avisa pagamento não encontrado', async () => {
    await charge('2027-01-07', '2027-01-01');
    await cycle('2027-01-01');
    await runStoreBillingCycle(push, new Date('2027-01-07T04:00:00Z'));
    expect(notices()).toEqual([]);
    asOwner();
    await invoices.reportInvoicePayment((await invoice()).id, at('2027-01-14'));
    await cycle('2027-01-20');
    expect(notices()).toEqual([]);
    expect(await stateOn('2027-01-20')).toBe('OPEN');

    asAdmin();
    await invoices.rejectReportedPayment((await invoice()).id, at('2027-01-20'));
    // O evento guarda a hora real; o ciclo olha as últimas 24 horas.
    await db.storeBillingEvent.updateMany({
      where: { storeId: scope.storeId, type: 'PAYMENT_NOT_FOUND' },
      data: { createdAt: at('2027-01-20') },
    });
    await runStoreBillingCycle(push, new Date('2027-01-21T04:00:00Z'));
    await runStoreBillingCycle(push, new Date('2027-01-21T04:10:00Z'));
    expect(notices()).toEqual(['Não encontramos seu pagamento']);
    expect(await stateOn('2027-01-22')).toBe('OPEN');
    expect(await stateOn('2027-01-23')).toBe('ON_HOLD');
  });

  it.each(['CARDAPIO', 'PDV', 'MESA'] as const)(
    'loja pausada recusa pedido novo no servidor: %s',
    async (channel) => {
      await charge('2027-01-07', '2027-01-01');
      await cycle('2027-01-01');
      vi.useFakeTimers({ toFake: ['Date'], now: at('2027-01-14') });
      const before = await placeOrder(channel);
      expect(before.created).toBe(true);

      vi.setSystemTime(at('2027-01-15'));
      await expect(placeOrder(channel)).rejects.toMatchObject({
        code: 'STORE_UNAVAILABLE',
        message: 'Loja fechada no momento.',
      });
      // O pedido que já estava aberto segue até o fim.
      const open = await db.order.findUniqueOrThrow({ where: { id: before.id } });
      const next = open.status === 'PENDING' ? 'CONFIRMED' : 'PREPARING';
      await db.$transaction((tx) =>
        transitionOrderInTransaction(
          tx,
          staff(),
          { orderId: open.id, expectedVersion: open.version },
          next,
        ),
      );
      expect((await db.order.findUniqueOrThrow({ where: { id: open.id } })).status).toBe(next);

      // Pagamento confirmado: volta na hora.
      await invoices.markInvoicePaid(
        (await invoice()).id,
        { paidOn: '2027-01-15' },
        at('2027-01-15'),
      );
      expect((await placeOrder(channel)).created).toBe(true);
      expect(await db.order.count({ where: { storeId: scope.storeId } })).toBe(2);
    },
  );

  it('"Já paguei" com a loja pausada a devolve na hora', async () => {
    await charge('2027-01-07', '2027-01-01');
    await cycle('2027-01-01');
    asOwner();
    expect(await owner.getOwnerBillingNotice(scope.storeId, at('2027-01-15'))).toMatchObject({
      kind: 'PAUSED',
      invoice: { periodKey: '2027-01' },
    });
    await invoices.reportInvoicePayment((await invoice()).id, at('2027-01-15'));
    expect(await stateOn('2027-01-15')).toBe('OPEN');
    expect(await owner.getOwnerBillingNotice(scope.storeId, at('2027-01-15'))).toBeNull();
  });

  it('a vitrine não recebe nada que fale de cobrança', async () => {
    await charge('2027-01-07', '2027-01-01');
    await cycle('2027-01-01');
    const publicInput = (day: string) =>
      availability.getPublicStoreAvailabilityInputForTenant(scope.tenantId, scope.storeId, {
        now: at(day),
      });
    expect(await publicInput('2027-01-14')).not.toHaveProperty('onHoldFrom');
    const paused = JSON.stringify(await publicInput('2027-01-15'));
    expect(paused).toContain('onHoldFrom');
    expect(paused).not.toMatch(/bill|invoice|fatura|mensalidade|pagamento|pausesOn/i);
  });

  it('chave desligada não pausa ninguém; ao ligar, sobram 2 dias inteiros e um aviso', async () => {
    await settings.setAutoPause(false, at('2027-01-10'));
    await charge('2027-01-07', '2027-01-01');
    await cycle('2027-01-01');
    await cycle('2027-02-20');
    expect(await stateOn('2027-02-20')).toBe('OPEN');
    mocks.send.mockClear();

    expect((await settings.getPlatformBillingSettings(at('2027-02-20'))).pausing).toEqual({
      on: '2027-02-23',
      names: ['Loja'],
    });
    const affected = await settings.setAutoPause(true, at('2027-02-20'));
    expect(affected.map(({ id }) => id)).toEqual([scope.storeId]);
    // Ligar de novo não recomeça a contagem.
    await settings.setAutoPause(true, at('2027-02-22'));
    await cycle('2027-02-21');
    expect(notices()).not.toContain('Sua loja será pausada amanhã');
    await cycle('2027-02-22');
    expect(notices()).toContain('Sua loja será pausada amanhã');
    expect(await stateOn('2027-02-22')).toBe('OPEN');
    expect(await stateOn('2027-02-23')).toBe('ON_HOLD');
    await settings.setAutoPause(false, at('2027-02-23'));
    expect(await stateOn('2027-02-23')).toBe('OPEN');
  });

  it('só o Super Admin liga a chave, e só com o Pix cadastrado', async () => {
    asOwner();
    await expect(settings.setAutoPause(false)).rejects.toThrow();
    asAdmin();
    await settings.setAutoPause(false);
    await db.platformBillingSettings.updateMany({ data: { pixKey: null } });
    await expect(settings.setAutoPause(true)).rejects.toThrow('chave Pix');
  });

  it('diminuir o prazo não pausa ninguém de surpresa', async () => {
    await charge('2027-01-07', '2027-01-01');
    await cycle('2027-01-01');
    await settings.updatePlatformBillingSettings(
      {
        pixKeyType: 'EMAIL',
        pixKey: 'pix@pedidolocal.test',
        pixRecipientName: 'PedidoLocal',
        trialDays: 30,
        firstInvoiceDays: 3,
        overdueDaysToPause: 1,
      },
      at('2027-01-12'),
    );
    expect(await stateOn('2027-01-14')).toBe('OPEN');
    expect(await stateOn('2027-01-15')).toBe('ON_HOLD');
  });

  it('lojas atuais: nenhuma é cobrada, avisada, pausada ou perde o teste', async () => {
    const legacy = { planKey: 'COMPLETE', monthlyPriceCents: 5000 };
    // Os quatro casos de hoje, gravados só com as colunas antigas.
    const shapes = [
      { trialEndsAt: at('2027-02-01') },
      { trialEndsAt: at('2026-12-01') },
      { trialEndsAt: at('2026-12-01'), paidThrough: at('2027-01-20') },
      null,
    ];
    const stores = [];
    for (const shape of shapes) {
      const store = await createStore();
      if (shape) await db.storeSubscription.create({ data: { ...store, ...legacy, ...shape } });
      stores.push(store);
    }
    const storeIds = stores.map(({ storeId }) => storeId);
    const read = () =>
      db.storeSubscription.findMany({
        where: { storeId: { in: storeIds } },
        orderBy: { storeId: 'asc' },
      });
    const before = await read();
    expect(before).toHaveLength(3);
    expect(before.every(({ billingSituation }) => billingSituation === 'EXEMPT')).toBe(true);

    for (const day of ['2027-01-14', '2027-01-25', '2027-02-10', '2027-06-14']) await cycle(day);
    expect(await read()).toEqual(before);
    expect(await db.storeInvoice.count({ where: { storeId: { in: storeIds } } })).toBe(0);
    expect(notices()).toEqual([]);
    for (scope of stores) expect(await stateOn('2027-06-14')).toBe('OPEN');
  });

  const signUp = async (day: string) => {
    const id = randomUUID();
    const result = await completeSelfSignup(
      {
        id,
        email: `${id}@exemplo.com`,
        email_confirmed_at: at(day).toISOString(),
        user_metadata: {
          name: 'Dona Nova',
          [SIGNUP_METADATA_KEY]: {
            storeName: `Loja ${id.slice(0, 8)}`,
            phone: '5579998601651',
            plan: 'PROFESSIONAL',
          },
        },
      } as never,
      at(day),
    );
    if (result.status !== 'CREATED') throw new Error(result.status);
    const store = await db.store.findUniqueOrThrow({ where: { id: result.storeId } });
    const member = await db.tenantMember.findFirstOrThrow({ where: { tenantId: store.tenantId } });
    scope = { tenantId: store.tenantId, storeId: store.id };
    ownerId = member.userId;
  };

  it('loja nova pelo site: 30 dias grátis, aviso, primeira fatura e pagamento', async () => {
    await signUp('2026-12-05');
    const created = await subscription();
    expect(created).toMatchObject({
      billingSituation: 'TRIAL',
      planId: 'site-professional',
      billingDay: 7,
      planKey: 'PROFESSIONAL',
    });
    expect([created.trialStartsOn, created.trialEndsOn, created.nextDueOn].map(dayOf)).toEqual([
      '2026-12-05',
      '2027-01-04',
      '2027-01-07',
    ]);

    asOwner();
    const noticeOn = (day: string) => owner.getOwnerBillingNotice(scope.storeId, at(day));
    expect(await noticeOn('2026-12-29')).toBeNull();
    expect(await noticeOn('2026-12-30')).toMatchObject({ kind: 'TRIAL_ENDING' });
    await cycle('2027-01-03');
    expect(await storeInvoices()).toEqual([]);
    await cycle('2027-01-04');
    expect(await storeInvoices()).toMatchObject([{ dueOn: '2027-01-07', amountCents: 4490 }]);

    await invoices.reportInvoicePayment((await invoice()).id, at('2027-01-06'));
    asAdmin();
    await invoices.markInvoicePaid(
      (await invoice()).id,
      { paidOn: '2027-01-06' },
      at('2027-01-06'),
    );
    await cycle('2027-01-31');
    expect(await storeInvoices()).toMatchObject([
      { periodKey: '2027-01', status: 'PAID' },
      { periodKey: '2027-02', dueOn: '2027-02-07', status: 'PENDING' },
    ]);
    const events = await db.storeBillingEvent.findMany({
      where: { storeId: scope.storeId, actorId: { not: null } },
      orderBy: { createdAt: 'asc' },
      select: { type: true, actorId: true },
    });
    expect(events).toEqual([
      { type: 'SITUATION_CHANGED', actorId: ownerId },
      { type: 'PAYMENT_REPORTED', actorId: ownerId },
      { type: 'PAYMENT_CONFIRMED', actorId: adminId },
    ]);
  });

  it('preço e prazo salvos no Super Admin são os do site, do cadastro e da fatura', async () => {
    await setSitePlanPrice('PROFESSIONAL', { monthlyPriceCents: 5490 });
    await db.platformBillingSettings.updateMany({ data: { trialDays: 15 } });
    try {
      const offer = await getSiteOffer();
      expect(offer).toMatchObject({ trialDays: 15, prices: { PROFESSIONAL: 5490 } });
      await signUp('2026-12-05');
      expect(dayOf((await subscription()).trialEndsOn)).toBe('2026-12-20');
      await cycle('2026-12-20');
      expect((await storeInvoices())[0].amountCents).toBe(offer.prices.PROFESSIONAL);

      // Mudar depois não altera a fatura que já existe.
      await setSitePlanPrice('PROFESSIONAL', { monthlyPriceCents: 5990 });
      expect((await getSiteOffer()).prices.PROFESSIONAL).toBe(5990);
      expect((await storeInvoices())[0].amountCents).toBe(5490);
      expect(await db.auditLog.findMany({ where: { userId: adminId } })).toContainEqual(
        expect.objectContaining({
          entityId: 'site-professional',
          metadata: expect.objectContaining({ previousPriceCents: 5490, monthlyPriceCents: 5990 }),
        }),
      );
    } finally {
      await db.platformBillingSettings.updateMany({ data: { trialDays: 30 } });
    }
  });

  it('plano sem valor salvo: o cadastro segue, o site mantém o preço e a fatura espera', async () => {
    await signUp('2026-12-05');
    await db.platformPlan.update({
      where: { id: 'site-professional' },
      data: { monthlyPriceCents: null },
    });
    expect((await getSiteOffer()).prices.PROFESSIONAL).toBe(4000);
    await cycle('2027-01-05');
    expect(await storeInvoices()).toEqual([]);
    await setSitePlanPrice('PROFESSIONAL', { monthlyPriceCents: 4000 });
    await cycle('2027-01-05');
    expect(await storeInvoices()).toMatchObject([{ amountCents: 4000 }]);
  });

  it('só o Super Admin muda o preço do site, e ele não fica vazio', async () => {
    for (const monthlyPriceCents of [null, 0, -1, 49.9]) {
      await expect(setSitePlanPrice('ESSENTIAL', { monthlyPriceCents })).rejects.toThrow('Revise');
    }
    await expect(setSitePlanPrice('toString' as never, { monthlyPriceCents: 1 })).rejects.toThrow();
    await expect(
      savePlatformPlan('site-professional', {
        name: 'Outro',
        monthlyPriceCents: null,
        isActive: false,
      }),
    ).rejects.toThrow('Plano');
    asOwner();
    await expect(setSitePlanPrice('ESSENTIAL', { monthlyPriceCents: 1 })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('loja antiga que passa a ser cobrada usa o plano do site com os recursos dela', async () => {
    const plan = STORE_PLANS.PROFESSIONAL.entitlement;
    await db.storeEntitlement.update({
      where: { storeId: scope.storeId },
      data: plan as never,
    });
    await charge('2027-01-07', '2027-01-01');
    expect((await subscription()).planId).toBe('site-professional');
  });

  it('loja criada no Super Admin nasce em teste ou isenta, e só ele cria', async () => {
    const create = (billingSituation?: string) =>
      createStoreForTenant(scope.tenantId, {
        name: 'Filial',
        slug: `filial-${randomUUID().slice(0, 8)}`,
        billingSituation,
      });
    const situationOf = async (storeId: string) =>
      (await db.storeSubscription.findUniqueOrThrow({ where: { storeId } })).billingSituation;
    expect(await situationOf((await create('TRIAL')).storeId)).toBe('TRIAL');
    const exempt = (await create('EXEMPT')).storeId;
    expect(await situationOf(exempt)).toBe('EXEMPT');
    expect(await db.storeBillingEvent.findFirst({ where: { storeId: exempt } })).toMatchObject({
      type: 'SITUATION_CHANGED',
      actorId: adminId,
    });
    await expect(create()).rejects.toThrow();
    // Cobrar direto, sem teste, não é uma opção do cadastro.
    await expect(create('ACTIVE')).rejects.toThrow();
    asOwner();
    await expect(create('EXEMPT')).rejects.toThrow();
  });

  it('"Já paguei" na véspera da pausa segura a loja até a conferência', async () => {
    await charge('2027-01-07', '2027-01-01');
    await cycle('2027-01-01');
    asOwner();
    await invoices.reportInvoicePayment((await invoice()).id, at('2027-01-14'));
    for (const day of ['2027-01-15', '2027-01-30']) {
      await cycle(day);
      expect(await stateOn(day)).toBe('OPEN');
    }
    expect(notices()).toEqual([]);
  });

  it('dono A não vê a fatura da loja B, e gerente e atendente não abrem a cobrança', async () => {
    await charge('2027-01-07', '2027-01-01');
    await cycle('2027-01-01');
    const invoiceB = (await invoice()).id;
    const storeB = scope;
    const ownerB = ownerId;
    asOwner();
    expect((await owner.getOwnerInvoice(invoiceB)).invoice.id).toBe(invoiceB);

    scope = await createStore();
    asOwner();
    await expect(owner.getOwnerInvoice(invoiceB)).rejects.toThrow();
    await expect(owner.getOwnerBilling(storeB.storeId)).rejects.toThrow();
    await expect(owner.getOwnerBillingNotice(storeB.storeId)).rejects.toThrow();
    await expect(invoices.reportInvoicePayment(invoiceB)).rejects.toThrow();

    for (const tenantRole of ['MANAGER', 'ATTENDANT']) {
      mocks.session = {
        userId: ownerB,
        platformRole: 'USER',
        tenantRole,
        tenantId: storeB.tenantId,
        permissionOverrides: {},
      };
      await expect(owner.getOwnerInvoice(invoiceB)).rejects.toThrow();
      await expect(owner.getOwnerBilling(storeB.storeId)).rejects.toThrow();
      await expect(owner.getOwnerBillingNotice(storeB.storeId)).rejects.toThrow();
      await expect(invoices.reportInvoicePayment(invoiceB)).rejects.toThrow();
    }
  });

  it('sem avisos no celular configurados, as faturas saem do mesmo jeito', async () => {
    await charge('2027-01-07', '2027-01-01');
    await runStoreBillingCycle(null, at('2027-01-07'));
    expect(await storeInvoices()).toHaveLength(1);
    expect(mocks.send).not.toHaveBeenCalled();
    asOwner();
    expect(await owner.getOwnerBillingNotice(scope.storeId, at('2027-01-10'))).toMatchObject({
      kind: 'DUE_TODAY',
    });
  });
});
