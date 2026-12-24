import 'server-only';

import { Prisma, type OrderStatus, type PaymentMethodType } from '@prisma/client';

import { buildDiningTableProgress } from '@/domain/dining-room';
import { sameItemSet, servingGroup, waiterTableState } from '@/domain/waiter-table';
import {
  triggerDiningRoomUpdated,
  triggerOrderUpdated,
  type DiningRoomInvalidationReason,
} from '@/lib/pusher/server';
import type { PosOrderInput } from '@/schemas/pos';
import {
  acceptTableOrderSchema,
  cancelItemSchema,
  mergeTablesSchema,
  openTableSchema,
  sendItemsSchema,
  serveItemsSchema,
  setGuestsSchema,
  waiterSessionSchema,
  type AcceptTableOrderInput,
  type CancelItemInput,
  type MergeTablesInput,
  type OpenTableInput,
  type SendItemsInput,
  type ServeItemsInput,
  type SetGuestsInput,
  type WaiterSessionInput,
} from '@/schemas/waiter';
import { getDb } from '@/server/database/client';
import {
  AuthorizationError,
  BusinessRuleError,
  ConcurrencyError,
  ConflictError,
  NotFoundError,
} from '@/server/errors';
import { hasTenantPermission, Permission } from '@/server/permissions';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import { createOrder } from '@/server/repositories/order.repository';
import {
  calculateCheckoutQuote,
  toPublicCheckoutQuote,
} from '@/server/services/checkout-quote.service';
import {
  closeDiningSessionAs,
  getOrCreateDiningSessionForCheckout,
  isRetryableTransactionError,
  mergedSessionMessage,
  parseDiningInput,
  runSerializableDiningOperation,
} from '@/server/services/dining-table-session.service';
import { dispatchCommittedOrderEvents } from '@/server/services/order-event-dispatch.service';
import type {
  OrderMutationContext,
  OrderStatusMutationResult,
} from '@/server/services/order-mutation.types';
import {
  acceptOrder,
  cancelOrderInTransaction,
  transitionOrderInTransaction,
} from '@/server/services/order-workflow.service';
import { getStaffCatalog } from '@/server/services/pos-order.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import type { BillActor } from '@/server/services/table-bill.service';
import {
  billSessionSelect,
  sessionBill,
  tablePaymentMethods,
  toTableBillDto,
} from '@/server/services/table-bill-core';
import type { CloseDiningSessionInput } from '@/schemas/dining-room';
import type {
  WaiterItemDto,
  WaiterMenuDto,
  WaiterSessionDto,
  WaiterShiftDto,
  WaiterSnapshotDto,
} from '@/types/waiter';

const SHIFT_HOURS = 12;
const TOP_PRODUCT_DAYS = 30;
const TOP_PRODUCT_LIMIT = 12;

export interface WaiterActor extends BillActor {
  role: 'WAITER';
  storeName: string;
  storeSlug: string;
  canCancelItems: boolean;
}

/** Loja, papel e permissão conferidos em toda chamada; a loja vem da sessão. */
export async function requireWaiter(expectedStoreId: string): Promise<WaiterActor> {
  const { session, store } = await requireActiveStoreContext(
    Permission.SERVE_TABLES,
    expectedStoreId,
  );
  if (!store.entitlement?.posEnabled || !store.entitlement.dineInQrEnabled) {
    throw new AuthorizationError('O plano desta loja não inclui o atendimento nas mesas.');
  }
  return {
    role: 'WAITER',
    tenantId: session.tenantId,
    storeId: store.id,
    storeName: store.name,
    storeSlug: store.slug,
    userId: session.userId,
    userName: session.name,
    canCancelItems: hasTenantPermission(session, Permission.CANCEL_TABLE_ITEMS),
  };
}

function orderContext(actor: WaiterActor): OrderMutationContext {
  return {
    tenantId: actor.tenantId,
    storeId: actor.storeId,
    userId: actor.userId,
    userName: actor.userName,
    canConfirmPayment: false,
    canRefundPayment: false,
  };
}

const scopeOf = (actor: WaiterActor) => ({ tenantId: actor.tenantId, storeId: actor.storeId });

const servingOrderSelect = {
  id: true,
  orderNumber: true,
  status: true,
  paymentStatus: true,
  origin: true,
  total: true,
  version: true,
  createdAt: true,
  statusChangedAt: true,
  acceptedAt: true,
  createdBy: { select: { name: true } },
  items: {
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      productName: true,
      quantity: true,
      itemTotal: true,
      notes: true,
      servedAt: true,
      options: {
        orderBy: [{ groupPosition: 'asc' }, { position: 'asc' }, { id: 'asc' }],
        select: { optionName: true },
      },
    },
  },
} satisfies Prisma.OrderSelect;

