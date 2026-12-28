// @vitest-environment node
import { randomUUID } from 'node:crypto';

import type { Prisma, TenantRole } from '@prisma/client';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WaiterAction,
  WaiterActionInput,
  WaiterActionResult,
} from '@/app/(dashboard)/dashboard/api/waiter/route';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Tela do garçom contra um Postgres de verdade, pela mesma rota que o celular usa.
// Só roda com TEAM_TEST_DATABASE_URL apontando para um banco local descartável.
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
  triggerDiningRoomUpdated: vi.fn(async () => undefined),
  triggerOrderUpdated: vi.fn(async () => undefined),
  triggerPaymentUpdated: vi.fn(async () => undefined),
}));
vi.mock('@/server/services/order-event-dispatch.service', () => ({
  dispatchCommittedOrderEvents: async () => ({ notificationPending: false }),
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

describe.skipIf(!databaseUrl)('tela do garçom no banco', { timeout: 30_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  vi.stubEnv('DIRECT_URL', databaseUrl ?? '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://exemplo.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_teste');
  vi.stubEnv('TEAM_PIN_SECRET', 'segredo-de-teste-com-mais-de-32-caracteres');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const { POST } = await import('@/app/(dashboard)/dashboard/api/waiter/route');
  const bill = await import('@/features/table-bill/actions');
  const { requireTenantStoreAccess, requirePermission } = await import('@/server/auth');
  const { overridesToMemberColumns, Permission } = await import('@/server/permissions');
  const workflow = await import('@/server/services/order-workflow.service');
  const { claimNextPrint } = await import('@/server/services/order-printing.service');
  const { closeDiningSession } = await import('@/server/services/dining-table-session.service');
  const { receiveDiningBill } = await import('@/server/services/dining-bill.service');
  const db = getDb();

  type Person = { id: string; authUserId: string; memberId: string };
  type Shop = Awaited<ReturnType<typeof createShop>>;
  let shop: Shop;
  let rafa: Person;
  let duda: Person;
  let caixa: Person;

  async function createShop(settings: Partial<Prisma.StoreSettingsCreateWithoutStoreInput> = {}) {
    const { id: tenantId } = await db.tenant.create({
      data: { name: 'Burger do Zé', status: 'ACTIVE' },
    });
    const { id: storeId } = await db.store.create({
      data: {
        tenantId,
        name: 'Burger do Zé',
        slug: `s-${randomUUID()}`,
        status: 'OPEN',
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
          create: DAYS.map((dayOfWeek) => ({ dayOfWeek, openTime: '00:00', closeTime: '23:59' })),
        },
        settings: {
          create: {
            acceptsPix: true,
            pixKeyType: 'EMAIL',
            pixKey: 'loja@exemplo.com',
            pixRecipient: 'Burger do Ze',
            acceptsCash: true,
            acceptsCardInPerson: true,
            ...settings,
          },
        },
      },
    });
    const entitlement = {
      posEnabled: true,
      dineInQrEnabled: true,
      kdsEnabled: true,
      orderPrintingEnabled: true,
    };
    await db.storeEntitlement.upsert({
      where: { storeId },
      create: { tenantId, storeId, ...entitlement },
      update: entitlement,
    });
    const tables = await Promise.all(
      ['1', '2', '3', '4'].map((label, sortOrder) =>
        db.storeDiningTable.create({
          data: {
            tenantId,
            storeId,
            label: `Mesa ${label}`,
            labelNormalized: `mesa ${label}`,
            sortOrder,
            publicToken: randomUUID().replaceAll('-', '').padEnd(43, 'x'),
          },
        }),
      ),
    );
    const category = await db.category.create({ data: { tenantId, storeId, name: 'Lanches' } });
    const product = (name: string, basePrice: number) =>
      db.product.create({
        data: { tenantId, storeId, categoryId: category.id, name, basePrice },
      });
    const [burger, soda, tapioca] = await Promise.all([
      product('X-Bacon', 2_800),
      product('Refrigerante', 700),
      product('Tapioca', 1_000),
    ]);
    const extras = await db.productOptionGroup.create({
      data: {
        productId: tapioca.id,
        title: 'Adicionais',
        options: { create: { name: 'Queijo extra', price: 300 } },
      },
      include: { options: true },
    });
    return {
      tenantId,
      storeId,
      tables: tables.map((table) => table.id),
      burger,
      soda,
      tapioca,
      cheeseId: extras.options[0]!.id,
    };
  }

  async function person(name: string, role: TenantRole, at = shop): Promise<Person> {
    const user = await db.user.create({
      data: {
        name,
        email: `${randomUUID()}@exemplo.com`,
        authUserId: randomUUID(),
        tenantMembers: { create: { tenantId: at.tenantId, role } },
      },
      include: { tenantMembers: true },
    });
    return { id: user.id, authUserId: user.authUserId!, memberId: user.tenantMembers[0]!.id };
  }

  const as = (who: Person) => {
    state.authUserId = who.authUserId;
  };

  async function call<K extends WaiterAction>(
    action: K,
    input?: WaiterActionInput<K>,
    storeId = shop.storeId,
  ): Promise<WaiterActionResult<K>> {
    const response = await POST(
      new Request('http://localhost/dashboard/api/waiter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
        body: JSON.stringify({ action, storeId, input }),
      }),
    );
    return response.json();
  }
  type Data<K extends WaiterAction> = Extract<WaiterActionResult<K>, { success: true }>['data'];
  async function ok<K extends WaiterAction>(
    action: K,
    input?: WaiterActionInput<K>,
  ): Promise<Data<K>> {
    const result = await call(action, input);
    if (!result.success) throw new Error(`${action}: ${result.error.message}`);
    return result.data as Data<K>;
  }

  const line = (
    productId: string,
    quantity = 1,
    extra: { notes?: string; ids?: string[] } = {},
  ) => ({
    kind: 'PRODUCT' as const,
    lineId: randomUUID(),
    productId,
    quantity,
    notes: extra.notes ?? '',
    optionIds: extra.ids ?? [],
  });
  const open = async (table = 0, guestCount?: number) =>
    (await ok('open', { tableId: shop.tables[table]!, guestCount })).sessionId;
  const send = (sessionId: string, items: ReturnType<typeof line>[], key = randomUUID()) =>
    ok('send', { sessionId, idempotencyKey: key, notes: '', items });
  const comanda = (sessionId: string) => ok('session', { sessionId });
  const names = (items: Array<{ name: string; group: string }>, group: string) =>
    items.filter((item) => item.group === group).map((item) => item.name);

  const kitchen = {
    tenantId: '',
    storeId: '',
    userId: '',
    userName: 'Cozinha',
    canConfirmPayment: false,
    canRefundPayment: false,
  };
  async function finishInKitchen(orderId: string) {
    const context = { ...kitchen, ...scope(), userId: caixa.id };
    const { version } = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    const next = await workflow.startOrderPreparation(context, {
      orderId,
      expectedVersion: version,
    });
    await workflow.markOrderReady(context, { orderId, expectedVersion: next.version });
  }
  const scope = () => ({ tenantId: shop.tenantId, storeId: shop.storeId });

  async function serveAll(sessionId: string) {
    const { items } = await comanda(sessionId);
    await ok('serve', { sessionId, itemIds: items.map((item) => item.id) });
  }
  async function payShare(
    sessionId: string,
    personNumber: number,
    method: 'PIX' | 'CASH' | 'CARD_IN_PERSON',
    key: string = randomUUID(),
  ) {
    const { bill: current } = await comanda(sessionId);
    return call('pay', {
      sessionId,
      idempotencyKey: key,
      personNumber,
      people: current.people,
      method,
      expectedTotalCents: current.totalCents,
      expectedAmountCents: current.shares[personNumber - 1]!.amountCents,
    });
  }
  const actions = (entityId: string) =>
    db.auditLog
      .findMany({ where: { entityId }, orderBy: { createdAt: 'asc' } })
      .then((rows) => rows.map((row) => `${row.action}:${row.userId}`));

  beforeAll(() => {
    for (const method of ['error', 'info', 'warn'] as const) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
  });
  beforeEach(async () => {
    shop = await createShop();
    [rafa, duda, caixa] = await Promise.all([
      person('Rafael', 'WAITER'),
      person('Duda', 'WAITER'),
      person('Ana', 'ATTENDANT'),
    ]);
    as(rafa);
  });

  it('1. abre a mesa, envia, recebe da cozinha, entrega, cobra na mesa e fecha', async () => {
    await db.storeSettings.update({
      where: { storeId: shop.storeId },
      data: { waiterCanReceivePayments: true },
    });
    const sessionId = await open(0, 3);
    const sent = await send(sessionId, [
      line(shop.burger.id, 2, { notes: 'Sem cebola' }),
      line(shop.tapioca.id, 1, { ids: [shop.cheeseId] }),
    ]);
    let current = await comanda(sessionId);
    expect(current).toMatchObject({ guestCount: 3, mine: true, waiterName: 'Rafael' });
    expect(names(current.items, 'KITCHEN')).toEqual(['X-Bacon', 'Tapioca']);
    expect(current.items[1]).toMatchObject({ details: ['Queijo extra'], totalCents: 1_300 });
    expect(current.bill.consumptionCents).toBe(6_900);

    await finishInKitchen(sent.orderId);
    const snapshot = await ok('snapshot');
    expect(snapshot.tables[0]).toMatchObject({ state: 'READY', readyItemCount: 2 });
    expect(snapshot.ready).toHaveLength(1);

    current = await comanda(sessionId);
    await ok('serve', { sessionId, itemIds: [current.items[0]!.id] });
    current = await comanda(sessionId);
    expect(names(current.items, 'SERVED')).toEqual(['X-Bacon']);
    expect(names(current.items, 'READY')).toEqual(['Tapioca']);
    await serveAll(sessionId);
    expect((await db.order.findUniqueOrThrow({ where: { id: sent.orderId } })).status).toBe(
      'DELIVERED',
    );

    for (const [index, method] of (['CASH', 'CARD_IN_PERSON', 'CASH'] as const).entries()) {
      expect(await payShare(sessionId, index + 1, method)).toMatchObject({ success: true });
    }
    current = await comanda(sessionId);
    expect(current.bill).toMatchObject({
      settled: true,
      receivedCents: 6_900,
      closeBlockedReason: null,
    });
    await ok('close', { sessionId, expectedVersion: current.version });
    expect(
      await db.diningTableSession.findUniqueOrThrow({ where: { id: sessionId } }),
    ).toMatchObject({ status: 'CLOSED', openedById: rafa.id, closedById: rafa.id });
    expect(await db.order.findUniqueOrThrow({ where: { id: sent.orderId } })).toMatchObject({
      paymentStatus: 'PAID',
    });
    expect((await ok('snapshot')).tables[0]!.state).toBe('FREE');
    // Quem fez cada coisa fica registrado.
    expect(await actions(sessionId)).toEqual(
      expect.arrayContaining([
        `DINING_ITEMS_SERVED:${rafa.id}`,
        `DINING_PAYMENT_REGISTERED:${rafa.id}`,
        `DINING_SESSION_CLOSED:${rafa.id}`,
      ]),
    );
    expect(await db.order.findUniqueOrThrow({ where: { id: sent.orderId } })).toMatchObject({
      createdById: rafa.id,
    });
  });

  it('2. dois garçons na mesma mesa: um atendimento só e nada se perde', async () => {
    const opened = await Promise.all([open(1), open(1)]);
    expect(new Set(opened).size).toBe(1);
    const sessionId = opened[0]!;
    // As duas pessoas enviam juntas; a sessão é lida no começo de cada chamada.
    const first = call('send', {
      sessionId,
      idempotencyKey: randomUUID(),
      notes: '',
      items: [line(shop.burger.id)],
    });
    const second = call('send', {
      sessionId,
      idempotencyKey: randomUUID(),
      notes: '',
      items: [line(shop.soda.id)],
    });
    expect(await Promise.all([first, second])).toMatchObject([
      { success: true },
      { success: true },
    ]);
    as(duda);
    const seen = await comanda(sessionId);
    expect(names(seen.items, 'KITCHEN').toSorted()).toEqual(['Refrigerante', 'X-Bacon']);
    expect(seen.mine).toBe(false);

    // Os dois tocam em "Entreguei" no mesmo item: vale uma vez.
    const itemIds = [seen.items[0]!.id];
    const served = await Promise.all([
      ok('serve', { sessionId, itemIds }),
      ok('serve', { sessionId, itemIds }),
    ]);
    expect(served.reduce((total, result) => total + result.served, 0)).toBe(1);

    await ok('assume', { sessionId });
    expect((await comanda(sessionId)).mine).toBe(true);
    // Fechar com a versão antiga é recusado.
    expect(await call('close', { sessionId, expectedVersion: seen.version })).toMatchObject({
      success: false,
    });
  });

  it('3. toque duplo e reenvio criam um pedido só', async () => {
    const sessionId = await open();
    const key = randomUUID();
    const items = [line(shop.burger.id, 2)];
    const results = await Promise.all([1, 2, 3].map(() => send(sessionId, items, key)));
    results.push(await send(sessionId, items, key));
    expect(new Set(results.map((result) => result.orderId)).size).toBe(1);
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(await db.order.count({ where: scope() })).toBe(1);
    expect((await comanda(sessionId)).bill.consumptionCents).toBe(5_600);
    // A mesma chave com outros itens não passa por reenvio.
    expect(
      await call('send', {
        sessionId,
        idempotencyKey: key,
        notes: '',
        items: [line(shop.soda.id)],
      }),
    ).toMatchObject({ success: false, error: { code: 'CONFLICT' } });
  });

  it('4. item que acabou enquanto o pedido era montado: nada é enviado', async () => {
    const sessionId = await open();
    const items = [line(shop.burger.id), line(shop.soda.id)];
    await db.product.update({ where: { id: shop.soda.id }, data: { isSoldOut: true } });
    const result = await call('send', {
      sessionId,
      idempotencyKey: randomUUID(),
      notes: '',
      items,
    });
    expect(result).toMatchObject({ success: false });
    expect(await db.order.count({ where: scope() })).toBe(0);
    const menu = await ok('menu');
    expect(menu.products.find((product) => product.id === shop.soda.id)).toMatchObject({
      isSoldOut: true,
    });
    // O preço é sempre o do servidor, mesmo que o cardápio mude no meio.
    await db.product.update({ where: { id: shop.burger.id }, data: { basePrice: 3_100 } });
    await send(sessionId, [line(shop.burger.id)]);
    expect((await comanda(sessionId)).bill.consumptionCents).toBe(3_100);
  });

  it('5. divide em três com centavos, com e sem taxa, e a soma fecha', async () => {
    await db.storeSettings.update({
      where: { storeId: shop.storeId },
      data: { waiterCanReceivePayments: true, serviceFeeEnabled: true },
    });
    const sessionId = await open(0, 3);
    await send(sessionId, [line(shop.tapioca.id)]);
    await serveAll(sessionId);
    const sum = (shares: Array<{ amountCents: number }>) =>
      shares.reduce((total, share) => total + share.amountCents, 0);
    let current = (await comanda(sessionId)).bill;
    expect(current).toMatchObject({ consumptionCents: 1_000, serviceFeeCents: 100 });
    expect(sum(current.shares)).toBe(1_100);

    current = await ok('updateBill', { sessionId, waiveFee: true });
    expect(current).toMatchObject({ serviceFeeCents: 0, totalCents: 1_000 });
    expect(current.shares.map((share) => share.amountCents).toSorted()).toEqual([333, 333, 334]);
    current = await ok('updateBill', { sessionId, waiveFee: false });
    for (const number of [1, 2, 3]) {
      expect(await payShare(sessionId, number, 'CASH')).toMatchObject({ success: true });
    }
    current = (await comanda(sessionId)).bill;
    expect(current).toMatchObject({ settled: true, receivedCents: 1_100 });
    // A taxa fica fora do faturamento: o pedido continua valendo só o consumo.
    expect(await db.order.findFirstOrThrow({ where: scope() })).toMatchObject({ total: 1_000 });
    await ok('close', { sessionId, expectedVersion: current.version });
    expect(
      await db.diningTableSession.findUniqueOrThrow({ where: { id: sessionId } }),
    ).toMatchObject({ serviceFeeCents: 100 });
  });

  it('6. item novo durante o fechamento: recusa o valor antigo e recalcula', async () => {
    await db.storeSettings.update({
      where: { storeId: shop.storeId },
      data: { waiterCanReceivePayments: true },
    });
    const sessionId = await open(0, 2);
    await send(sessionId, [line(shop.burger.id)]);
    await serveAll(sessionId);
    expect(await payShare(sessionId, 1, 'CASH')).toMatchObject({ success: true });
    const old = (await comanda(sessionId)).bill;
    await send(sessionId, [line(shop.soda.id)]);
    expect(
      await call('pay', {
        sessionId,
        idempotencyKey: randomUUID(),
        personNumber: 2,
        people: 2,
        method: 'CASH',
        expectedTotalCents: old.totalCents,
        expectedAmountCents: old.shares[1]!.amountCents,
      }),
    ).toMatchObject({ success: false, error: { code: 'CONFLICT' } });
    const now = (await comanda(sessionId)).bill;
    expect(now).toMatchObject({ totalCents: 3_500, receivedCents: 1_400, remainingCents: 2_100 });
    expect(now.shares[0]).toMatchObject({ status: 'PAID', amountCents: 1_400 });
    expect(await payShare(sessionId, 2, 'CASH')).toMatchObject({ success: true });
    // Pago, mas o refrigerante ainda está na cozinha: a mesa não fecha.
    const paid = await comanda(sessionId);
    expect(await call('close', { sessionId, expectedVersion: paid.version })).toMatchObject({
      success: false,
    });
    await serveAll(sessionId);
    const done = await comanda(sessionId);
    expect(done.bill.closeBlockedReason).toBeNull();
    await ok('close', { sessionId, expectedVersion: done.version });
  });

  it('7. recebimento na mesa desligado: a API recusa e o caixa recebe', async () => {
    const sessionId = await open(0, 2);
    await send(sessionId, [line(shop.burger.id)]);
    await serveAll(sessionId);
    const current = await comanda(sessionId);
    expect(current.bill).toMatchObject({ canReceive: false, pix: null });
    expect(await payShare(sessionId, 1, 'CASH')).toMatchObject({
      success: false,
      error: { code: 'AUTHORIZATION_ERROR' },
    });
    expect(await call('close', { sessionId, expectedVersion: current.version })).toMatchObject({
      success: false,
    });
    const request = {
      sessionId,
      people: 2,
      expectedTotalCents: current.bill.totalCents,
    };
    await Promise.all([ok('requestBill', request), ok('requestBill', request)]);
    expect(await db.diningTableServiceRequest.count({ where: scope() })).toBe(1);
    expect((await ok('snapshot')).tables[0]!.state).toBe('BILL');
    // As ações do Salão também não aceitam o garçom.
    const pay = (personNumber: number) => ({
      sessionId,
      idempotencyKey: randomUUID(),
      personNumber,
      people: 2,
      method: 'CASH' as const,
      expectedTotalCents: 2_800,
      expectedAmountCents: 1_400,
    });
    expect(await bill.registerTablePaymentAction(shop.storeId, pay(1))).toMatchObject({
      success: false,
    });
    as(caixa);
    expect(await bill.registerTablePaymentAction(shop.storeId, pay(1))).toMatchObject({
      success: true,
    });
    // O recebimento antigo do Salão não se mistura com a conta por pessoa.
    const order = await db.order.findFirstOrThrow({ where: scope() });
    await expect(
      receiveDiningBill(shop.storeId, {
        sessionId,
        method: 'CASH',
        orders: [{ orderId: order.id, expectedVersion: order.version }],
      }),
    ).rejects.toThrow('por pessoa');
    expect(await bill.registerTablePaymentAction(shop.storeId, pay(2))).toMatchObject({
      success: true,
      data: { settled: true, closeBlockedReason: null },
    });
  });

  it('7b. Pix do garçom só vale depois que o caixa confirma', async () => {
    await db.storeSettings.update({
      where: { storeId: shop.storeId },
      data: { waiterCanReceivePayments: true },
    });
    const sessionId = await open(0, 1);
    await send(sessionId, [line(shop.burger.id)]);
    await serveAll(sessionId);
    expect(await payShare(sessionId, 1, 'PIX')).toMatchObject({
      success: true,
      data: { settled: false, waitingCents: 2_800, shares: [{ status: 'WAITING' }] },
    });
    const waiting = await comanda(sessionId);
    expect(await call('close', { sessionId, expectedVersion: waiting.version })).toMatchObject({
      success: false,
    });
    const input = { sessionId, paymentId: waiting.bill.shares[0]!.paymentId! };
    expect(await bill.confirmTablePaymentAction(shop.storeId, input)).toMatchObject({
      success: false,
    });
    as(caixa);
    expect(await bill.confirmTablePaymentAction(shop.storeId, input)).toMatchObject({
      success: true,
      data: { settled: true },
    });
    expect(await db.order.findFirstOrThrow({ where: scope() })).toMatchObject({
      paymentStatus: 'PAID',
      paymentMethod: 'PIX',
    });
  });

  it('8. não cancela item enviado, não vê relatórios nem outra loja, e a pausa vale na hora', async () => {
    const sessionId = await open();
    await send(sessionId, [line(shop.burger.id), line(shop.soda.id)]);
    const { items, canCancelItems } = await comanda(sessionId);
    const cancel = { sessionId, itemId: items[1]!.id, reason: 'Cliente desistiu' };
    expect(canCancelItems).toBe(false);
    expect(await call('cancelItem', cancel)).toMatchObject({
      success: false,
      error: { code: 'AUTHORIZATION_ERROR' },
    });
    for (const permission of [
      Permission.VIEW_REPORTS,
      Permission.OPERATE_DINING_ROOM,
      Permission.CONFIRM_MANUAL_PAYMENT,
      Permission.MANAGE_CATALOG,
    ]) {
      await expect(requirePermission(permission)).rejects.toThrow();
      await expect(requireTenantStoreAccess(shop.storeId, permission)).rejects.toThrow();
    }

    const own = shop;
    const other = await createShop();
    expect(await call('snapshot', undefined, other.storeId)).toMatchObject({ success: false });
    expect(await call('open', { tableId: other.tables[0]! })).toMatchObject({
      success: false,
      error: { code: 'NOT_FOUND' },
    });
    // Garçom de outra loja não alcança esta mesa nem com o código dela.
    const stranger = await person('Léo', 'WAITER', other);
    shop = other;
    as(stranger);
    expect(await call('session', { sessionId })).toMatchObject({ success: false });
    expect(
      await call('send', {
        sessionId,
        idempotencyKey: randomUUID(),
        notes: '',
        items: [line(other.burger.id)],
      }),
    ).toMatchObject({ success: false });
    shop = own;
    as(rafa);

    // O dono libera só o cancelamento: sai da conta, com motivo e registro.
    await db.tenantMember.update({
      where: { id: rafa.memberId },
      data: overridesToMemberColumns({ cancelOrders: true }),
    });
    expect(await call('cancelItem', { ...cancel, reason: '' })).toMatchObject({ success: false });
    await ok('cancelItem', cancel);
    await ok('cancelItem', cancel);
    expect((await comanda(sessionId)).bill.consumptionCents).toBe(2_800);
    expect(await db.orderItemCancellation.findMany({ where: scope() })).toMatchObject([
      { productName: 'Refrigerante', reason: 'Cliente desistiu', cancelledById: rafa.id },
    ]);

    await db.tenantMember.update({ where: { id: rafa.memberId }, data: { isActive: false } });
    expect(await call('snapshot')).toMatchObject({ success: false });
    expect(await call('serve', { sessionId, itemIds: [items[0]!.id] })).toMatchObject({
      success: false,
    });
  });

  it('9. troca e junta mesas sem perder item, e a conta fica uma só', async () => {
    const first = await open(0, 2);
    const second = await open(1, 3);
    await send(first, [line(shop.burger.id)]);
    await send(second, [line(shop.soda.id, 2)]);

    const before = await comanda(first);
    await ok('transfer', {
      sessionId: first,
      destinationTableId: shop.tables[2]!,
      expectedVersion: before.version,
    });
    expect(await comanda(first)).toMatchObject({ tableLabel: 'Mesa 3' });
    await send(first, [line(shop.tapioca.id)]);

    // Dois toques e o sentido contrário ao mesmo tempo: continua uma conta só.
    await ok('merge', { sessionId: second, intoSessionId: first });
    await ok('merge', { sessionId: second, intoSessionId: first });
    const merged = await comanda(second);
    expect(merged).toMatchObject({ sessionId: first, guestCount: 5 });
    expect(merged.bill).toMatchObject({ consumptionCents: 5_200, mergedLabels: ['Mesa 2'] });
    expect(merged.items.map((item) => item.name).toSorted()).toEqual([
      'Refrigerante',
      'Tapioca',
      'X-Bacon',
    ]);
    expect((await ok('snapshot')).tables.map((table) => table.state)).toEqual([
      'FREE',
      'MERGED',
      'OCCUPIED',
      'FREE',
    ]);
    // Envio que estava guardado para a mesa juntada cai na conta principal.
    await send(second, [line(shop.soda.id)]);
    expect((await comanda(first)).bill.consumptionCents).toBe(5_900);

    await serveAll(first);
    const done = await comanda(first);
    await ok('requestBill', {
      sessionId: first,
      people: 1,
      expectedTotalCents: done.bill.totalCents,
    });
    as(caixa);
    expect(
      await bill.registerTablePaymentAction(shop.storeId, {
        sessionId: first,
        idempotencyKey: randomUUID(),
        personNumber: 1,
        people: 1,
        method: 'CASH',
        expectedTotalCents: 5_900,
        expectedAmountCents: 5_900,
      }),
    ).toMatchObject({ success: true });
    // Sem receber na mesa, quem fecha é o caixa.
    const { version } = await db.diningTableSession.findUniqueOrThrow({ where: { id: first } });
    await closeDiningSession(shop.storeId, { sessionId: first, expectedVersion: version });
    as(rafa);
    expect((await ok('snapshot')).tables.every((table) => table.state === 'FREE')).toBe(true);
  });

  it('9b. o garçom aceita o pedido que o cliente fez pelo QR Code', async () => {
    const sessionId = await open();
    const { orderId } = await send(sessionId, [line(shop.burger.id)]);
    await db.order.update({
      where: { id: orderId },
      data: { status: 'PENDING', acceptedAt: null, createdById: null },
    });
    const current = await comanda(sessionId);
    expect(current.newOrders).toHaveLength(1);
    expect(names(current.items, 'WAITING_ACCEPT')).toEqual(['X-Bacon']);
    expect((await ok('snapshot')).tables[0]!.state).toBe('NEW_ORDER');
    const input = { sessionId, orderId, expectedVersion: current.newOrders[0]!.version };
    expect(await ok('accept', input)).toEqual({ accepted: true });
    expect(await ok('accept', input)).toEqual({ accepted: false });
    expect(names((await comanda(sessionId)).items, 'KITCHEN')).toEqual(['X-Bacon']);
  });

  it('10. o segundo envio imprime só os itens novos', async () => {
    await db.storePrintSettings.create({
      data: {
        ...scope(),
        autoPrintEnabled: true,
        courierCopy: false,
        autoPrintSince: new Date(Date.now() - 60_000),
        stationId: 'station-1',
        stationSeenAt: new Date(),
      },
    });
    const printer = {
      ...scope(),
      storeName: 'Burger do Zé',
      timeZone: 'America/Fortaleza',
      tenantRole: 'ATTENDANT' as const,
      permissionOverrides: {},
      autoPrintIncluded: true,
    };
    const print = async () => {
      const result = await claimNextPrint(printer, 'station-1');
      return result.state === 'PRINT' ? result.ticket.items.map((item) => item.name) : null;
    };
    const sessionId = await open();
    const key = randomUUID();
    const items = [line(shop.burger.id)];
    await send(sessionId, items, key);
    expect(await print()).toEqual(['X-Bacon']);
    await send(sessionId, items, key);
    expect(await print()).toBeNull();
    await send(sessionId, [line(shop.soda.id)]);
    expect(await print()).toEqual(['Refrigerante']);
    expect(await print()).toBeNull();
  });
});
