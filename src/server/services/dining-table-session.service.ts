import 'server-only';

import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';

import {
  buildDiningSessionFinancialSummary,
  buildDiningTableProgress,
  canAutoRolloverDiningSession,
  countBlockingServiceRequests,
  DINING_SERVICE_REQUEST_COOLDOWN_MS,
  evaluateDiningSessionClose,
  getDiningSessionLastActivity,
  isDiningSessionStale,
} from '@/domain/dining-room';
import { diningCartScopeId } from '@/domain/dining-tables';
import { buildTableBill } from '@/domain/table-bill';
import { canTransitionOrder } from '@/domain/orders/order-workflow';
import { canTransitionPayment } from '@/domain/orders/payment-workflow';
import { getOrderCapabilities } from '@/features/orders/capabilities';
import {
  closeDiningSessionSchema,
  diningServiceRequestSchema,
  diningSessionTokenSchema,
  resolveDiningServiceRequestSchema,
  transferDiningSessionSchema,
  type CloseDiningSessionInput,
  type DiningServiceRequestInput,
  type ResolveDiningServiceRequestInput,
  type TransferDiningSessionInput,
} from '@/schemas/dining-room';
import { requireTenantStoreAccess } from '@/server/auth';
import { getDb } from '@/server/database/client';
import {
  BusinessRuleError,
  ConcurrencyError,
  ConflictError,
  NotFoundError,
  RateLimitError,
  ValidationError,
} from '@/server/errors';
import { triggerDiningRoomUpdated } from '@/lib/pusher/server';
import { hasTenantPermission, Permission } from '@/server/permissions';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import * as sessionRepo from '@/server/repositories/dining-table-session.repository';
import { createDiningRoomOperationalEvent } from '@/server/services/operational-outbox.service';
import {
  activePayments,
  closeBlockedReason,
  findBillSession,
  sessionBill,
  sessionServiceFee,
  toTableBillDto,
  type TableActor,
} from '@/server/services/table-bill-core';
import type {
  DiningBillItemDto,
  DiningRoomSnapshotDto,
  DiningSessionDetailDto,
  PublicDiningSessionDto,
} from '@/types/dining-room';

type CheckoutSessionClient = Prisma.TransactionClient;

export function generateSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function parseDiningInput<T>(
  result:
    | { success: true; data: T }
    | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } },
) {
  if (result.success) return result.data;
  throw new ValidationError(
    'Os dados do atendimento são inválidos.',
    result.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
  );
}

/**
 * Disputa entre duas transações. No `SELECT … FOR UPDATE` o Prisma a informa como P2010;
 * no fim da gravação (gatilhos adiados), o erro do driver chega sem código do Prisma.
 */
export function isRetryableTransactionError(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    const cause =
      error instanceof Error ? (error.cause as { originalCode?: unknown } | null) : null;
    return cause?.originalCode === '40001' || cause?.originalCode === '40P01';
  }
  return (
    error.code === 'P2034' || (error.code === 'P2010' && /\b(40001|40P01)\b/.test(error.message))
  );
}

const MAX_TRANSACTION_ATTEMPTS = 5;

export async function runSerializableDiningOperation<T>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await getDb().$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 5_000,
        timeout: 15_000,
      });
    } catch (error) {
      if (!isRetryableTransactionError(error) || attempt === MAX_TRANSACTION_ATTEMPTS) throw error;
      // Toques simultâneos não voltam a disputar no mesmo instante.
      await new Promise((resolve) => setTimeout(resolve, attempt * 20 * (1 + Math.random())));
    }
  }
  throw new Error('unreachable dining session transaction retry state');
}

function billItem(item: {
  id: string;
  productName: string;
  quantity: number;
  itemTotal: number;
  notes: string | null;
  options: Array<{ optionName: string }>;
}): DiningBillItemDto {
  return {
    id: item.id,
    name: item.productName,
    quantity: item.quantity,
    totalCents: item.itemTotal,
    details: item.options.map((option) => option.optionName),
    notes: item.notes,
  };
}

export async function resolveOpenServiceRequests(
  tx: Prisma.TransactionClient,
  sessionId: string,
  now: Date,
  resolvedById?: string,
  type?: 'ASSISTANCE' | 'BILL',
) {
  return tx.diningTableServiceRequest.updateMany({
    where: { diningTableSessionId: sessionId, status: 'OPEN', ...(type ? { type } : {}) },
    data: { status: 'RESOLVED', resolvedAt: now, resolvedById, version: { increment: 1 } },
  });
}