type ServingOrder = Prisma.OrderGetPayload<{ select: typeof servingOrderSelect }>;

function servingItems(orders: readonly ServingOrder[]): WaiterItemDto[] {
  return orders.flatMap((order) =>
    order.items.flatMap((item) => {
      const group = servingGroup(order.status, item.servedAt);
      if (!group) return [];
      const since =
        group === 'READY'
          ? order.statusChangedAt
          : group === 'SERVED'
            ? (item.servedAt ?? order.statusChangedAt)
            : order.createdAt;
      return [
        {
          id: item.id,
          orderId: order.id,
          orderNumber: order.orderNumber,
          name: item.productName,
          quantity: item.quantity,
          totalCents: item.itemTotal,
          details: item.options.map((option) => option.optionName),
          notes: item.notes,
          group,
          since: since.toISOString(),
          sentBy: order.createdBy?.name ?? null,
        },
      ];
    }),
  );
}

export async function getWaiterSnapshot(actor: WaiterActor): Promise<WaiterSnapshotDto> {
  const rows = await getDb().storeDiningTable.findMany({
    where: {
      ...scopeOf(actor),
      OR: [{ isActive: true }, { sessions: { some: { status: 'OPEN' } } }],
    },
    orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    select: {
      id: true,
      label: true,
      sessions: {
        where: { status: 'OPEN' },
        take: 1,
        select: {
          id: true,
          guestCount: true,
          openedAt: true,
          waiterId: true,
          waiter: { select: { name: true } },
          mergedInto: { select: { id: true, diningTable: { select: { label: true } } } },
          serviceRequests: { where: { status: 'OPEN' }, select: { type: true, createdAt: true } },
          orders: { orderBy: { createdAt: 'asc' }, select: servingOrderSelect },
        },
      },
    },
  });
  const ready: WaiterSnapshotDto['ready'] = [];
  const tables = rows.map((table): WaiterSnapshotDto['tables'][number] => {
    const session = table.sessions[0] ?? null;
    const readyItems = servingItems(session?.orders ?? []).filter((item) => item.group === 'READY');
    const mine = session?.waiterId === actor.userId;
    if (session && readyItems.length > 0) {
      ready.push({
        sessionId: session.id,
        tableLabel: table.label,
        mine,
        waiterName: session.waiter?.name ?? null,
        readyAt: readyItems.reduce(
          (oldest, item) => (item.since < oldest ? item.since : oldest),
          readyItems[0]!.since,
        ),
        items: readyItems,
      });
    }
    return {
      tableId: table.id,
      label: table.label,
      state: waiterTableState({
        open: session !== null,
        merged: Boolean(session?.mergedInto),
        readyItems: readyItems.length,
        newOrders: session?.orders.filter((order) => order.status === 'PENDING').length ?? 0,
        requests: session?.serviceRequests.map((request) => request.type) ?? [],
      }),
      sessionId: session?.id ?? null,
      guestCount: session?.guestCount ?? null,
      openedAt: session?.openedAt.toISOString() ?? null,
      lastOrderAt: session?.orders.at(-1)?.createdAt.toISOString() ?? null,
      mine,
      waiterName: session?.waiter?.name ?? null,
      readyItemCount: readyItems.length,
      billRequested: session?.serviceRequests.some((request) => request.type === 'BILL') ?? false,
      requestedAt:
        session?.serviceRequests
          .map((request) => request.createdAt.toISOString())
          .toSorted()
          .at(0) ?? null,
      mergedInto: session?.mergedInto
        ? { sessionId: session.mergedInto.id, label: session.mergedInto.diningTable.label }
        : null,
    };
  });
  return {
    storeId: actor.storeId,
    storeName: actor.storeName,
    generatedAt: new Date().toISOString(),
    tables,
    ready: ready.toSorted((left, right) => left.readyAt.localeCompare(right.readyAt)),
  };
}

