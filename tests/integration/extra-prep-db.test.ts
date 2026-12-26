// @vitest-environment node
import { randomUUID } from 'node:crypto';

import type { TenantRole } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// "Mais tempo" contra um Postgres de verdade: painel, cotação, envio, Pix, atraso e
// fechamento da loja. Só roda com TEAM_TEST_DATABASE_URL local.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

const DAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;

const state = vi.hoisted(() => ({ authUserId: '' }));
const pusher = vi.hoisted(() => ({ stock: vi.fn(async () => undefined) }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  unstable_cache: (load: unknown) => load,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: state.authUserId } }, error: null }),
    },
  }),
}));
vi.mock('@/lib/pusher/server', () => ({
  notifyTeamAccessChanged: vi.fn(),
  triggerCatalogStockUpdated: pusher.stock,
  triggerDiningRoomUpdated: vi.fn(async () => undefined),
  triggerOrderUpdated: vi.fn(async () => undefined),
  triggerPaymentUpdated: vi.fn(async () => undefined),
}));
vi.mock('@/server/database/client', async () => {
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('@prisma/client');
  let client: InstanceType<typeof PrismaClient> | undefined;
  return {
    getDb: () =>
      (client ??= new PrismaClient({
        adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 8 }),
      })),
  };
});

describe.skipIf(!databaseUrl)('Mais tempo no banco', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  vi.stubEnv('DIRECT_URL', databaseUrl ?? '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://exemplo.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_teste');
  vi.stubEnv('TEAM_PIN_SECRET', 'segredo-de-teste-com-mais-de-32-caracteres');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const { applyExtraPrepAction, endExtraPrepAction, getExtraPrepAction } =
    await import('@/features/stores/extra-prep-actions');
  const { getExtraPrepSummary } = await import('@/server/services/extra-prep.service');
  const { saveStoreScheduleException, updateStoreHoursSettings } =
    await import('@/server/services/store-settings.service');
  const { getStorefrontStamp } = await import('@/server/queries/storefront-stamp');
  const { calculateCheckoutQuote } = await import('@/server/services/checkout-quote.service');
  const { reconcileMercadoPagoOrder } =
    await import('@/server/services/mercado-pago-payment.service');
  const { getKdsSnapshot } = await import('@/server/services/kds-query.service');
  const { getOrderBoardTemporalSummary, getOrderQueue } =
    await import('@/server/services/order-query.service');
  const { createOrder, getOrderByPublicToken } =
    await import('@/server/repositories/order.repository');
  const { promisedPrepMinutes } = await import('@/domain/orders/prep-time');
  const db = getDb();

  // Segunda-feira, 19h40 em Aracaju. Só a data é simulada; a loja fecha às 23h.
  const START = new Date('2026-12-28T22:40:00.000Z');
  const CLOSES = '2026-12-29T02:00:00.000Z';
  const at = (minutes: number) => new Date(START.getTime() + minutes * 60_000);

  type Shop = Awaited<ReturnType<typeof createShop>>;
  let shop: Shop;

  async function createShop() {
    const { id: tenantId } = await db.tenant.create({
      data: { name: 'Burger do Zé', status: 'ACTIVE' },
    });
    const { id: storeId, slug } = await db.store.create({
      data: {
        tenantId,
        name: 'Burger do Zé',
        slug: `s-${randomUUID()}`,
        status: 'OPEN',
        timeZone: 'America/Maceio',
        phone: '79998601651',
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
          create: DAYS.map((dayOfWeek) => ({ dayOfWeek, openTime: '18:00', closeTime: '23:00' })),
        },
        settings: {
          create: {
            acceptsCash: true,
            acceptsPix: false,
            pickupEnabled: true,
            deliveryEnabled: false,
            estimatedTimeMinMinutes: 30,
            estimatedTimeMaxMinutes: 40,
          },
        },
      },
    });
    const category = await db.category.create({ data: { tenantId, storeId, name: 'Lanches' } });
    const { id: productId } = await db.product.create({
      data: { tenantId, storeId, categoryId: category.id, name: 'X-Burger', basePrice: 2_000 },
    });
    return { tenantId, storeId, slug, productId };
  }

  async function as(role: TenantRole, target: Shop = shop) {
    const user = await db.user.create({
      data: {
        name: role,
        email: `${randomUUID()}@exemplo.com`,
        authUserId: randomUUID(),
        tenantMembers: { create: { tenantId: target.tenantId, role } },
      },
    });
    state.authUserId = user.authUserId!;
    return user.id;
  }

  async function apply(minutes: number, duration = 'HOUR_1') {
    const result = await applyExtraPrepAction({ storeId: shop.storeId, minutes, duration });
    if (!result.success) throw new Error(result.error.message);
    return result.data;
  }
  const summary = () => getExtraPrepSummary(shop, new Date());
  const version = async () =>
    (await db.store.findUniqueOrThrow({ where: { id: shop.storeId } })).configurationVersion;
  const changes = async () =>
    (
      await db.auditLog.findMany({
        where: { storeId: shop.storeId },
        orderBy: { createdAt: 'asc' },
      })
    )
      .filter((row) => (row.metadata as { section?: string } | null)?.section === 'extra-prep')
      .map((row) => [row.userId, (row.metadata as { change: string }).change]);

  const lineId = randomUUID();
  const items = () => [
    { lineId, productId: shop.productId, quantity: 1, notes: '', optionIds: [] as string[] },
  ];
  const quote = async () =>
    (await calculateCheckoutQuote(shop.slug, { modality: 'PICKUP', items: items() }))!;
  const range = async () => {
    const { estimatedMinMinutes, estimatedMaxMinutes } = await quote();
    return [estimatedMinMinutes, estimatedMaxMinutes];
  };
  const send = async (fingerprint?: string) =>
    createOrder({
      storeSlug: shop.slug,
      input: {
        modality: 'PICKUP',
        items: items(),
        customerName: 'Maria',
        customerPhone: '(79) 99860-1651',
        paymentMethod: 'CASH',
        notes: '',
        expectedQuoteFingerprint: fingerprint ?? (await quote()).quoteFingerprint,
        idempotencyKey: randomUUID(),
        saveCustomerData: false,
        identityMode: 'VISITOR',
      },
    } as unknown as Parameters<typeof createOrder>[0]);
  const saved = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
  const promise = async (id: string) => {
    const order = await saved(id);
    return [
      order.promisedMinMinutes,
      order.promisedMaxMinutes,
      Math.round((order.promisedFulfillmentMaxAt!.getTime() - order.createdAt.getTime()) / 60_000),
    ];
  };

  beforeAll(() => {
    for (const method of ['error', 'info', 'warn'] as const) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
    vi.useFakeTimers({ toFake: ['Date'], now: START });
  });
  afterAll(() => {
    vi.useRealTimers();
  });
  beforeEach(async () => {
    vi.setSystemTime(START);
    pusher.stock.mockClear();
    shop = await createShop();
    await as('KITCHEN');
  });

  it('aplica, troca sem acumular e encerra, sem mexer na configuração, e registra quem fez', async () => {
    const userId = await as('KITCHEN');
    const before = await version();
    expect(await range()).toEqual([30, 40]);
    expect(await apply(20)).toEqual({ minutes: 20, until: at(60).toISOString() });
    expect(await range()).toEqual([50, 60]);
    expect(await summary()).toMatchObject({ minutes: 20, range: '50–60 min' });

    vi.setSystemTime(at(1));
    expect(await apply(10, 'CLOSE')).toEqual({ minutes: 10, until: CLOSES });
    expect(await range()).toEqual([40, 50]);
    expect(await db.storeSettings.findFirst({ where: { storeId: shop.storeId } })).toMatchObject({
      estimatedTimeMinMinutes: 30,
      estimatedTimeMaxMinutes: 40,
    });
    // Quem está editando a configuração da loja não perde o que digitou.
    expect(await version()).toBe(before);

    vi.setSystemTime(at(2));
    expect((await endExtraPrepAction({ storeId: shop.storeId })).success).toBe(true);
    expect(await range()).toEqual([30, 40]);
    expect(await summary()).toBeNull();
    expect(await changes()).toEqual([
      [userId, 'APPLIED'],
      [userId, 'CHANGED'],
      [userId, 'ENDED'],
    ]);
    expect(pusher.stock).toHaveBeenCalledTimes(3);
    expect(pusher.stock).toHaveBeenCalledWith(shop.storeId, 'EXTRA_PREP_CHANGED');
  });

  it('termina sozinho na hora marcada e muda o carimbo do cardápio aberto', async () => {
    const store = { id: shop.storeId, tenantId: shop.tenantId, slug: shop.slug };
    const normal = await getStorefrontStamp(store);
    await apply(20);
    expect(await getStorefrontStamp(store)).not.toBe(normal);
    vi.setSystemTime(at(59));
    expect(await range()).toEqual([50, 60]);
    vi.setSystemTime(at(60));
    expect(await range()).toEqual([30, 40]);
    expect(await summary()).toBeNull();
    expect(await getStorefrontStamp(store)).toBe(normal);
  });

  it('pedido feito antes, durante e depois guarda o próprio prazo', async () => {
    const before = await send();
    vi.setSystemTime(at(1));
    await apply(20);
    const during = await send();
    await endExtraPrepAction({ storeId: shop.storeId });
    vi.setSystemTime(at(2));
    const after = await send();

    expect(await promise(before.id)).toEqual([30, 40, 40]);
    expect(await promise(during.id)).toEqual([50, 60, 60]);
    expect(await promise(after.id)).toEqual([30, 40, 40]);
    // O acompanhamento do cliente mostra o prometido, não a configuração de agora.
    const tracked = await getOrderByPublicToken((await saved(during.id)).publicToken!);
    expect(promisedPrepMinutes(tracked!)).toEqual({
      estimatedTimeMinMinutes: 50,
      estimatedTimeMaxMinutes: 60,
    });
  });

  it('prazo mudou enquanto o cliente finalizava: recusa e mostra o novo antes de confirmar', async () => {
    const open = await quote();
    await apply(30);
    await expect(send(open.quoteFingerprint)).rejects.toMatchObject({
      code: 'QUOTE_CHANGED',
      message: expect.stringContaining('prazo'),
    });
    expect(await db.order.count({ where: { storeId: shop.storeId } })).toBe(0);
    const order = await send((await quote()).quoteFingerprint);
    expect(await promise(order.id)).toEqual([60, 70, 70]);
  });

  it('Pix confirmado depois do fim do tempo extra usa o prazo mostrado no envio', async () => {
    await apply(20);
    const { id: orderId } = await send();
    const scope = { tenantId: shop.tenantId, storeId: shop.storeId };
    // O banco exige pedido e pagamento mudando juntos.
    const [{ total }, payment] = await db.$transaction([
      db.order.update({
        where: { id: orderId },
        data: {
          status: 'AWAITING_PAYMENT',
          paymentMethod: 'PIX',
          promisedFulfillmentMinAt: null,
          promisedFulfillmentMaxAt: null,
        },
      }),
      db.payment.update({
        where: { orderId },
        data: { method: 'PIX', provider: 'MERCADO_PAGO' },
      }),
    ]);
    const connection = await db.storePaymentProviderConnection.create({
      data: { ...scope, provider: 'MERCADO_PAGO', providerUserId: '123', liveMode: false },
    });
    const reference = randomUUID();
    await db.mercadoPagoPayment.create({
      data: {
        ...scope,
        orderId,
        paymentId: payment.id,
        connectionId: connection.id,
        externalReference: reference,
        idempotencyKey: reference,
      },
    });
    await endExtraPrepAction({ storeId: shop.storeId });

    vi.setSystemTime(at(5));
    const amount = (total / 100).toFixed(2);
    await reconcileMercadoPagoOrder(
      {
        id: `mp-${reference}`,
        external_reference: reference,
        user_id: '123',
        total_amount: amount,
        total_paid_amount: amount,
        status: 'processed',
        status_detail: 'accredited',
        transactions: { payments: [{ id: `p-${reference}`, amount, payment_method: {} }] },
      } as unknown as Parameters<typeof reconcileMercadoPagoOrder>[0],
      '123',
    );
    const paid = await saved(orderId);
    expect(paid.paymentStatus).toBe('PAID');
    expect(paid.promisedFulfillmentMinAt).toEqual(at(55));
    expect(paid.promisedFulfillmentMaxAt).toEqual(at(65));
  });

  it('o aviso de atraso da Cozinha e da lista usa o prazo gravado', async () => {
    await apply(20);
    const { id } = await send();
    await endExtraPrepAction({ storeId: shop.storeId });
    await db.order.update({
      where: { id },
      data: {
        status: 'PREPARING',
        acceptedAt: at(5),
        preparingAt: at(10),
        statusChangedAt: at(10),
      },
    });
    // Prometido em 60 min; o preparo começou aos 10, então restam 50 para a etapa.
    const context = {
      tenantId: shop.tenantId,
      storeId: shop.storeId,
      timeZone: 'America/Maceio',
      estimatedTimeMaxMinutes: 40,
      tenantRole: 'OWNER',
      permissionOverrides: {},
    };
    const kds = await getKdsSnapshot(context as Parameters<typeof getKdsSnapshot>[0]);
    const card = Object.values(kds.lanes)
      .flatMap((lane) => lane.items)
      .find((order) => order.id === id)!;
    expect(card.promisedUntil).toBe(at(60).toISOString());
    expect(card.stageAlertThresholdMinutes).toBe(50);
    const queue = await getOrderQueue(
      context as Parameters<typeof getOrderQueue>[0],
      { pageSize: 10 } as Parameters<typeof getOrderQueue>[1],
    );
    expect(queue.items.find((order) => order.id === id)?.stageAlertThresholdMinutes).toBe(50);
  });

  it('a contagem de atrasados segue a hora prometida', async () => {
    // Esta consulta usa o relógio do banco, então as horas partem dele.
    const [{ now }] = await db.$queryRaw<[{ now: Date }]>`SELECT CURRENT_TIMESTAMP AS now`;
    const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    const preparing = async (startedAgo: number, promisedMaxAt: Date | null) => {
      const { id } = await send();
      await db.order.update({
        where: { id },
        data: {
          status: 'PREPARING',
          createdAt: ago(startedAgo),
          acceptedAt: ago(startedAgo),
          preparingAt: ago(startedAgo),
          statusChangedAt: ago(startedAgo),
          promisedFulfillmentMinAt: promisedMaxAt,
          promisedFulfillmentMaxAt: promisedMaxAt,
        },
      });
    };
    const delayed = async () =>
      (
        await getOrderBoardTemporalSummary(
          {
            tenantId: shop.tenantId,
            storeId: shop.storeId,
            timeZone: 'America/Maceio',
            userId: 'teste',
            tenantRole: 'OWNER',
            permissionOverrides: {},
            estimatedTimeMaxMinutes: 40,
          },
          {} as Parameters<typeof getOrderBoardTemporalSummary>[1],
        )
      ).delayedCount;
    await preparing(45, ago(-10)); // Passou dos 40 da loja, mas o prometido ainda não venceu.
    expect(await delayed()).toBe(0);
    await preparing(20, ago(2)); // Prometido já vencido.
    expect(await delayed()).toBe(1);
    await preparing(45, null); // Pedido antigo, sem promessa: vale o prazo da loja.
    expect(await delayed()).toBe(2);
  });

  it('fechar a loja encerra; pausar mantém; reabrir não traz de volta', async () => {
    const userId = await as('OWNER');
    await apply(20, 'HOUR_2');
    vi.setSystemTime(at(1));
    const { toggleStoreStatusAction } = await import('@/features/stores/actions');
    pusher.stock.mockClear();
    await toggleStoreStatusAction(shop.storeId, await version(), 'PAUSED');
    expect(pusher.stock).not.toHaveBeenCalled();
    expect(await summary()).toMatchObject({ minutes: 20 });
    await toggleStoreStatusAction(shop.storeId, await version(), 'CLOSED');
    // Os outros painéis ficam sabendo que o tempo extra acabou.
    expect(pusher.stock).toHaveBeenCalledExactlyOnceWith(shop.storeId, 'EXTRA_PREP_CHANGED');
    expect(await summary()).toBeNull();
    expect(await changes()).toEqual([
      [userId, 'APPLIED'],
      [userId, 'ENDED_BY_CLOSING'],
    ]);
    expect(
      (await applyExtraPrepAction({ storeId: shop.storeId, minutes: 20, duration: 'HOUR_1' }))
        .success,
    ).toBe(false);
    await db.store.update({ where: { id: shop.storeId }, data: { status: 'OPEN' } });
    expect(await range()).toEqual([30, 40]);
  });

  it('nunca passa do fechamento, mesmo que o horário mude depois', async () => {
    await as('OWNER');
    vi.setSystemTime(at(150));
    // 22h10, fecha às 23h: 2 horas viram 50 minutos.
    expect((await apply(20, 'HOUR_2')).until).toBe(CLOSES);

    const hours = (closeTime: string) => ({
      timeZone: 'America/Maceio',
      hours: DAYS.map((dayOfWeek) => ({ dayOfWeek, openTime: '18:00', closeTime, isActive: true })),
    });
    vi.setSystemTime(at(151));
    await updateStoreHoursSettings(shop.storeId, await version(), hours('22:30'));
    expect((await summary())?.until).toBe('2026-12-29T01:30:00.000Z');
    vi.setSystemTime(at(152));
    await saveStoreScheduleException(shop.storeId, await version(), {
      date: '2026-12-28',
      type: 'CLOSED',
    });
    expect(await summary()).toBeNull();
    expect((await changes()).map(([, change]) => change)).toEqual([
      'APPLIED',
      'SHORTENED_BY_HOURS',
      'ENDED_BY_CLOSING',
    ]);
  });

  it('fora do horário não liga', async () => {
    vi.setSystemTime(at(260));
    const result = await applyExtraPrepAction({
      storeId: shop.storeId,
      minutes: 20,
      duration: 'HOUR_1',
    });
    expect(result).toMatchObject({ success: false });
    expect(await getExtraPrepAction({ storeId: shop.storeId })).toMatchObject({
      data: { limits: null },
    });
  });

  it('confere papel, valores e loja no servidor', async () => {
    const input = { storeId: shop.storeId, minutes: 20, duration: 'HOUR_1' };
    for (const role of ['WAITER', 'COURIER'] as const) {
      await as(role);
      expect((await getExtraPrepAction(input)).success).toBe(false);
      expect((await applyExtraPrepAction(input)).success).toBe(false);
      expect((await endExtraPrepAction(input)).success).toBe(false);
    }
    for (const role of ['OWNER', 'MANAGER', 'ATTENDANT', 'KITCHEN'] as const) {
      await as(role);
      expect((await applyExtraPrepAction(input)).success).toBe(true);
    }
    for (const wrong of [{ minutes: 25 }, { minutes: -10 }, { duration: 'HOUR_9' }]) {
      expect((await applyExtraPrepAction({ ...input, ...wrong })).success).toBe(false);
    }

    // Outra loja: nem vê, nem muda, nem encerra; e o prazo dela não se altera.
    const other = await createShop();
    await as('OWNER', other);
    expect((await getExtraPrepAction(input)).success).toBe(false);
    expect((await applyExtraPrepAction({ ...input, minutes: 30 })).success).toBe(false);
    expect((await endExtraPrepAction(input)).success).toBe(false);
    expect(await summary()).toMatchObject({ minutes: 20 });
    expect(await getExtraPrepSummary(other, new Date())).toBeNull();
  });
});