export function mergedSessionMessage(tableLabel: string) {
  return `Esta mesa está junto com a ${tableLabel}. Faça isso na ${tableLabel}.`;
}

/** Fechar a mesa principal libera as que foram juntadas a ela. */
async function closeMergedSessions(
  tx: Prisma.TransactionClient,
  sessionId: string,
  now: Date,
  closedById?: string,
) {
  return tx.diningTableSession.updateMany({
    where: { mergedIntoSessionId: sessionId, status: 'OPEN' },
    data: { status: 'CLOSED', closedAt: now, closedById, version: { increment: 1 } },
  });
}

export async function getOrCreateDiningSessionForCheckout(
  tx: CheckoutSessionClient,
  table: { id: string; tenantId: string; storeId: string },
  now: Date,
  openedBy?: { userId: string; guestCount?: number },
) {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${`dining-session:${table.tenantId}:${table.storeId}:${table.id}`}, 0))
  `;

  const own = await sessionRepo.findOpenSessionForTable(tx, {
    tenantId: table.tenantId,
    storeId: table.storeId,
    diningTableId: table.id,
  });
  // Mesa juntada: o pedido entra na conta da mesa principal.
  const current = own?.mergedInto?.status === 'OPEN' ? own.mergedInto : own;

  if (current) {
    const lastActivityAt = getDiningSessionLastActivity({
      // O garçom que lança itens renova `lastOrderAt` e mantém a mesma conta.
      openedAt: current.lastOrderAt > current.openedAt ? current.lastOrderAt : current.openedAt,
      orders: current.orders,
      openRequests: current.serviceRequests,
    });
    const isStale = isDiningSessionStale(lastActivityAt, now);
    const canRollover = canAutoRolloverDiningSession({
      orders: current.orders,
      openRequestCount: countBlockingServiceRequests(current.serviceRequests),
      lastActivityAt,
      now,
    });
    if (!canRollover && !isStale) return { id: current.id, publicToken: current.publicToken };

    const closed = await tx.diningTableSession.updateMany({
      where: { id: current.id, status: 'OPEN', version: current.version },
      data: { status: 'CLOSED', closedAt: now, version: { increment: 1 } },
    });
    if (closed.count !== 1) throw new ConcurrencyError('O atendimento da mesa');
    await closeMergedSessions(tx, current.id, now);
    if (current.serviceRequests.length > 0) await resolveOpenServiceRequests(tx, current.id, now);
    if (!canRollover) {
      // Esquecido aberto: os pedidos e valores pendentes continuam na Central.
      const pending = evaluateDiningSessionClose({
        orders: current.orders,
        openRequestCount: current.serviceRequests.length,
      });
      await auditRepo.createAuditLog(
        {
          tenantId: table.tenantId,
          storeId: table.storeId,
          action: 'DINING_SESSION_CLOSED',
          entity: 'DiningTableSession',
          entityId: current.id,
          metadata: {
            diningTableId: table.id,
            source: 'AUTO_STALE',
            activeOrderCount: pending.activeOrderCount,
            paymentsRequiringAction: pending.paymentsRequiringAction,
          },
        },
        tx,
      );
    }
  }

  const created = await tx.diningTableSession.create({
    data: {
      tenantId: table.tenantId,
      storeId: table.storeId,
      diningTableId: table.id,
      publicToken: generateSessionToken(),
      openedAt: now,
      lastOrderAt: now,
      ...(openedBy
        ? {
            openedById: openedBy.userId,
            waiterId: openedBy.userId,
            guestCount: openedBy.guestCount,
          }
        : {}),
    },
    select: { id: true, publicToken: true },
  });
  await auditRepo.createAuditLog(
    {
      tenantId: table.tenantId,
      storeId: table.storeId,
      userId: openedBy?.userId,
      action: 'DINING_SESSION_OPENED',
      entity: 'DiningTableSession',
      entityId: created.id,
      metadata: {
        diningTableId: table.id,
        source: openedBy ? 'WAITER' : current ? 'AUTO_ROLLOVER' : 'CHECKOUT',
      },
    },
    tx,
  );
  return created;
}

export async function touchDiningSessionAfterOrder(
  tx: CheckoutSessionClient,
  sessionId: string,
  now: Date,
) {
  await tx.diningTableSession.update({
    where: { id: sessionId },
    data: { lastOrderAt: now, version: { increment: 1 } },
  });
}

export async function getDiningRoomSnapshotForStore(input: {
  tenantId: string;
  storeId: string;
  storeName: string;
  enabledForNewOrders: boolean;
}): Promise<DiningRoomSnapshotDto> {
  const [rows, settings] = await Promise.all([
    sessionRepo.listDiningRoomRows(input.tenantId, input.storeId),
    getDb().storeSettings.findUnique({
      where: { storeId: input.storeId },
      select: { serviceFeeEnabled: true, serviceFeeBasisPoints: true },
    }),
  ]);
  const now = new Date();
  const tables = rows.map((table) => {
    const session = table.sessions[0] ?? null;
    const financial = buildDiningSessionFinancialSummary(session?.orders ?? []);
    const bill = session
      ? buildTableBill({
          orders: session.orders,
          splitSettledCents: session.splitSettledCents,
          serviceFeeBasisPoints: sessionServiceFee(session, settings),
          payments: activePayments(session.payments),
          people: 1,
        })
      : null;
    const progress = buildDiningTableProgress({
      orders: session?.orders ?? [],
      openRequests: session?.serviceRequests ?? [],
    });
    const assistance = session?.serviceRequests.find((request) => request.type === 'ASSISTANCE');
    const billRequest = session?.serviceRequests.find((request) => request.type === 'BILL');
    const request = assistance ?? billRequest ?? null;
    const state = !session
      ? 'FREE'
      : assistance
        ? 'ASSISTANCE'
        : billRequest || bill?.waitingCents
          ? 'BILL'
          : 'OPEN';
    return {
      tableId: table.id,
      label: table.label,
      sortOrder: table.sortOrder,
      isActive: table.isActive,
      state,
      sessionId: session?.id ?? null,
      sessionVersion: session?.version ?? null,
      openedAt: session?.openedAt.toISOString() ?? null,
      lastOrderAt: session?.lastOrderAt.toISOString() ?? null,
      // Mesa juntada não tem pedidos próprios: quem conta é a principal.
      isStale:
        session && !session.mergedInto
          ? isDiningSessionStale(
              getDiningSessionLastActivity({
                openedAt: session.openedAt,
                orders: session.orders,
                openRequests: session.serviceRequests,
              }),
              now,
            )
          : false,
      orderCount: financial.orderCount,
      // Com a taxa, para bater com o que falta receber.
      totalConsideredCents: bill?.totalCents ?? 0,
      pendingCents: bill ? bill.remainingCents + bill.waitingCents : 0,
      waitingPixCents: bill?.waitingCents ?? 0,
      mergedIntoLabel: session?.mergedInto?.diningTable.label ?? null,
      newOrderCount: progress.newOrderCount,
      preparingOrderCount: progress.preparingOrderCount,
      readyOrderCount: progress.readyOrderCount,
      waitingSince: progress.waitingSince?.toISOString() ?? null,
      needsPresenceCheck: progress.needsPresenceCheck,
      openRequest: request
        ? {
            id: request.id,
            type: request.type,
            version: request.version,
            createdAt: request.createdAt.toISOString(),
          }
        : null,
    } satisfies DiningRoomSnapshotDto['tables'][number];
  });
  const totals = tables.reduce(
    (summary, table) => {
      if (table.sessionId) summary.open += 1;
      if (table.state === 'ASSISTANCE') summary.assistance += 1;
      if (table.state === 'BILL') summary.bill += 1;
      return summary;
    },
    { tables: tables.length, open: 0, assistance: 0, bill: 0 },
  );
  return {
    enabledForNewOrders: input.enabledForNewOrders,
    storeId: input.storeId,
    storeName: input.storeName,
    generatedAt: now.toISOString(),
    totals,
    tables,
  };
}

export async function getDiningRoomSnapshot(): Promise<DiningRoomSnapshotDto> {
  const { session, store } = await import('@/server/services/store-context.service').then(
    ({ requireActiveStoreContext }) => requireActiveStoreContext(Permission.VIEW_DINING_ROOM),
  );
  return getDiningRoomSnapshotForStore({
    tenantId: session.tenantId,
    storeId: store.id,
    storeName: store.name,
    enabledForNewOrders: store.entitlement?.dineInQrEnabled === true,
  });
}

export async function getDiningSessionDetail(sessionId: string): Promise<DiningSessionDetailDto> {
  const { session, store } = await import('@/server/services/store-context.service').then(
    ({ requireActiveStoreContext }) => requireActiveStoreContext(Permission.VIEW_DINING_ROOM),
  );
  const row = await sessionRepo.findDiningSessionDetail(session.tenantId, store.id, sessionId);
  if (!row) throw new NotFoundError('Atendimento da mesa');
  const financialSummary = buildDiningSessionFinancialSummary(row.orders);
  const [billSession, transferDestinations] = await Promise.all([
    row.status === 'OPEN'
      ? findBillSession(getDb(), { tenantId: session.tenantId, storeId: store.id }, row.id)
      : Promise.resolve(null),
    row.status === 'OPEN' && !row.mergedInto
      ? sessionRepo.listAvailableTransferDestinations(
          session.tenantId,
          store.id,
          row.diningTable.id,
        )
      : Promise.resolve([]),
  ]);
  const openRequests = row.serviceRequests.filter((request) => request.status === 'OPEN');
  const capabilities = getOrderCapabilities(session);
  const operates = hasTenantPermission(session, Permission.OPERATE_DINING_ROOM);
  const receives = operates && capabilities.canConfirmPayment;
  const bill = billSession
    ? toTableBillDto(billSession, { canReceive: receives, canConfirmPix: receives })
    : null;
  const ordersEvaluation = evaluateDiningSessionClose({
    orders: row.orders,
    openRequestCount: countBlockingServiceRequests(openRequests),
  });
  const closeMessage = row.mergedInto
    ? mergedSessionMessage(row.mergedInto.diningTable.label)
    : (bill?.closeBlockedReason ?? ordersEvaluation.message);
  const closeEvaluation = {
    ...ordersEvaluation,
    canClose: closeMessage === null,
    message: closeMessage,
  };
  const splitInUse = Boolean(billSession?.payments.length);
  return {
    sessionId: row.id,
    storeName: store.name,
    version: row.version,
    status: row.status,
    openedAt: row.openedAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    isStale:
      row.status === 'OPEN' &&
      isDiningSessionStale(
        getDiningSessionLastActivity({ openedAt: row.openedAt, orders: row.orders, openRequests }),
        new Date(),
      ),
    needsPresenceCheck: buildDiningTableProgress({ orders: row.orders, openRequests })
      .needsPresenceCheck,
    canLaunchOrder:
      row.status === 'OPEN' &&
      row.diningTable.isActive &&
      store.entitlement?.posEnabled === true &&
      store.entitlement.dineInQrEnabled &&
      hasTenantPermission(session, Permission.OPERATE_POS),
    table: row.diningTable,
    mergedIntoLabel: row.mergedInto?.diningTable.label ?? null,
    bill,
    orders: row.orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      total: order.total,
      originalTableLabel: order.diningTableLabelSnapshot ?? 'Mesa não identificada',
      createdAt: order.createdAt.toISOString(),
      version: order.version,
      customerName: order.customerName,
      items: order.items.map(billItem),
      onlinePayment: Boolean(order.payment?.provider),
      canReceive:
        receives &&
        // Conta com pagamentos por pessoa só termina de ser recebida por pessoa.
        !splitInUse &&
        !order.payment?.provider &&
        order.status !== 'CANCELLED' &&
        canTransitionPayment(
          {
            status: order.paymentStatus,
            method: order.paymentMethod,
            orderStatus: order.status,
            modality: order.modality,
          },
          'CONFIRM_MANUALLY',
        ),
      nextAction:
        capabilities.canAcceptOrder && canTransitionOrder(order, 'CONFIRMED')
          ? ('ACCEPT' as const)
          : capabilities.canComplete && canTransitionOrder(order, 'DELIVERED')
            ? ('SERVE' as const)
            : null,
    })),
    financialSummary,
    closeEvaluation,
    requests: row.serviceRequests.map((request) => ({
      ...request,
      createdAt: request.createdAt.toISOString(),
      resolvedAt: request.resolvedAt?.toISOString() ?? null,
    })),
    transferDestinations,
  };
}

export async function getPublicDiningSession(
  publicToken: unknown,
): Promise<PublicDiningSessionDto> {
  const parsed = diningSessionTokenSchema.safeParse(publicToken);
  if (!parsed.success) return { state: 'INVALID' };
  const session = await sessionRepo.findPublicSession(parsed.data);
  if (!session) return { state: 'INVALID' };
  if (session.status !== 'OPEN') {
    return {
      state: 'CLOSED',
      tableLabel: session.diningTable.label,
      storeName: session.store.name,
      storeSlug: session.store.slug,
    };
  }
  const orders = await sessionRepo.findPublicSessionBill(session.id);
  const summary = buildDiningSessionFinancialSummary(orders);
  return {
    state: 'OPEN',
    bill: {
      totalCents: summary.totalConsideredCents,
      paidCents: summary.paidCents,
      pendingCents: summary.pendingCents,
      orders: orders.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paid: order.paymentStatus === 'PAID',
        totalCents: order.total,
      })),
    },
    tableLabel: session.diningTable.label,
    storeName: session.store.name,
    storeSlug: session.store.slug,
    continueOrderingHref: `/q/s/${session.publicToken}/menu`,
    publicOperationsEnabled: session.store.entitlement?.dineInQrEnabled === true,
    assistanceRequested: session.serviceRequests.some((request) => request.type === 'ASSISTANCE'),
    billRequested: session.serviceRequests.some((request) => request.type === 'BILL'),
  };
}

/** Onde está o atendimento que este aparelho guardou: a equipe pode ter trocado a mesa. */
export async function getDiningVisit(publicToken: unknown) {
  const parsed = diningSessionTokenSchema.safeParse(publicToken);
  const session = parsed.success ? await sessionRepo.findPublicSession(parsed.data) : null;
  if (!session || session.status !== 'OPEN') return { state: 'ENDED' as const };
  return {
    state: 'OPEN' as const,
    tableLabel: session.diningTable.label,
    tableToken: session.diningTable.publicToken,
    cartScopeId: diningCartScopeId(session.storeId, session.diningTable.publicToken),
  };
}

export async function getDiningSessionOrderingHref(publicToken: unknown) {
  const parsed = diningSessionTokenSchema.safeParse(publicToken);
  if (!parsed.success) return null;
  const session = await sessionRepo.findPublicSession(parsed.data);
  if (!session || session.status !== 'OPEN') return null;
  return `/q/${session.diningTable.publicToken}`;
}

export async function createPublicDiningServiceRequest(
  publicToken: unknown,
  rawInput: DiningServiceRequestInput,
) {
  const token = parseDiningInput(diningSessionTokenSchema.safeParse(publicToken));
  const input = parseDiningInput(diningServiceRequestSchema.safeParse(rawInput));
  const result = await runSerializableDiningOperation(async (tx) => {
    const select = {
      id: true,
      tenantId: true,
      storeId: true,
      status: true,
      diningTableId: true,
      version: true,
      store: { select: { entitlement: { select: { dineInQrEnabled: true } } } },
    } satisfies Prisma.DiningTableSessionSelect;
    const own = await tx.diningTableSession.findUnique({
      where: { publicToken: token },
      select: { ...select, mergedInto: { select } },
    });
    const session = own?.mergedInto ?? own;
    if (!session) throw new NotFoundError('Atendimento da mesa');
    if (session.status !== 'OPEN')
      throw new BusinessRuleError('Este atendimento já foi encerrado.');
    if (!session.store.entitlement?.dineInQrEnabled) {
      throw new BusinessRuleError('As solicitações pelo salão estão pausadas nesta loja.');
    }
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended(${`dining-request:${session.id}:${input.type}`}, 0))
    `;
    const replay = await tx.diningTableServiceRequest.findUnique({
      where: {
        diningTableSessionId_idempotencyKey: {
          diningTableSessionId: session.id,
          idempotencyKey: input.idempotencyKey,
        },
      },
      select: { id: true, type: true, status: true, createdAt: true, version: true },
    });
    if (replay) return { request: replay, created: false, session, outboxEvent: null };
    const open = await tx.diningTableServiceRequest.findFirst({
      where: { diningTableSessionId: session.id, type: input.type, status: 'OPEN' },
      select: { id: true, type: true, status: true, createdAt: true, version: true },
    });
    if (open) return { request: open, created: false, session, outboxEvent: null };

    const recent = await tx.diningTableServiceRequest.findFirst({
      where: { diningTableSessionId: session.id, type: input.type },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { createdAt: true },
    });
    const now = new Date();
    if (recent && now.getTime() - recent.createdAt.getTime() < DINING_SERVICE_REQUEST_COOLDOWN_MS) {
      throw new RateLimitError(
        'A equipe já foi avisada. Aguarde um instante antes de solicitar novamente.',
      );
    }

    const request = await tx.diningTableServiceRequest.create({
      data: {
        tenantId: session.tenantId,
        storeId: session.storeId,
        diningTableSessionId: session.id,
        type: input.type,
        idempotencyKey: input.idempotencyKey,
      },
      select: { id: true, type: true, status: true, createdAt: true, version: true },
    });
    const updatedSession = await tx.diningTableSession.update({
      where: { id: session.id },
      data: { version: { increment: 1 } },
      select: { version: true },
    });
    const outboxEvent = await createDiningRoomOperationalEvent(tx, {
      tenantId: session.tenantId,
      storeId: session.storeId,
      sessionId: session.id,
      tableId: session.diningTableId,
      eventType: 'DINING_REQUEST_OPENED',
      reason: 'REQUEST_OPENED',
      version: updatedSession.version,
    });
    return { request, created: true, session, outboxEvent };
  });

  if (result.created) {
    console.info(
      result.request.type === 'ASSISTANCE'
        ? '[DINING_ASSISTANCE_REQUESTED]'
        : '[DINING_BILL_REQUESTED]',
      {
        storeId: result.session.storeId,
        sessionId: result.session.id,
        diningTableId: result.session.diningTableId,
      },
    );
    await triggerDiningRoomUpdated(result.session.storeId, {
      eventId: result.outboxEvent?.id,
      tableId: result.session.diningTableId,
      sessionId: result.session.id,
      reason: 'REQUEST_OPENED',
      version: result.session.version + 1,
    }).catch(() => undefined);
  }
  return {
    type: result.request.type,
    status: result.request.status,
    created: result.created,
    createdAt: result.request.createdAt.toISOString(),
  };
}