export async function getWaiterSession(
  actor: WaiterActor,
  rawInput: WaiterSessionInput,
): Promise<WaiterSessionDto> {
  const input = parseDiningInput(waiterSessionSchema.safeParse(rawInput));
  const session = await getDb().diningTableSession.findFirst({
    where: { id: input.sessionId, ...scopeOf(actor) },
    select: {
      ...billSessionSelect,
      waiterId: true,
      waiter: { select: { name: true } },
      serviceRequests: {
        where: { status: 'OPEN' },
        orderBy: { createdAt: 'asc' },
        select: { id: true, type: true, createdAt: true, version: true },
      },
    },
  });
  if (!session) throw new NotFoundError('Atendimento da mesa');
  if (session.status !== 'OPEN') throw new BusinessRuleError('Esta mesa já foi fechada.');
  // Mesa juntada: a comanda é a da mesa principal.
  if (session.mergedIntoSessionId) {
    return getWaiterSession(actor, { sessionId: session.mergedIntoSessionId });
  }
  const [orders, freeTables, openSessions] = await Promise.all([
    getDb().order.findMany({
      where: { diningTableSessionId: session.id, ...scopeOf(actor) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: servingOrderSelect,
    }),
    getDb().storeDiningTable.findMany({
      where: { ...scopeOf(actor), isActive: true, sessions: { none: { status: 'OPEN' } } },
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
      select: { id: true, label: true },
    }),
    getDb().diningTableSession.findMany({
      where: {
        ...scopeOf(actor),
        status: 'OPEN',
        mergedIntoSessionId: null,
        id: { not: session.id },
      },
      orderBy: { diningTable: { sortOrder: 'asc' } },
      select: { id: true, diningTable: { select: { label: true } } },
    }),
  ]);
  return {
    sessionId: session.id,
    version: session.version,
    tableId: session.diningTable.id,
    tableLabel: session.diningTable.label,
    openedAt: session.openedAt.toISOString(),
    guestCount: session.guestCount,
    mine: session.waiterId === actor.userId,
    waiterName: session.waiter?.name ?? null,
    items: servingItems(orders),
    newOrders: orders
      .filter((order) => order.status === 'PENDING')
      .map(({ id, orderNumber, version }) => ({ id, orderNumber, version })),
    needsPresenceCheck: buildDiningTableProgress({ orders, openRequests: [] }).needsPresenceCheck,
    requests: session.serviceRequests.map((request) => ({
      ...request,
      createdAt: request.createdAt.toISOString(),
    })),
    bill: toTableBillDto(session, {
      canReceive: session.store.settings?.waiterCanReceivePayments === true,
      canConfirmPix: false,
    }),
    canCancelItems: actor.canCancelItems,
    freeTables,
    mergeTargets: openSessions.map((open) => ({
      sessionId: open.id,
      label: open.diningTable.label,
    })),
  };
}

export async function getWaiterMenu(actor: WaiterActor): Promise<WaiterMenuDto> {
  const since = new Date(Date.now() - TOP_PRODUCT_DAYS * 24 * 60 * 60_000);
  const [catalog, top] = await Promise.all([
    getStaffCatalog(scopeOf(actor)),
    getDb().$queryRaw<Array<{ productId: string }>>(Prisma.sql`
      SELECT item."productId"
      FROM "orders" table_order
      INNER JOIN "order_items" item ON item."orderId" = table_order."id"
      WHERE table_order."tenantId" = ${actor.tenantId}
        AND table_order."storeId" = ${actor.storeId}
        AND table_order."modality" = 'DINE_IN'::"OrderModality"
        AND table_order."status" <> 'CANCELLED'::"OrderStatus"
        AND table_order."createdAt" >= ${since}
      GROUP BY item."productId"
      ORDER BY SUM(item."quantity") DESC, item."productId" ASC
      LIMIT ${TOP_PRODUCT_LIMIT}
    `),
  ]);
  return { ...catalog, topProductIds: top.map((row) => row.productId) };
}

/** Só o que esta pessoa atendeu, sem nenhum valor em dinheiro. */
export async function getWaiterShift(actor: WaiterActor): Promise<WaiterShiftDto> {
  const since = new Date(Date.now() - SHIFT_HOURS * 60 * 60_000);
  const scope = scopeOf(actor);
  const [tables, orders, served] = await Promise.all([
    getDb().diningTableSession.findMany({
      where: {
        ...scope,
        OR: [{ waiterId: actor.userId }, { openedById: actor.userId }],
        AND: [{ OR: [{ status: 'OPEN' }, { closedAt: { gte: since } }] }],
      },
      orderBy: { openedAt: 'desc' },
      take: 100,
      select: {
        id: true,
        openedAt: true,
        closedAt: true,
        guestCount: true,
        diningTable: { select: { label: true } },
      },
    }),
    getDb().order.findMany({
      where: {
        ...scope,
        modality: 'DINE_IN',
        createdById: actor.userId,
        createdAt: { gte: since },
        status: { not: 'CANCELLED' },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        orderNumber: true,
        createdAt: true,
        diningTableLabelSnapshot: true,
        items: { select: { quantity: true } },
      },
    }),
    getDb().orderItem.aggregate({
      where: { servedById: actor.userId, servedAt: { gte: since }, order: scope },
      _sum: { quantity: true },
    }),
  ]);
  return {
    since: since.toISOString(),
    tables: tables.map((session) => ({
      sessionId: session.id,
      label: session.diningTable.label,
      openedAt: session.openedAt.toISOString(),
      closedAt: session.closedAt?.toISOString() ?? null,
      guestCount: session.guestCount,
    })),
    orders: orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      tableLabel: order.diningTableLabelSnapshot ?? 'Mesa',
      createdAt: order.createdAt.toISOString(),
      itemCount: order.items.reduce((total, item) => total + item.quantity, 0),
    })),
    servedItemCount: served._sum.quantity ?? 0,
  };
}

