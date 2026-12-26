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
  const { operate } = await import('@/server/services/courier-operation');
  const { finalizeDue } = await import('@/server/services/courier-completion');
  const { courierView } = await import('@/server/services/courier-view');
  const scope = (userId = bia.id) => ({ ...shop, userId });
  const act = (
    body: import('@/features/deliveries/commands').Command,
    userId = bia.id,
    id = randomUUID(),
  ) => operate(db, scope(userId), 'Teste', { body, id, storeId: shop.storeId });
  async function pilot() {
    await act(
      { kind: 'configure', enabled: true, members: [bia.id, leo.id], fee: 500 },
      attendant.id,
    );
    await Promise.all([bia, leo].map((w) => act({ kind: 'open', initial: 10000 }, w.id)));
  }
  async function take(method: PaymentMethodType = 'CASH', status: PaymentStatus = 'PENDING') {
    const o = await readyOrder({ method, status });
    await act({ kind: 'take', orders: [o] });
    const card = (await courierView(db, scope())).route.find((r) => r.id === o.id)!;
    return { orderId: o.id, assignedAt: card.assignedAt, version: card.version };
  }
  async function expire(orderId: string) {
    await db.courierStop.update({
      where: { orderId },
      data: { dueAt: new Date(Date.now() - 1000) },
    });
    await Promise.all([finalizeDue(db, scope()), finalizeDue(db, scope())]);
  }
  it('disputa real, sem retirada parcial, e isolamento de loja e entregador', async () => {
    await pilot();
    const o = await readyOrder();
    const attempts = await Promise.allSettled(
      [bia, leo].map((w) => act({ kind: 'take', orders: [o] }, w.id)),
    );
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    expect(String(attempts.find((a) => a.status === 'rejected')?.reason)).toContain(
      'Outro entregador',
    );
    const owner = (await reload(o.id)).courierId!;
    const rival = owner === bia.id ? leo.id : bia.id;
    expect((await courierView(db, scope(rival))).route).toHaveLength(0);
    const other = await createShop();
    await expect(courierView(db, { ...other, userId: owner })).rejects.toThrow();
    const second = await readyOrder();
    await expect(act({ kind: 'take', orders: [second, o] }, rival)).rejects.toThrow();
    expect((await reload(second.id)).status).toBe('READY');
  });
  it.each([
    ['CASH', 6000, 5000],
    ['CASH', 5000, 5000],
    ['CARD_ON_DELIVERY', null, 0],
    ['PIX', null, 0],
    [null, null, 0],
  ] as const)('recebe %s com %s, desfaz e reenvia sem duplicar', async (method, tendered, cash) => {
    await pilot();
    const target = await take('CASH', method ? 'PENDING' : 'PAID');
    const body = { ...target, kind: 'deliver' as const, method, tendered, total: 5000 };
    if (method === 'CASH') await expect(act({ ...body, tendered: 100 })).rejects.toThrow();
    const first = randomUUID();
    await act(body, bia.id, first);
    expect((await reload(target.orderId)).status).toBe('OUT_FOR_DELIVERY');
    await act({ kind: 'undo', orderId: target.orderId, pendingId: first });
    const id = randomUUID();
    await Promise.all([act(body, bia.id, id), act(body, bia.id, id)]);
    await expire(target.orderId);
    const saved = await reload(target.orderId);
    expect(saved.status).toBe('DELIVERED');
    expect(saved.paymentStatus).toBe('PAID');
    if (method) expect(saved.payment?.confirmedBy).toBe(bia.id);
    const view = await courierView(db, scope());
    expect(view.done).toHaveLength(1);
    expect(view.done[0]).toMatchObject({ cash, fee: 500, method });
    expect(JSON.stringify(view)).not.toContain('Rua das Flores');
    expect(
      (await db.courierReceipt.findUniqueOrThrow({ where: { orderId: target.orderId } })).returned,
    ).toBe(tendered === null ? null : tendered - 5000);
  });
  it('ocorrência, nova tentativa, troca, cancelamento e reenvio atrasado', async () => {
    await pilot();
    const target = await take();
    const body = {
      ...target,
      kind: 'issue' as const,
      reason: 'Ninguém atendeu' as const,
      note: 'Portão fechado',
    };
    await act(body);
    expect((await reload(target.orderId)).status).toBe('OUT_FOR_DELIVERY');
    await act({ ...target, kind: 'resolve', choice: 'retry' }, attendant.id);
    await expect(act(body)).rejects.toThrow();
    expect(
      (await actions.assignCourierAction({ orderId: target.orderId, courierId: leo.id })).success,
    ).toBe(true);
    expect((await courierView(db, scope())).route).toHaveLength(0);
    as(await person('Dono', 'OWNER'));
    const result = await actions.cancelOrderAction({
      orderId: target.orderId,
      expectedVersion: 2,
      reasonCode: 'OTHER',
      note: 'Pedido cancelado pelo cliente',
    });
    expect(result.success).toBe(true);
    expect((await courierView(db, scope(leo.id))).route).toHaveLength(0);
  });
  it.each([10000, 9700])('acerto imutável após meia-noite com %i', async (amount) => {
    await pilot();
    const shiftId = (await courierView(db, scope())).shift!.id;
    await db.courierShift.update({
      where: { id: shiftId },
      data: { startedAt: new Date(Date.now() - 86400000) },
    });
    await act({ kind: 'close', shiftId });
    const body = { kind: 'settle' as const, shiftId, amount, note: '' };
    if (amount !== 10000) await expect(act(body, attendant.id)).rejects.toThrow();
    await act({ ...body, note: 'Conferência da loja' }, attendant.id);
    await expect(act(body, attendant.id)).rejects.toThrow();
    await expect(
      db.courierSettlement.updateMany({ where: { shiftId }, data: { amount: 0 } }),
    ).rejects.toThrow();
    await act({ kind: 'adjust', shiftId, amount: 100, note: 'Correção' }, attendant.id);
  });
  it.each(['store', 'courier'] as const)(
    'a loja precisa identificar onde ficou o dinheiro (%s)',
    async (cashHolder) => {
      await pilot();
      const target = await take();
      const input = { orderId: target.orderId, expectedVersion: 1 };
      expect((await actions.completeOrderAction(input)).success).toBe(false);
      expect((await actions.completeOrderAction({ ...input, cashHolder })).success).toBe(true);
      const view = await courierView(db, scope());
      expect(view.done[0]?.cash).toBe(cashHolder === 'store' ? 0 : 5000);
    },
  );
  it('pausa remove acesso, libera os pedidos e preserva acerto', async () => {
    await pilot();
    const target = await take();
    const { updateTeamMember } = await import('@/server/services/team.service');
    const member = await db.tenantMember.findFirstOrThrow({ where: { userId: bia.id } });
    as(await person('Dono', 'OWNER'));
    await updateTeamMember(shop.tenantId, member.id, { isActive: false });
    await expect(courierView(db, scope())).rejects.toThrow();
    expect((await reload(target.orderId)).courierId).toBeNull();
    expect(
      await db.courierShift.count({ where: { userId: bia.id, requestedAt: { not: null } } }),
    ).toBe(1);
  });
  it('mantém privacidade na cozinha, bloqueia Pix online e turno com entrega aberta', async () => {
    await pilot();
    const kitchen = await readyOrder();
    await db.order.update({ where: { id: kitchen.id }, data: { status: 'PREPARING' } });
    const target = await take('PIX');
    await db.payment.update({
      where: { orderId: target.orderId },
      data: { provider: 'MERCADO_PAGO' },
    });
    const view = await courierView(db, scope());
    expect(Object.keys(view.kitchen[0]!).sort()).toEqual(['number', 'region', 'since']);
    await expect(
      act({ ...target, kind: 'deliver', tendered: null, total: 5000, method: 'PIX' }),
    ).rejects.toThrow();
    await expect(act({ kind: 'close', shiftId: view.shift!.id })).rejects.toThrow();
  });
  it('retirada da loja, reordenação, retorno e guarda da outra entrega', async () => {
    await pilot();
    const first = await take();
    const second = await take();
    await act({ kind: 'sort', orders: [second.orderId, first.orderId] });
    expect((await courierView(db, scope())).route[0]?.id).toBe(second.orderId);
    await act({ ...first, kind: 'issue', reason: 'Não achei o endereço', note: '' });
    await act({ ...first, kind: 'resolve', choice: 'return' }, attendant.id);
    const stopped = (await courierView(db, scope())).route.find((a) => a.id === first.orderId)!;
    await act(
      { ...first, assignedAt: stopped.assignedAt, kind: 'resolve', choice: 'received' },
      attendant.id,
    );
    expect((await courierView(db, scope())).route).toHaveLength(1);
    expect((await reload(first.orderId)).courierId).toBeNull();
  });
  it('isola lojas do mesmo dono e permite só um turno por usuário', async () => {
    await pilot();
    const { tenantId } = shop;
    const other = await db.store.create({
      data: { tenantId, name: 'Outra unidade', slug: 'u-' + randomUUID() },
    });
    const otherScope = { tenantId, storeId: other.id, userId: bia.id };
    await expect(courierView(db, otherScope)).rejects.toThrow();
    const order = await readyOrder({ in: { tenantId, storeId: other.id } });
    const { transitionOrderInTransaction } =
      await import('@/server/services/order-workflow.service');
    await expect(
      db.$transaction((tx) =>
        transitionOrderInTransaction(
          tx,
          {
            ...otherScope,
            userId: attendant.id,
            userName: 'Ana',
            canConfirmPayment: false,
            canRefundPayment: false,
          },
          { orderId: order.id, expectedVersion: 0 },
          'OUT_FOR_DELIVERY',
          bia.id,
        ),
      ),
    ).rejects.toThrow('outra loja');
    await operate(db, { ...otherScope, userId: attendant.id }, 'Ana', {
      storeId: other.id,
      id: randomUUID(),
      body: { kind: 'configure', enabled: true, fee: null, members: [bia.id] },
    });
    await expect(
      operate(db, otherScope, 'Bia', {
        storeId: other.id,
        id: randomUUID(),
        body: { kind: 'open', initial: 0 },
      }),
    ).rejects.toThrow('turno aberto');
    expect((await courierView(db, otherScope)).ready).toEqual([]);
    await expect(act({ kind: 'take', orders: [order] })).rejects.toThrow();
  });
  it('integra loja, entregador e acompanhamento sem publicar pagamento ou avaliação durante o desfazer', async () => {
    const { runCourier, readCourier } = await import('@/features/deliveries/actions');
    const { getCustomerOrderTrackingState } =
      await import('@/server/services/customer-order-tracking.service');
    const { submitOrderReview } = await import('@/server/services/order-review.service');
    const { slug: storeSlug } = await db.store.findUniqueOrThrow({ where: { id: shop.storeId } });
    const { id: orderId, publicToken } = await readyOrder();
    await db.order.update({ where: { id: orderId }, data: { status: 'PENDING', readyAt: null } });
    const review = () => submitOrderReview({ publicToken, storeSlug, rating: 5, comment: null });
    const track = () => getCustomerOrderTrackingState(publicToken, storeSlug);
    const command = (body: import('@/features/deliveries/commands').Command) =>
      runCourier({ storeId: shop.storeId, id: randomUUID(), body });
    const owner = await person('Dona', 'OWNER');
    as(owner);
    expect(
      await command({ kind: 'configure', enabled: true, members: [bia.id], fee: 500 }),
    ).toMatchObject({ success: true });
    expect(await actions.acceptOrderAction({ orderId, expectedVersion: 0 })).toMatchObject({
      success: true,
    });
    expect(
      await actions.startOrderPreparationAction({ orderId, expectedVersion: 1 }),
    ).toMatchObject({ success: true });
    as(bia);
    expect(await command({ kind: 'open', initial: 10000 })).toMatchObject({ success: true });
    const view = async () => {
      const r = await readCourier(shop.storeId);
      if (!r.success) throw Error(r.error.message);
      return r.data;
    };
    expect((await view()).kitchen).toHaveLength(1);
    as(owner);
    expect(await actions.markOrderReadyAction({ orderId, expectedVersion: 2 })).toMatchObject({
      success: true,
    });
    expect(await track()).toMatchObject({ status: 'READY' });
    as(bia);
    expect(await command({ kind: 'take', orders: [{ id: orderId, version: 3 }] })).toMatchObject({
      success: true,
    });
    const { assignedAt, version } = (await view()).route[0]!;
    const target = { assignedAt, version, orderId };
    expect(await command({ kind: 'arrive', ...target })).toMatchObject({ success: true });
    const finish = () =>
      command({ kind: 'deliver', ...target, method: 'CASH', tendered: 6000, total: 5000 });
    expect(await finish()).toMatchObject({ success: true });
    const pending = (await view()).route[0]!;
    expect(pending.phone).toBeNull();
    expect(await track()).toMatchObject({ status: 'OUT_FOR_DELIVERY', paymentStatus: 'PENDING' });
    await expect(review()).rejects.toThrow('concluído');
    expect(await command({ kind: 'undo', orderId, pendingId: pending.pendingId! })).toMatchObject({
      success: true,
    });
    expect(
      await db.orderOutboxEvent.count({
        where: { orderId, eventType: { in: ['ORDER_COMPLETED', 'PAYMENT_UPDATED'] } },
      }),
    ).toBe(0);
    expect(await finish()).toMatchObject({ success: true });
    await expire(orderId);
    expect(await track()).toMatchObject({ status: 'DELIVERED', paymentStatus: 'PAID' });
    expect(await review()).toMatchObject({ rating: 5 });
    await expect(review()).rejects.toThrow();
    expect(
      await db.orderOutboxEvent.count({ where: { orderId, eventType: 'ORDER_COMPLETED' } }),
    ).toBe(1);
    const final = await view();
    expect(final.done).toMatchObject([{ cash: 5000, fee: 500 }]);
    const shiftId = final.shift!.id;
    expect(await command({ kind: 'close', shiftId })).toMatchObject({ success: true });
    const settle = { kind: 'settle' as const, shiftId, amount: 15000, note: '' };
    expect(await command(settle)).toMatchObject({ success: false });
    as(owner);
    expect(await command(settle)).toMatchObject({ success: true });
    expect(await db.payment.count({ where: { orderId, status: 'PAID' } })).toBe(1);
  });
});