export async function resolveDiningServiceRequest(
  storeId: string,
  rawInput: ResolveDiningServiceRequestInput,
) {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.OPERATE_DINING_ROOM,
  );
  return resolveServiceRequestAs(
    {
      tenantId: session.tenantId,
      storeId: store.id,
      userId: session.userId,
      userName: session.name,
    },
    rawInput,
  );
}

/** Mesma operação para quem já teve a permissão conferida, como o garçom. */
export async function resolveServiceRequestAs(
  actor: TableActor,
  rawInput: ResolveDiningServiceRequestInput,
) {
  const input = parseDiningInput(resolveDiningServiceRequestSchema.safeParse(rawInput));
  const result = await runSerializableDiningOperation(async (tx) => {
    const request = await tx.diningTableServiceRequest.findFirst({
      where: { id: input.requestId, tenantId: actor.tenantId, storeId: actor.storeId },
      select: {
        id: true,
        type: true,
        status: true,
        version: true,
        diningTableSession: { select: { id: true, diningTableId: true, version: true } },
      },
    });
    if (!request) throw new NotFoundError('Solicitação');
    if (request.status === 'RESOLVED') return { request, changed: false, outboxEvent: null };
    const updated = await tx.diningTableServiceRequest.updateMany({
      where: { id: request.id, status: 'OPEN', version: input.expectedVersion },
      data: {
        status: 'RESOLVED',
        resolvedAt: new Date(),
        resolvedById: actor.userId,
        version: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw new ConcurrencyError('A solicitação');
    const updatedSession = await tx.diningTableSession.update({
      where: { id: request.diningTableSession.id },
      data: { version: { increment: 1 } },
      select: { version: true },
    });
    await auditRepo.createAuditLog(
      {
        tenantId: actor.tenantId,
        storeId: actor.storeId,
        userId: actor.userId,
        action: 'DINING_SERVICE_REQUEST_RESOLVED',
        entity: 'DiningTableServiceRequest',
        entityId: request.id,
        metadata: { type: request.type, sessionId: request.diningTableSession.id },
      },
      tx,
    );
    const outboxEvent = await createDiningRoomOperationalEvent(tx, {
      tenantId: actor.tenantId,
      storeId: actor.storeId,
      sessionId: request.diningTableSession.id,
      tableId: request.diningTableSession.diningTableId,
      eventType: 'DINING_REQUEST_RESOLVED',
      reason: 'REQUEST_RESOLVED',
      version: updatedSession.version,
    });
    return { request, changed: true, outboxEvent };
  });
  if (result.changed) {
    console.info('[DINING_REQUEST_RESOLVED]', {
      storeId: actor.storeId,
      requestId: result.request.id,
    });
    await triggerDiningRoomUpdated(actor.storeId, {
      eventId: result.outboxEvent?.id,
      tableId: result.request.diningTableSession.diningTableId,
      sessionId: result.request.diningTableSession.id,
      reason: 'REQUEST_RESOLVED',
      version: result.request.diningTableSession.version + 1,
    }).catch(() => undefined);
  }
  return { changed: result.changed };
}

export async function closeDiningSession(storeId: string, rawInput: CloseDiningSessionInput) {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.OPERATE_DINING_ROOM,
  );
  return closeDiningSessionAs(
    {
      tenantId: session.tenantId,
      storeId: store.id,
      userId: session.userId,
      userName: session.name,
    },
    rawInput,
  );
}

/** Mesma operação para quem já teve a permissão conferida, como o garçom. */
export async function closeDiningSessionAs(actor: TableActor, rawInput: CloseDiningSessionInput) {
  const input = parseDiningInput(closeDiningSessionSchema.safeParse(rawInput));
  const result = await runSerializableDiningOperation(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "dining_table_sessions" WHERE "id" = ${input.sessionId} FOR UPDATE`;
    const current = await tx.diningTableSession.findFirst({
      where: { id: input.sessionId, tenantId: actor.tenantId, storeId: actor.storeId },
      select: {
        id: true,
        status: true,
        version: true,
        diningTableId: true,
        openedAt: true,
        mergedInto: { select: { diningTable: { select: { label: true } } } },
        orders: { select: sessionRepo.diningSessionOrderSelect },
        serviceRequests: {
          where: { status: 'OPEN' },
          select: { id: true, type: true, createdAt: true },
        },
      },
    });
    if (!current) throw new NotFoundError('Atendimento da mesa');
    if (current.status === 'CLOSED') return { current, changed: false, outboxEvent: null };
    if (current.mergedInto) {
      throw new BusinessRuleError(mergedSessionMessage(current.mergedInto.diningTable.label));
    }
    const billSession = await findBillSession(tx, actor, current.id);
    if (!billSession) throw new NotFoundError('Atendimento da mesa');
    const bill = sessionBill(billSession);
    const blockedReason = closeBlockedReason(billSession, bill);
    const evaluation = evaluateDiningSessionClose({
      orders: current.orders,
      openRequestCount: countBlockingServiceRequests(current.serviceRequests),
    });
    const now = new Date();
    const closingStale = blockedReason !== null && input.staleReason !== undefined;
    if (blockedReason !== null && !closingStale) throw new BusinessRuleError(blockedReason);
    if (
      closingStale &&
      !isDiningSessionStale(
        getDiningSessionLastActivity({
          openedAt: current.openedAt,
          orders: current.orders,
          openRequests: current.serviceRequests,
        }),
        now,
      )
    ) {
      throw new BusinessRuleError(
        'Esta mesa teve atividade recente. Conclua as pendências antes de fechar.',
      );
    }
    const updated = await tx.diningTableSession.updateMany({
      where: { id: current.id, status: 'OPEN', version: input.expectedVersion },
      data: {
        status: 'CLOSED',
        closedAt: now,
        closedById: actor.userId,
        // Mesa esquecida: a taxa não foi recebida.
        serviceFeeCents: closingStale ? 0 : bill.serviceFeeCents,
        version: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw new ConcurrencyError('O atendimento da mesa');
    await closeMergedSessions(tx, current.id, now, actor.userId);
    if (current.serviceRequests.length > 0) {
      await resolveOpenServiceRequests(tx, current.id, now, actor.userId);
    }
    await auditRepo.createAuditLog(
      {
        tenantId: actor.tenantId,
        storeId: actor.storeId,
        userId: actor.userId,
        action: 'DINING_SESSION_CLOSED',
        entity: 'DiningTableSession',
        entityId: current.id,
        metadata: {
          diningTableId: current.diningTableId,
          ...(closingStale
            ? {
                source: 'MANUAL_STALE',
                reason: input.staleReason,
                activeOrderCount: evaluation.activeOrderCount,
                paymentsRequiringAction: evaluation.paymentsRequiringAction,
              }
            : {}),
        },
      },
      tx,
    );
    const outboxEvent = await createDiningRoomOperationalEvent(tx, {
      tenantId: actor.tenantId,
      storeId: actor.storeId,
      sessionId: current.id,
      tableId: current.diningTableId,
      eventType: 'DINING_SESSION_CLOSED',
      reason: 'CLOSED',
      version: current.version + 1,
    });
    return { current, changed: true, outboxEvent };
  });
  if (result.changed) {
    console.info('[DINING_SESSION_CLOSED]', {
      storeId: actor.storeId,
      sessionId: result.current.id,
    });
    await triggerDiningRoomUpdated(actor.storeId, {
      eventId: result.outboxEvent?.id,
      tableId: result.current.diningTableId,
      sessionId: result.current.id,
      reason: 'CLOSED',
      version: result.current.version + 1,
    }).catch(() => undefined);
  }
  return { changed: result.changed };
}

export async function transferDiningSession(storeId: string, rawInput: TransferDiningSessionInput) {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.OPERATE_DINING_ROOM,
  );
  return transferDiningSessionAs(
    {
      tenantId: session.tenantId,
      storeId: store.id,
      userId: session.userId,
      userName: session.name,
    },
    rawInput,
  );
}

/** Mesma operação para quem já teve a permissão conferida, como o garçom. */
export async function transferDiningSessionAs(
  actor: TableActor,
  rawInput: TransferDiningSessionInput,
) {
  const input = parseDiningInput(transferDiningSessionSchema.safeParse(rawInput));
  const result = await runSerializableDiningOperation(async (tx) => {
    const lockKeys = [input.sessionId, input.destinationTableId].sort();
    for (const key of lockKeys) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`dining-transfer:${actor.tenantId}:${actor.storeId}:${key}`}, 0))`;
    }
    const current = await tx.diningTableSession.findFirst({
      where: { id: input.sessionId, tenantId: actor.tenantId, storeId: actor.storeId },
      select: {
        id: true,
        status: true,
        version: true,
        diningTableId: true,
        mergedInto: { select: { diningTable: { select: { label: true } } } },
      },
    });
    if (!current) throw new NotFoundError('Atendimento da mesa');
    if (current.status !== 'OPEN')
      throw new BusinessRuleError('Este atendimento já foi encerrado.');
    if (current.mergedInto) {
      throw new BusinessRuleError(mergedSessionMessage(current.mergedInto.diningTable.label));
    }
    if (current.diningTableId === input.destinationTableId) {
      throw new BusinessRuleError('Escolha uma mesa diferente para a transferência.');
    }
    const destination = await tx.storeDiningTable.findFirst({
      where: { id: input.destinationTableId, tenantId: actor.tenantId, storeId: actor.storeId },
      select: { id: true, label: true, isActive: true },
    });
    if (!destination) throw new NotFoundError('Mesa de destino');
    if (!destination.isActive) throw new BusinessRuleError('A mesa de destino está desativada.');
    const occupied = await tx.diningTableSession.findFirst({
      where: {
        diningTableId: destination.id,
        tenantId: actor.tenantId,
        storeId: actor.storeId,
        status: 'OPEN',
      },
      select: { id: true },
    });
    if (occupied) throw new ConflictError(`${destination.label} já está em atendimento.`);
    const updated = await tx.diningTableSession.updateMany({
      where: { id: current.id, status: 'OPEN', version: input.expectedVersion },
      data: { diningTableId: destination.id, version: { increment: 1 } },
    });
    if (updated.count !== 1) throw new ConcurrencyError('O atendimento da mesa');
    await auditRepo.createAuditLog(
      {
        tenantId: actor.tenantId,
        storeId: actor.storeId,
        userId: actor.userId,
        action: 'DINING_SESSION_TRANSFERRED',
        entity: 'DiningTableSession',
        entityId: current.id,
        metadata: { fromDiningTableId: current.diningTableId, toDiningTableId: destination.id },
      },
      tx,
    );
    const outboxEvent = await createDiningRoomOperationalEvent(tx, {
      tenantId: actor.tenantId,
      storeId: actor.storeId,
      sessionId: current.id,
      tableId: destination.id,
      eventType: 'DINING_SESSION_TRANSFERRED',
      reason: 'TRANSFERRED',
      version: current.version + 1,
    });
    return { current, destination, outboxEvent };
  });
  console.info('[DINING_SESSION_TRANSFERRED]', {
    storeId: actor.storeId,
    sessionId: result.current.id,
    fromDiningTableId: result.current.diningTableId,
    toDiningTableId: result.destination.id,
  });
  await triggerDiningRoomUpdated(actor.storeId, {
    eventId: result.outboxEvent.id,
    tableId: result.destination.id,
    sessionId: result.current.id,
    reason: 'TRANSFERRED',
    version: result.current.version + 1,
  }).catch(() => undefined);
  return { tableId: result.destination.id, tableLabel: result.destination.label };
}