async function publishTables(
  storeId: string,
  sessions: Array<{ id: string; diningTableId: string; version: number }>,
  reason: DiningRoomInvalidationReason = 'UPDATED',
) {
  await Promise.allSettled(
    sessions.map((session) =>
      triggerDiningRoomUpdated(storeId, {
        tableId: session.diningTableId,
        sessionId: session.id,
        reason,
        version: session.version,
      }),
    ),
  );
}

async function publishOrders(storeId: string, results: OrderStatusMutationResult[]) {
  if (!results.length) return;
  // Um pedido pode avançar várias etapas de uma vez: as telas só precisam da última.
  const latest = new Map(results.map((result) => [result.orderId, result.status]));
  await dispatchCommittedOrderEvents({
    eventIds: results.flatMap((result) => result.outboxEventIds),
    publishDirect: async () => {
      await Promise.all(
        [...latest].map(([orderId, status]) => triggerOrderUpdated(storeId, orderId, status)),
      );
    },
  });
}

/** Trava o atendimento e devolve o principal, quando a mesa foi juntada. */
async function lockOpenSession(
  tx: Prisma.TransactionClient,
  actor: WaiterActor,
  sessionId: string,
) {
  await tx.$executeRaw`SELECT "id" FROM "dining_table_sessions" WHERE "id" = ${sessionId} FOR UPDATE`;
  const session = await tx.diningTableSession.findFirst({
    where: { id: sessionId, ...scopeOf(actor) },
    select: {
      id: true,
      status: true,
      version: true,
      diningTableId: true,
      guestCount: true,
      waiterId: true,
      mergedIntoSessionId: true,
      diningTable: { select: { label: true } },
      mergedInto: { select: { diningTable: { select: { label: true } } } },
      payments: { where: { status: { in: ['PENDING', 'CONFIRMED'] } }, select: { id: true } },
      serviceRequests: { where: { status: 'OPEN' }, select: { id: true, type: true } },
    },
  });
  if (!session) throw new NotFoundError('Atendimento da mesa');
  if (session.status !== 'OPEN') throw new BusinessRuleError('Esta mesa já foi fechada.');
  return session;
}

function touchSession(tx: Prisma.TransactionClient, sessionId: string) {
  return tx.diningTableSession.update({
    where: { id: sessionId },
    data: { version: { increment: 1 } },
    select: { id: true, diningTableId: true, version: true },
  });
}

/** Tocar em mesa livre. Dois garçons ao mesmo tempo caem no mesmo atendimento. */
export async function openTable(actor: WaiterActor, rawInput: OpenTableInput) {
  const input = parseDiningInput(openTableSchema.safeParse(rawInput));
  const result = await runSerializableDiningOperation(async (tx) => {
    const table = await tx.storeDiningTable.findFirst({
      where: { id: input.tableId, ...scopeOf(actor) },
      select: { id: true, tenantId: true, storeId: true, isActive: true },
    });
    if (!table) throw new NotFoundError('Mesa');
    if (!table.isActive) throw new BusinessRuleError('Esta mesa está desativada.');
    const { id } = await getOrCreateDiningSessionForCheckout(tx, table, new Date(), {
      userId: actor.userId,
      guestCount: input.guestCount,
    });
    return tx.diningTableSession.findUniqueOrThrow({
      where: { id },
      select: { id: true, diningTableId: true, version: true },
    });
  });
  await publishTables(actor.storeId, [result]);
  return { sessionId: result.id };
}

export async function setTableGuests(actor: WaiterActor, rawInput: SetGuestsInput) {
  const input = parseDiningInput(setGuestsSchema.safeParse(rawInput));
  const session = await runSerializableDiningOperation(async (tx) => {
    const current = await lockOpenSession(tx, actor, input.sessionId);
    return tx.diningTableSession.update({
      where: { id: current.id },
      data: { guestCount: input.guestCount, version: { increment: 1 } },
      select: { id: true, diningTableId: true, version: true },
    });
  });
  await publishTables(actor.storeId, [session]);
  return { guestCount: input.guestCount };
}

