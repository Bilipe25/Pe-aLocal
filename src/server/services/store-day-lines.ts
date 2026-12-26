import 'server-only';

import type { PaymentMethodType, Prisma } from '@prisma/client';

import { moneyForm, type DayLine } from '@/domain/store-day/summary';
import type { CashMovementDto, DayCourierDto } from '@/types/store-day';

import type { DayContext, DayWindow } from './store-day-context';

type Tx = Prisma.TransactionClient;

/**
 * Uma venda pode ganhar a hora pouco antes do fechamento e só ser gravada depois.
 * Ela não está na lista congelada, então o dia seguinte a recolhe.
 */
const STRAGGLER_MS = 2 * 60_000;

export type LoadedLine = DayLine & { receivedById?: string | null };

const key = (source: string, sourceId: string) => `${source}:${sourceId}`;

/** Forma em que o dinheiro voltou; sem resposta, a mesma do pagamento. */
export function refundForm(payment: {
  method: PaymentMethodType;
  refundMethod: PaymentMethodType | null;
}) {
  return moneyForm(payment.refundMethod ?? payment.method);
}

export async function loadDayLines(
  tx: Tx,
  { tenantId, storeId }: DayContext,
  window: DayWindow,
  movements: readonly { id: string; direction: string; amountCents: number }[],
) {
  const from = window.afterClosing ? new Date(window.from.getTime() - STRAGGLER_MS) : window.from;
  const during = { gte: from, lt: window.to };
  const store = { tenantId, storeId };

  const paid = await tx.order.findMany({
    where: { ...store, payment: { is: { status: { in: ['PAID', 'REFUNDED'] }, paidAt: during } } },
    select: {
      id: true,
      deliveryFee: true,
      discount: true,
      total: true,
      modality: true,
      payment: {
        select: {
          method: true,
          status: true,
          amount: true,
          confirmedBy: true,
          refundMethod: true,
          splitSettled: true,
        },
      },
    },
  });
  const tablePayments = await tx.diningSessionPayment.findMany({
    where: { ...store, status: 'CONFIRMED', confirmedAt: during },
    select: { id: true, method: true, amountCents: true, createdById: true, confirmedById: true },
  });
  const refunds = await tx.order.findMany({
    where: { ...store, payment: { is: { status: 'REFUNDED', refundedAt: during } } },
    select: { id: true, payment: { select: { method: true, refundMethod: true, amount: true } } },
  });
  const shifts = await tx.courierShift.findMany({
    where: { ...store, startedAt: during, initial: { gt: 0 } },
    select: { id: true, initial: true },
  });
  const settlements = await tx.courierSettlement.findMany({
    where: { shift: store, createdAt: during, amount: { not: 0 } },
    select: { id: true, amount: true },
  });
  const withCourier = await tx.courierReceipt.findMany({
    where: { orderId: { in: paid.map((order) => order.id) }, cash: { gt: 0 } },
    select: { orderId: true, cash: true },
  });
  const courierCash = new Map(withCourier.map((receipt) => [receipt.orderId, receipt.cash]));

  const lines: LoadedLine[] = [];
  for (const order of paid) {
    const payment = order.payment!;
    const refunded = payment.status === 'REFUNDED';
    if (payment.splitSettled) {
      lines.push({
        source: 'TABLE_ORDER',
        sourceId: order.id,
        amountCents: payment.amount,
        refunded,
      });
      if (refunded) {
        lines.push({
          source: 'TABLE_REFUND',
          sourceId: order.id,
          amountCents: payment.amount,
          form: refundForm(payment),
        });
      }
    } else {
      lines.push({
        source: 'ORDER',
        sourceId: order.id,
        amountCents: payment.amount,
        form: moneyForm(payment.method),
        refunded,
        courierCents: courierCash.get(order.id) ?? 0,
        receivedById: payment.confirmedBy,
      });
    }
  }
  for (const payment of tablePayments) {
    lines.push({
      source: 'TABLE_PAYMENT',
      sourceId: payment.id,
      amountCents: payment.amountCents,
      form: moneyForm(payment.method),
      receivedById: payment.createdById ?? payment.confirmedById,
    });
  }
  for (const { id, payment } of refunds) {
    if (refundForm(payment!) !== 'CASH') continue;
    lines.push({ source: 'CASH_REFUND', sourceId: id, amountCents: payment!.amount });
  }
  for (const { id, initial } of shifts) {
    lines.push({ source: 'COURIER_FLOAT', sourceId: id, amountCents: initial });
  }
  for (const { id, amount } of settlements) {
    lines.push({ source: 'COURIER_RETURN', sourceId: id, amountCents: amount });
  }

  // O que outro dia já congelou não entra de novo. Um Pix que estava pendente ao
  // fechar vira ajuste daquele dia quando for confirmado.
  const frozen = new Set(
    (
      await tx.storeDayLine.findMany({
        where: { storeId, sourceId: { in: [...new Set(lines.map((line) => line.sourceId))] } },
        select: { source: true, sourceId: true },
      })
    ).map((line) => key(line.source, line.sourceId)),
  );
  const own = lines.filter((line) => {
    if (frozen.has(key(line.source, line.sourceId))) return false;
    const isPix =
      (line.source === 'ORDER' || line.source === 'TABLE_PAYMENT') && line.form === 'PIX';
    return !(isPix && frozen.has(key('PENDING_PIX', line.sourceId)));
  });
  for (const { id, direction, amountCents } of movements) {
    own.push({
      source: direction === 'IN' ? 'CASH_IN' : 'CASH_OUT',
      sourceId: id,
      amountCents,
    });
  }

  const counted = new Set(
    own.flatMap((line) =>
      (line.source === 'ORDER' || line.source === 'TABLE_ORDER') && !line.refunded
        ? [line.sourceId]
        : [],
    ),
  );
  const orders = paid.filter((order) => counted.has(order.id));
  return {
    lines: own,
    orderCount: orders.length,
    deliveryFeeCents: orders.reduce((sum, order) => sum + order.deliveryFee, 0),
    untrackedDeliveryCents: orders.reduce(
      (sum, { id, modality, payment }) =>
        modality === 'DELIVERY' && payment!.method === 'CASH' && !courierCash.has(id)
          ? sum + payment!.amount
          : sum,
      0,
    ),
    discountCents: orders.reduce((sum, order) => sum + order.discount, 0),
    refunded: own.reduce(
      (sum, line) =>
        (line.source === 'ORDER' || line.source === 'TABLE_ORDER') && line.refunded
          ? { count: sum.count + 1, cents: sum.cents + line.amountCents }
          : sum,
      { count: 0, cents: 0 },
    ),
  };
}

