// @vitest-environment node
import { randomUUID } from 'node:crypto';

import type { PaymentMethodType, PaymentStatus, TenantRole } from '@prisma/client';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveTestDatabaseUrl } from '../support/local-database';

// Cozinha e Entregador contra um Postgres de verdade. Só roda com
// TEAM_TEST_DATABASE_URL apontando para um banco local descartável.
const databaseUrl = resolveTestDatabaseUrl(process.env.TEAM_TEST_DATABASE_URL);

const state = vi.hoisted(() => ({ authUserId: '', notify: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: state.authUserId } }, error: null }),
    },
  }),
}));
vi.mock('@/lib/pusher/server', () => ({
  notifyCourierDeliveries: state.notify,
  notifyTeamAccessChanged: vi.fn(),
  triggerOrderUpdated: vi.fn(),
  triggerPaymentUpdated: vi.fn(),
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
        adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 5 }),
      })),
  };
});

describe.skipIf(!databaseUrl)('cozinha e entregas no banco', { timeout: 15_000 }, async () => {
  vi.stubEnv('DATABASE_URL', databaseUrl ?? '');
  vi.stubEnv('DIRECT_URL', databaseUrl ?? '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://exemplo.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_teste');
  vi.stubEnv('TEAM_PIN_SECRET', 'segredo-de-teste-com-mais-de-32-caracteres');
  if (!databaseUrl) return;

  const { getDb } = await import('@/server/database/client');
  const actions = await import('@/features/orders/admin-actions');
  const queries = await import('@/features/orders/query-actions');
  const { getKdsSnapshotAction } = await import('@/features/kds/actions');
  const { listAccessibleStores } = await import('@/server/services/store-context.service');
  const db = getDb();

  let shop: Awaited<ReturnType<typeof createShop>>;

  async function createShop() {
    const tenant = await db.tenant.create({
      data: {
        name: 'Burger do Zé',
        status: 'ACTIVE',
        stores: { create: { name: 'Burger do Zé', slug: `s-${randomUUID()}` } },
      },
      include: { stores: true },
    });
    const storeId = tenant.stores[0]!.id;
    await db.storeEntitlement.upsert({
      where: { storeId },
      create: { tenantId: tenant.id, storeId, kdsEnabled: true },
      update: { kdsEnabled: true },
    });
    return { tenantId: tenant.id, storeId };
  }

  async function person(name: string, role: TenantRole, tenantId = shop.tenantId) {
    const user = await db.user.create({
      data: {
        name,
        email: `${randomUUID()}@exemplo.com`,
        authUserId: randomUUID(),
        tenantMembers: { create: { tenantId, role } },
      },
    });
    return { id: user.id, authUserId: user.authUserId! };
  }

  const as = (who: { authUserId: string }) => {
    state.authUserId = who.authUserId;
  };

  async function readyOrder(
    options: { method?: PaymentMethodType; status?: PaymentStatus; in?: typeof shop } = {},
  ) {
    const { method = 'CASH', status = 'PENDING' } = options;
    const where = options.in ?? shop;
    return db.order.create({
      data: {
        ...where,
        idempotencyKey: randomUUID(),
        orderNumber: ++orderNumber,
        modality: 'DELIVERY',
        status: 'READY',
        customerName: 'Marina',
        customerPhone: '5579999990000',
        deliveryStreet: 'Rua das Flores',
        deliveryNumber: '20',
        deliveryNeighborhood: 'Centro',
        subtotal: 5000,
        total: 5000,
        changeFor: 6000,
        paymentMethod: method,
        paymentStatus: status,
        payment: { create: { method, status, amount: 5000 } },
      },
    });
  }

  const dispatch = (orderId: string, courierId?: string | null) =>
    actions.dispatchOrderAction({ orderId, expectedVersion: 0, courierId });
  const deliver = (orderId: string, expectedVersion = 1) =>
    actions.completeOwnDeliveryAction({ orderId, expectedVersion });
  const reload = (id: string) =>
    db.order.findUniqueOrThrow({ where: { id }, include: { payment: true } });
  async function ownList() {
    const result = await queries.getOwnDeliveriesAction();
    if (!result.success) throw new Error(result.error.code);
    return result.data;
  }

  let orderNumber = 0;
  let attendant: Awaited<ReturnType<typeof person>>;
  let bia: Awaited<ReturnType<typeof person>>;
  let leo: Awaited<ReturnType<typeof person>>;

  beforeAll(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  beforeEach(async () => {
    state.notify.mockReset();
    shop = await createShop();
    [attendant, bia, leo] = await Promise.all([
      person('Ana', 'ATTENDANT'),
      person('Bia', 'COURIER'),
      person('Leo', 'COURIER'),
    ]);
    as(attendant);
  });

  it('o entregador vê e conclui só a entrega dele, com o dinheiro recebido', async () => {
    const [mine, other] = [await readyOrder(), await readyOrder()];
    expect(await dispatch(mine.id, bia.id)).toMatchObject({ success: true });
    expect(await dispatch(other.id, leo.id)).toMatchObject({ success: true });
    expect(state.notify).toHaveBeenCalledWith(shop.tenantId, bia.id);

    as(bia);
    const { open } = await ownList();
    expect(open.map((delivery) => delivery.id)).toEqual([mine.id]);
    expect(open[0]).toMatchObject({
      customerName: 'Marina',
      address: 'Rua das Flores, 20 · Centro',
      collection: { method: 'CASH', amount: 5000, change: 1000 },
      awaitingStorePayment: false,
    });

    expect(await deliver(other.id)).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
    expect((await reload(other.id)).status).toBe('OUT_FOR_DELIVERY');

    expect(await deliver(mine.id)).toMatchObject({ success: true });
    expect(await reload(mine.id)).toMatchObject({
      status: 'DELIVERED',
      paymentStatus: 'PAID',
      courierId: bia.id,
      payment: { status: 'PAID', confirmedBy: bia.id },
    });
    const after = await ownList();
    expect(after.open).toEqual([]);
    expect(after.done).toEqual([
      expect.objectContaining({ id: mine.id, region: 'Centro', cashReceived: 5000 }),
    ]);
    expect(JSON.stringify(after.done)).not.toMatch(/Marina|Flores|99999/);
  });

  it('não entrega em dobro nem conclui Pix que a loja ainda não confirmou', async () => {
    const [cash, pix] = [await readyOrder(), await readyOrder({ method: 'PIX' })];
    await dispatch(cash.id, bia.id);
    await dispatch(pix.id, bia.id);
    as(bia);
    const results = await Promise.all([deliver(cash.id), deliver(cash.id)]);
    expect(results.filter((result) => result.success)).toHaveLength(1);

    expect((await ownList()).open[0]).toMatchObject({ id: pix.id, awaitingStorePayment: true });
    expect(await deliver(pix.id)).toMatchObject({ success: false });
    expect(await reload(pix.id)).toMatchObject({
      status: 'OUT_FOR_DELIVERY',
      paymentStatus: 'PENDING',
    });
  });

  it('só aceita entregador ativo da mesma equipe', async () => {
    const other = await createShop();
    const outsider = await person('Rui', 'COURIER', other.tenantId);
    await db.tenantMember.updateMany({ where: { userId: leo.id }, data: { isActive: false } });
    const order = await readyOrder();
    for (const id of [outsider.id, leo.id, attendant.id, randomUUID()]) {
      expect(await dispatch(order.id, id)).toMatchObject({ success: false });
    }
    expect(await reload(order.id)).toMatchObject({ status: 'READY', courierId: null, version: 0 });

    const couriers = await queries.getCouriersAction();
    expect(couriers).toMatchObject({
      success: true,
      data: [{ id: bia.id, name: 'Bia', openDeliveries: 0 }],
    });
  });

  it('troca o entregador na rua, avisa os dois e tira o acesso do primeiro', async () => {
    const order = await readyOrder();
    await dispatch(order.id, bia.id);
    state.notify.mockReset();
    expect(
      await actions.assignCourierAction({ orderId: order.id, courierId: leo.id }),
    ).toMatchObject({ success: true, data: { courier: { name: 'Leo' } } });
    expect(state.notify.mock.calls.map(([, id]) => id).sort()).toEqual([bia.id, leo.id].sort());
    expect(
      await db.auditLog.count({
        where: { entityId: order.id, userId: attendant.id, action: 'UPDATE' },
      }),
    ).toBe(1);

    as(bia);
    expect((await ownList()).open).toEqual([]);
    expect(await deliver(order.id)).toMatchObject({ success: false });
    // O próprio entregador não troca nem escolhe entregas.
    expect(
      await actions.assignCourierAction({ orderId: order.id, courierId: bia.id }),
    ).toMatchObject({ success: false, error: { code: 'AUTHORIZATION_ERROR' } });
    as(leo);
    expect(await deliver(order.id)).toMatchObject({ success: true });
  });

  it('desfazer o despacho tira o pedido do entregador', async () => {
    const order = await readyOrder();
    await dispatch(order.id, bia.id);
    expect(
      await actions.undoLastOrderTransitionAction({ orderId: order.id, expectedVersion: 1 }),
    ).toMatchObject({ success: true });
    expect(await reload(order.id)).toMatchObject({ status: 'READY', courierId: null });
  });

  it('despacho sem entregador continua como sempre foi', async () => {
    const order = await readyOrder();
    expect(await dispatch(order.id)).toMatchObject({ success: true });
    expect(await reload(order.id)).toMatchObject({ status: 'OUT_FOR_DELIVERY', courierId: null });
    expect(state.notify).not.toHaveBeenCalled();
  });

  it('entregador pausado perde as entregas na hora', async () => {
    const order = await readyOrder();
    await dispatch(order.id, bia.id);
    await db.tenantMember.updateMany({ where: { userId: bia.id }, data: { isActive: false } });
    as(bia);
    expect(await queries.getOwnDeliveriesAction()).toMatchObject({ success: false });
    expect(await deliver(order.id)).toMatchObject({ success: false });
  });

  it('a cozinha prepara pedidos e não passa disso', async () => {
    const cook = await person('Caio', 'KITCHEN');
    const order = await readyOrder();
    await db.order.update({ where: { id: order.id }, data: { status: 'CONFIRMED' } });
    as(cook);
    expect(await getKdsSnapshotAction({ storeId: shop.storeId })).toMatchObject({ success: true });
    expect(
      await actions.startOrderPreparationAction({ orderId: order.id, expectedVersion: 0 }),
    ).toMatchObject({ success: true });
    expect(
      await actions.markOrderReadyAction({ orderId: order.id, expectedVersion: 1 }),
    ).toMatchObject({ success: true });
    const input = { orderId: order.id, expectedVersion: 2 };
    for (const attempt of [
      actions.dispatchOrderAction(input),
      actions.completeOrderAction(input),
      actions.confirmPaymentAction(input),
      actions.completeOwnDeliveryAction(input),
      queries.getOrderDetailsAction({ orderId: order.id }),
      queries.getOwnDeliveriesAction(),
      queries.getCouriersAction(),
    ]) {
      expect(await attempt).toMatchObject({
        success: false,
        error: { code: 'AUTHORIZATION_ERROR' },
      });
    }
    await expect(listAccessibleStores()).rejects.toMatchObject({ statusCode: 403 });
  });

  it('o entregador não alcança pedidos, cozinha nem a loja', async () => {
    const order = await readyOrder();
    as(bia);
    const input = { orderId: order.id, expectedVersion: 0 };
    for (const attempt of [
      actions.dispatchOrderAction(input),
      actions.completeOrderAction(input),
      actions.startOrderPreparationAction(input),
      queries.getOrderDetailsAction({ orderId: order.id }),
      queries.getCouriersAction(),
      getKdsSnapshotAction({ storeId: shop.storeId }),
    ]) {
      expect(await attempt).toMatchObject({
        success: false,
        error: { code: 'AUTHORIZATION_ERROR' },
      });
    }
    await expect(listAccessibleStores()).rejects.toMatchObject({ statusCode: 403 });
  });
});