/** "Assumir mesa": passa a contar nas minhas mesas. */
export async function assumeTable(actor: WaiterActor, rawInput: WaiterSessionInput) {
  const input = parseDiningInput(waiterSessionSchema.safeParse(rawInput));
  const session = await runSerializableDiningOperation(async (tx) => {
    const current = await lockOpenSession(tx, actor, input.sessionId);
    if (current.waiterId === actor.userId) return current;
    await auditRepo.createAuditLog(
      {
        ...scopeOf(actor),
        userId: actor.userId,
        action: 'DINING_SESSION_ASSIGNED',
        entity: 'DiningTableSession',
        entityId: current.id,
        metadata: { previousWaiterId: current.waiterId },
      },
      tx,
    );
    return tx.diningTableSession.update({
      where: { id: current.id },
      data: { waiterId: actor.userId, version: { increment: 1 } },
      select: { id: true, diningTableId: true, version: true },
    });
  });
  await publishTables(actor.storeId, [session]);
  return { assumed: true as const };
}

async function findSentOrder(
  actor: WaiterActor,
  input: { idempotencyKey: string; items: Array<{ productId: string; quantity: number }> },
) {
  const order = await getDb().order.findUnique({
    where: {
      storeId_idempotencyKey: { storeId: actor.storeId, idempotencyKey: input.idempotencyKey },
    },
    select: {
      id: true,
      orderNumber: true,
      createdById: true,
      items: { select: { productId: true, quantity: true } },
      itemCancellations: { select: { productId: true, quantity: true } },
    },
  });
  if (!order) return null;
  if (
    order.createdById !== actor.userId ||
    !sameItemSet([...order.items, ...order.itemCancellations], input.items)
  ) {
    throw new ConflictError('Este envio já foi usado em outro pedido. Monte o pedido de novo.');
  }
  return { orderId: order.id, orderNumber: order.orderNumber, created: false };
}

/** Atendimento que recebe os itens, renovado para não ser tratado como esquecido. */
async function prepareSessionForItems(actor: WaiterActor, sessionId: string) {
  const select = {
    id: true,
    status: true,
    waiterId: true,
    diningTable: {
      select: {
        id: true,
        tenantId: true,
        storeId: true,
        label: true,
        version: true,
        isActive: true,
      },
    },
  } satisfies Prisma.DiningTableSessionSelect;
  const own = await getDb().diningTableSession.findFirst({
    where: { id: sessionId, ...scopeOf(actor) },
    select: { ...select, mergedInto: { select } },
  });
  const session = own?.mergedInto ?? own;
  if (!session) throw new NotFoundError('Atendimento da mesa');
  const renewed = await getDb().diningTableSession.updateMany({
    where: { id: session.id, status: 'OPEN' },
    data: {
      lastOrderAt: new Date(),
      ...(session.waiterId ? {} : { waiterId: actor.userId }),
    },
  });
  if (renewed.count !== 1) {
    throw new BusinessRuleError(
      `A ${session.diningTable.label} já foi fechada. Estes itens não foram enviados.`,
    );
  }
  return session;
}

async function createTableOrder(
  actor: WaiterActor,
  sessionId: string,
  input: ReturnType<typeof sendItemsSchema.parse>,
  paymentMethod: PaymentMethodType,
) {
  const session = await prepareSessionForItems(actor, sessionId);
  const items = input.items.map((item) => ({ ...item, kind: 'PRODUCT' as const }));
  const quote = await calculateCheckoutQuote(
    actor.storeSlug,
    { modality: 'DINE_IN', items },
    { channel: 'POS', diningTable: session.diningTable },
  );
  if (!quote) throw new BusinessRuleError('A loja não está disponível agora.');
  const publicQuote = toPublicCheckoutQuote(quote);
  if (publicQuote.issues.length > 0) {
    throw new BusinessRuleError(
      publicQuote.issues[0]!.message,
      publicQuote.issues.map(({ code, message, lineId }) => ({
        code,
        message,
        ...(lineId ? { lineId } : {}),
      })),
    );
  }
  const orderInput: PosOrderInput = {
    modality: 'DINE_IN',
    diningTableId: session.diningTable.id,
    customerName: '',
    customerPhone: '',
    items,
    notes: input.notes,
    paymentMethod: paymentMethod as PosOrderInput['paymentMethod'],
    paidNow: false,
    saveCustomerData: false,
    expectedQuoteFingerprint: publicQuote.quoteFingerprint,
    idempotencyKey: input.idempotencyKey,
  };
  return createOrder({
    input: orderInput,
    pos: { ...orderContext(actor), expectedDiningSessionId: session.id },
  });
}

/**
 * "Enviar para a cozinha". Cada envio é um pedido novo, com preço do servidor:
 * a cozinha recebe e imprime só os itens novos. O reenvio devolve o mesmo pedido.
 */