/** Taxa de serviço, cancelamentos e o que ainda está em aberto. */
export async function loadDayFacts(tx: Tx, context: DayContext, window: DayWindow) {
  const { tenantId, storeId } = context;
  const store = { tenantId, storeId };
  const during = { gte: window.from, lt: window.to };
  const before = { lt: window.to };

  const fees = await tx.diningTableSession.aggregate({
    where: { ...store, status: 'CLOSED', closedAt: during },
    _sum: { serviceFeeCents: true },
  });
  const cancelled = await tx.order.aggregate({
    where: { ...store, status: 'CANCELLED', cancelledAt: during },
    _count: true,
    _sum: { total: true },
  });
  const openOrders = await tx.order.findMany({
    where: { ...store, status: { notIn: ['DELIVERED', 'CANCELLED'] }, createdAt: before },
    select: {
      id: true,
      status: true,
      orderNumber: true,
      total: true,
      modality: true,
      scheduledFor: true,
      paymentMethod: true,
      paymentStatus: true,
      payment: { select: { provider: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
  const servedWithPix = await tx.order.findMany({
    where: {
      ...store,
      status: 'DELIVERED',
      paymentMethod: 'PIX',
      paymentStatus: 'CUSTOMER_REPORTED_PAID',
      createdAt: before,
    },
    select: { id: true, total: true },
  });
  const tables = await tx.diningTableSession.count({
    where: { ...store, status: 'OPEN', mergedIntoSessionId: null, openedAt: before },
  });
  const tablePix = await tx.diningSessionPayment.findMany({
    where: { ...store, status: 'PENDING', createdAt: before },
    select: { id: true, amountCents: true },
  });

  const awaitsPix = openOrders.filter(
    (order) =>
      order.paymentMethod === 'PIX' &&
      (order.paymentStatus === 'CUSTOMER_REPORTED_PAID' ||
        // Na mesa, Pix pendente é só a forma padrão de uma conta ainda aberta.
        (order.paymentStatus === 'PENDING' && order.modality !== 'DINE_IN')),
  );
  const orderPix = [...awaitsPix.filter((order) => !order.payment?.provider), ...servedWithPix].map(
    (order) => ({ id: order.id, cents: order.total }),
  );
  const manualPix = [
    ...orderPix,
    ...tablePix.map((payment) => ({ id: payment.id, cents: payment.amountCents })),
  ];
  const listed = new Set(manualPix.map((pix) => pix.id));
  const orders = openOrders.filter(
    (order) =>
      !listed.has(order.id) &&
      // A mesa aberta já aparece no item dela.
      order.modality !== 'DINE_IN' &&
      // Pagamento online se confirma ou expira sozinho.
      order.status !== 'AWAITING_PAYMENT' &&
      (!order.scheduledFor || order.scheduledFor < window.to),
  );
  return {
    serviceFeeCents: fees._sum.serviceFeeCents ?? 0,
    cancelled: { count: cancelled._count, cents: cancelled._sum.total ?? 0 },
    openOrders: orders.length,
    openOrderNumbers: orders.slice(0, 3).map((order) => order.orderNumber),
    openOrderId: orders[0]?.id ?? null,
    /** Sem pedido, o Pix é de uma conta de mesa. */
    pixOrderId: orderPix[0]?.id ?? null,
    openTables: tables,
    pixCount: manualPix.length,
    pixCents: manualPix.reduce((sum, pix) => sum + pix.cents, 0),
    /** Congelados ao fechar: se forem pagos depois, viram ajuste deste dia. */
    pendingPix: [
      ...manualPix,
      ...awaitsPix
        .filter((order) => order.payment?.provider)
        .map((order) => ({ id: order.id, cents: order.total })),
    ],
  };
}

export async function loadDayCouriers(tx: Tx, context: DayContext, window: DayWindow) {
  const { tenantId, storeId } = context;
  const during = { gte: window.from, lt: window.to };
  const shifts = await tx.courierShift.findMany({
    where: {
      tenantId,
      storeId,
      OR: [
        { startedAt: during },
        { closedAt: null, startedAt: { lt: window.to } },
        { entries: { some: { createdAt: during } } },
      ],
    },
    include: { receipts: { select: { cash: true, fee: true } }, entries: true },
    orderBy: { startedAt: 'asc' },
  });
  const names = await userNames(
    tx,
    shifts.map((shift) => shift.userId),
  );
  const paid = await paidShifts(
    tx,
    shifts.map((shift) => shift.id),
  );
  return shifts.map((shift): DayCourierDto => ({
    shiftId: shift.id,
    name: names.get(shift.userId) ?? 'Entregador',
    status: shift.closedAt ? 'SETTLED' : shift.requestedAt ? 'WAITING' : 'WORKING',
    initialCents: shift.initial,
    cashCents: shift.receipts.reduce((sum, receipt) => sum + receipt.cash, 0),
    deliveries: shift.receipts.length,
    earnedCents: shift.receipts.reduce((sum, receipt) => sum + (receipt.fee ?? 0), 0),
    paidFromDrawer: paid.has(shift.id),
    returnedCents: shift.closedAt
      ? shift.entries.reduce((sum, entry) => sum + entry.amount, 0)
      : null,
    settledAt: shift.closedAt?.toISOString() ?? null,
  }));
}

/** Turnos pagos pelo caixa, sem contar os que foram desfeitos. */
export async function paidShifts(tx: Tx, shiftIds: string[]) {
  if (!shiftIds.length) return new Set<string>();
  const movements = await tx.storeCashMovement.findMany({
    where: { shiftId: { in: shiftIds } },
    select: { id: true, shiftId: true, reversesId: true },
  });
  const undone = new Set(movements.map((movement) => movement.reversesId));
  return new Set(
    movements
      .filter((movement) => !movement.reversesId && !undone.has(movement.id))
      .map((movement) => movement.shiftId!),
  );
}

export async function userNames(tx: Tx, ids: readonly (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return new Map<string, string>();
  const users = await tx.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(users.map((user) => [user.id, user.name]));
}

export async function loadMovements(tx: Tx, dayId: string | null) {
  if (!dayId) return { rows: [], dtos: [] as CashMovementDto[] };
  const rows = await tx.storeCashMovement.findMany({
    where: { dayId },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });
  const names = await userNames(
    tx,
    rows.map((row) => row.createdById),
  );
  const undone = new Set(rows.map((row) => row.reversesId));
  return {
    rows,
    dtos: rows.map((row): CashMovementDto => ({
      id: row.id,
      direction: row.direction === 'IN' ? 'IN' : 'OUT',
      amountCents: row.amountCents,
      reason: row.reason,
      byName: names.get(row.createdById) ?? 'Equipe',
      at: row.createdAt.toISOString(),
      reversed: undone.has(row.id),
      isReversal: row.reversesId !== null,
    })),
  };
}