export async function sendItems(actor: WaiterActor, rawInput: SendItemsInput) {
  const input = parseDiningInput(sendItemsSchema.safeParse(rawInput));
  const sent = await findSentOrder(actor, input);
  if (sent) return sent;

  const settings = await getDb().storeSettings.findUnique({
    where: { storeId: actor.storeId },
    select: billSessionSelect.store.select.settings.select,
  });
  // Provisória: a forma de verdade é a que o cliente usar na hora de pagar.
  const method = tablePaymentMethods(settings).at(-1);
  if (!method) {
    throw new BusinessRuleError(
      'A loja não tem forma de pagamento para mesas. Avise o proprietário: Minha loja, Pagamentos.',
    );
  }

  let result: Awaited<ReturnType<typeof createOrder>>;
  try {
    try {
      result = await createTableOrder(actor, input.sessionId, input, method);
    } catch (error) {
      // Trocaram a mesa ou outro garçom enviou junto: tenta uma vez com a mesa atual.
      if (!(error instanceof ConcurrencyError) && !isRetryableTransactionError(error)) throw error;
      result = await createTableOrder(actor, input.sessionId, input, method);
    }
  } catch (error) {
    // Dois envios iguais ao mesmo tempo: vale o que gravou primeiro.
    const concurrent = await findSentOrder(actor, input);
    if (concurrent) return concurrent;
    throw error;
  }
  await dispatchCommittedOrderEvents({
    eventIds: result.outboxEventIds,
    publishDirect: async () => {
      await triggerOrderUpdated(actor.storeId, result.id, 'CONFIRMED');
    },
  });
  return { orderId: result.id, orderNumber: result.orderNumber, created: result.created };
}

const NEXT_SERVING_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  CONFIRMED: 'PREPARING',
  PREPARING: 'READY',
  READY: 'DELIVERED',
};

/** Todos os itens entregues: o pedido sai da cozinha e fica como entregue. */
async function deliverServedOrder(
  tx: Prisma.TransactionClient,
  actor: WaiterActor,
  orderId: string,
) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      status: true,
      version: true,
      items: { where: { servedAt: null }, take: 1, select: { id: true } },
    },
  });
  const results: OrderStatusMutationResult[] = [];
  if (order.items.length > 0) return results;
  let { version } = order;
  let next = NEXT_SERVING_STATUS[order.status];
  while (next) {
    const result = await transitionOrderInTransaction(
      tx,
      orderContext(actor),
      { orderId, expectedVersion: version },
      next,
    );
    results.push(result);
    version = result.version;
    next = NEXT_SERVING_STATUS[next];
  }
  return results;
}

/** "Entreguei". Repetir o toque não muda nada: vale quem entregou primeiro. */
export async function serveItems(actor: WaiterActor, rawInput: ServeItemsInput) {
  const input = parseDiningInput(serveItemsSchema.safeParse(rawInput));
  const result = await runSerializableDiningOperation(async (tx) => {
    const session = await lockOpenSession(tx, actor, input.sessionId);
    const items = await tx.orderItem.findMany({
      where: {
        id: { in: input.itemIds },
        servedAt: null,
        order: {
          ...scopeOf(actor),
          diningTableSessionId: session.mergedIntoSessionId ?? session.id,
          status: { in: ['CONFIRMED', 'PREPARING', 'READY'] },
        },
      },
      select: { id: true, orderId: true, productName: true, quantity: true },
    });
    if (!items.length) return { served: 0, session: null, orders: [] };
    await tx.orderItem.updateMany({
      where: { id: { in: items.map((item) => item.id) }, servedAt: null },
      data: { servedAt: new Date(), servedById: actor.userId },
    });
    const orders: OrderStatusMutationResult[] = [];
    for (const orderId of new Set(items.map((item) => item.orderId))) {
      orders.push(...(await deliverServedOrder(tx, actor, orderId)));
    }
    await auditRepo.createAuditLog(
      {
        ...scopeOf(actor),
        userId: actor.userId,
        action: 'DINING_ITEMS_SERVED',
        entity: 'DiningTableSession',
        entityId: session.id,
        metadata: { items },
      },
      tx,
    );
    return { served: items.length, session: await touchSession(tx, session.id), orders };
  });
  await publishOrders(actor.storeId, result.orders);
  if (result.session) await publishTables(actor.storeId, [result.session]);
  return { served: result.served };
}

/** O garçom vê a mesa: pode aceitar o pedido que o cliente fez pelo QR Code. */
export async function acceptTableOrder(actor: WaiterActor, rawInput: AcceptTableOrderInput) {
  const input = parseDiningInput(acceptTableOrderSchema.safeParse(rawInput));
  const order = await getDb().order.findFirst({
    where: {
      id: input.orderId,
      ...scopeOf(actor),
      modality: 'DINE_IN',
      diningTableSessionId: input.sessionId,
    },
    select: { id: true, status: true },
  });
  if (!order) throw new NotFoundError('Pedido');
  if (order.status !== 'PENDING') return { accepted: false };
  const result = await acceptOrder(orderContext(actor), {
    orderId: order.id,
    expectedVersion: input.expectedVersion,
  });
  await publishOrders(actor.storeId, [result]);
  return { accepted: true };
}

/** Item já enviado: só com permissão, com motivo, e a cópia dele fica guardada. */
export async function cancelSentItem(actor: WaiterActor, rawInput: CancelItemInput) {
  if (!actor.canCancelItems) {
    throw new AuthorizationError(
      'Você não pode cancelar um item já enviado. Peça ao caixa ou ao gerente.',
    );
  }
  const input = parseDiningInput(cancelItemSchema.safeParse(rawInput));
  const result = await runSerializableDiningOperation(async (tx) => {
    const session = await lockOpenSession(tx, actor, input.sessionId);
    const item = await tx.orderItem.findFirst({
      where: {
        id: input.itemId,
        order: { ...scopeOf(actor), diningTableSessionId: session.id },
      },
      select: {
        id: true,
        productId: true,
        productName: true,
        quantity: true,
        unitPrice: true,
        itemTotal: true,
        notes: true,
        offerGroupId: true,
        options: { select: { optionName: true, groupName: true, optionPrice: true } },
        order: {
          select: {
            id: true,
            status: true,
            paymentStatus: true,
            version: true,
            discount: true,
            _count: { select: { items: true, priceAdjustments: true } },
          },
        },
      },
    });
    if (!item) {
      const cancelled = await tx.orderItemCancellation.findFirst({
        where: { orderItemId: input.itemId, ...scopeOf(actor) },
        select: { id: true },
      });
      if (cancelled) return { orders: [], session: null };
      throw new NotFoundError('Item');
    }
    const { order } = item;
    if (order.status === 'CANCELLED') return { orders: [], session: null };
    if (order.paymentStatus !== 'PENDING') {
      throw new BusinessRuleError('Este item já foi pago. Peça ao caixa para fazer o reembolso.');
    }
    if (order.discount > 0 || item.offerGroupId || order._count.priceAdjustments > 0) {
      throw new BusinessRuleError(
        'Este item faz parte de uma promoção. Peça ao caixa para cancelar o pedido.',
      );
    }

    let orders: OrderStatusMutationResult[] = [];
    if (order._count.items === 1) {
      // Único item do envio: cancela o pedido, e a cozinha recebe o aviso de sempre.
      orders = [
        await cancelOrderInTransaction(tx, orderContext(actor), {
          orderId: order.id,
          expectedVersion: order.version,
          reasonCode: 'OTHER',
          note: input.reason,
        }),
      ];
    } else {
      await tx.orderItemCancellation.create({
        data: {
          ...scopeOf(actor),
          orderId: order.id,
          orderItemId: item.id,
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          itemTotal: item.itemTotal,
          notes: item.notes,
          options: item.options,
          reason: input.reason,
          cancelledById: actor.userId,
        },
      });
      await tx.orderItem.delete({ where: { id: item.id } });
      const updated = await tx.order.updateMany({
        where: { id: order.id, version: order.version },
        data: {
          subtotal: { decrement: item.itemTotal },
          total: { decrement: item.itemTotal },
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw new ConcurrencyError('O pedido');
      await tx.payment.update({
        where: { orderId: order.id },
        data: { amount: { decrement: item.itemTotal } },
      });
      orders = await deliverServedOrder(tx, actor, order.id);
    }

    const after = await tx.diningTableSession.findUniqueOrThrow({
      where: { id: session.id },
      select: billSessionSelect,
    });
    const bill = sessionBill(after);
    if (bill.receivedCents + bill.waitingCents > bill.totalCents) {
      throw new BusinessRuleError(
        'O cliente já pagou por este item. Peça ao caixa para acertar a conta.',
      );
    }
    await auditRepo.createAuditLog(
      {
        ...scopeOf(actor),
        userId: actor.userId,
        action: 'ORDER_ITEM_CANCELLED',
        entity: 'Order',
        entityId: order.id,
        metadata: {
          sessionId: session.id,
          item: item.productName,
          quantity: item.quantity,
          amountCents: item.itemTotal,
          reason: input.reason,
        },
      },
      tx,
    );
    return { orders, session: await touchSession(tx, session.id), changedOrder: order };
  });
  if (result.orders.length) await publishOrders(actor.storeId, result.orders);
  else if (result.changedOrder) {
    // A cozinha precisa atualizar o pedido mesmo sem mudar de etapa.
    await triggerOrderUpdated(
      actor.storeId,
      result.changedOrder.id,
      result.changedOrder.status,
    ).catch(() => undefined);
  }
  if (result.session) await publishTables(actor.storeId, [result.session]);
  return { cancelled: true as const };
}

/** Junta duas mesas numa conta só. Os pedidos passam inteiros para a principal. */
export async function mergeTables(actor: WaiterActor, rawInput: MergeTablesInput) {
  const input = parseDiningInput(mergeTablesSchema.safeParse(rawInput));
  if (input.sessionId === input.intoSessionId) {
    throw new BusinessRuleError('Escolha outra mesa para juntar.');
  }
  const result = await runSerializableDiningOperation(async (tx) => {
    // Sempre na mesma ordem: dois garçons juntando ao contrário não travam um ao outro.
    const locked = new Map<string, Awaited<ReturnType<typeof lockOpenSession>>>();
    for (const id of [input.sessionId, input.intoSessionId].sort()) {
      locked.set(id, await lockOpenSession(tx, actor, id));
    }
    const source = locked.get(input.sessionId)!;
    const target = locked.get(input.intoSessionId)!;
    if (source.mergedIntoSessionId === target.id) {
      return { sessions: [], label: target.diningTable.label };
    }
    for (const session of [source, target]) {
      if (session.mergedInto) {
        throw new BusinessRuleError(mergedSessionMessage(session.mergedInto.diningTable.label));
      }
    }
    if (source.payments.length > 0) {
      throw new BusinessRuleError(
        `A ${source.diningTable.label} já tem pagamento. Termine a conta dela antes de juntar.`,
      );
    }
    const moved = await tx.order.updateMany({
      where: { diningTableSessionId: source.id, ...scopeOf(actor) },
      data: { diningTableSessionId: target.id },
    });
    await tx.diningTableSession.updateMany({
      where: { mergedIntoSessionId: source.id, status: 'OPEN' },
      data: { mergedIntoSessionId: target.id, version: { increment: 1 } },
    });
    for (const request of source.serviceRequests) {
      const repeated = target.serviceRequests.some((open) => open.type === request.type);
      await tx.diningTableServiceRequest.update({
        where: { id: request.id },
        data: repeated
          ? {
              status: 'RESOLVED',
              resolvedAt: new Date(),
              resolvedById: actor.userId,
              version: { increment: 1 },
            }
          : { diningTableSessionId: target.id, version: { increment: 1 } },
      });
    }
    const guests =
      source.guestCount === null && target.guestCount === null
        ? null
        : (source.guestCount ?? 0) + (target.guestCount ?? 0);
    const select = { id: true, diningTableId: true, version: true };
    const sessions = [
      await tx.diningTableSession.update({
        where: { id: target.id },
        data: { guestCount: guests, lastOrderAt: new Date(), version: { increment: 1 } },
        select,
      }),
      await tx.diningTableSession.update({
        where: { id: source.id },
        data: { mergedIntoSessionId: target.id, version: { increment: 1 } },
        select,
      }),
    ];
    await auditRepo.createAuditLog(
      {
        ...scopeOf(actor),
        userId: actor.userId,
        action: 'DINING_SESSION_MERGED',
        entity: 'DiningTableSession',
        entityId: target.id,
        metadata: {
          fromSessionId: source.id,
          fromTable: source.diningTable.label,
          toTable: target.diningTable.label,
          orderCount: moved.count,
        },
      },
      tx,
    );
    return { sessions, label: target.diningTable.label };
  });
  await publishTables(actor.storeId, result.sessions, 'TRANSFERRED');
  return { sessionId: input.intoSessionId, tableLabel: result.label };
}

/** Sem receber na mesa, quem fecha é o caixa; mesa aberta por engano pode ser liberada. */
export async function closeTable(
  actor: WaiterActor,
  input: Pick<CloseDiningSessionInput, 'sessionId' | 'expectedVersion'>,
) {
  const { sessionId } = parseDiningInput(waiterSessionSchema.safeParse(input));
  const session = await getDb().diningTableSession.findFirst({
    where: { id: sessionId, ...scopeOf(actor) },
    select: billSessionSelect,
  });
  if (!session) throw new NotFoundError('Atendimento da mesa');
  if (
    session.store.settings?.waiterCanReceivePayments !== true &&
    sessionBill(session).consumptionCents > 0
  ) {
    throw new AuthorizationError('Nesta loja o caixa fecha a mesa. Envie a conta para o caixa.');
  }
  return closeDiningSessionAs(actor, { sessionId, expectedVersion: input.expectedVersion });
}
