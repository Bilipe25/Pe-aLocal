import type { Prisma, PrismaClient, PaymentMethodType } from '@prisma/client';
import { activeMember, change, event, fail, lockStore, requireLink } from './courier-ledger';
import { transitionOrderInTransaction } from './order-workflow.service';
import { confirmManualPaymentInTransaction } from './order-payment.service';

export function validateCollection(
  order: {
    total: number;
    paymentStatus: string;
    payment: { provider: string | null; amount: number; status: string; method: string } | null;
    paymentMethod: string;
  },
  method: PaymentMethodType | null,
  tendered: number | null,
) {
  const p = order.payment;
  if (
    !p ||
    p.amount !== order.total ||
    p.status !== order.paymentStatus ||
    p.method !== order.paymentMethod
  )
    fail('A loja precisa conferir o pagamento.');
  if (p.status === 'PAID') {
    if (method || tendered !== null) fail('O pedido já foi pago. Não cobre novamente.');
    return;
  }
  if (p.provider || !['PENDING', 'CUSTOMER_REPORTED_PAID'].includes(p.status))
    fail('Aguarde a confirmação da loja ou do pagamento online.');
  if (!method || method === 'CARD_IN_PERSON') fail('Escolha como recebeu.');
  if (p.status === 'CUSTOMER_REPORTED_PAID' && method !== 'PIX')
    fail('O cliente informou um Pix. Confira com a loja antes de mudar.');
  if (method === 'CASH') change(order.total, tendered);
  else if (tendered !== null) fail('O valor em espécie só vale para dinheiro.');
}

async function finish(
  tx: Prisma.TransactionClient,
  orderId: string,
  storeId: string,
  tenantId: string,
) {
  await lockStore(tx, { tenantId, storeId });
  const stop = await tx.courierStop.findUnique({ where: { orderId }, include: { shift: true } });
  if (
    !stop?.pendingId ||
    !stop.dueAt ||
    stop.dueAt.getTime() > Date.now() ||
    stop.shift.storeId !== storeId ||
    stop.shift.closedAt
  )
    return;
  const userId = stop.shift.userId;
  const scope = { tenantId, storeId, userId };
  await requireLink(tx, scope);
  const user = await activeMember(tx, tenantId, userId);
  const o = await tx.order.findFirst({
    where: {
      id: orderId,
      tenantId,
      storeId,
      courierId: userId,
      modality: 'DELIVERY',
      status: 'OUT_FOR_DELIVERY',
    },
    include: { payment: true },
  });
  if (!o || o.version !== stop.expectedVersion) {
    await event(tx, scope, 'CONFLICT', { pendingId: stop.pendingId }, orderId);
    await tx.courierStop.update({
      where: { orderId },
      data: {
        ...clearPending,
        issue: 'Pedido alterado durante a confirmação. Confira o recebimento.',
      },
    });
    return;
  }
  validateCollection(o, stop.method, stop.tendered);
  const context = {
    ...scope,
    userName: user.name,
    onlyCourierId: userId,
    pendingId: stop.pendingId,
    originalMethod: o.paymentMethod,
    canConfirmPayment: true,
    canRefundPayment: false,
  };
  const method = stop.method;
  if (method && method !== o.paymentMethod) {
    await tx.order.update({
      where: { id: orderId, version: o.version },
      data: { paymentMethod: method, changeFor: method === 'CASH' ? stop.tendered : null },
    });
    await tx.payment.update({ where: { orderId, provider: null }, data: { method } });
    await event(
      tx,
      scope,
      'METHOD',
      { from: o.paymentMethod, to: method, originalChange: o.changeFor },
      orderId,
    );
  }
  const pix =
    method === 'PIX'
      ? await confirmManualPaymentInTransaction(tx, context, {
          orderId,
          expectedVersion: o.version,
        })
      : null;
  const result = await transitionOrderInTransaction(
    tx,
    context,
    { orderId, expectedVersion: pix?.version ?? o.version },
    'DELIVERED',
  );
  if (pix) {
    result.outboxEventIds.unshift(...pix.outboxEventIds);
    result.paymentUpdated = true;
  }
  return result;
}
export const clearPending = {
  pendingId: null,
  dueAt: null,
  expectedVersion: null,
  method: null,
  tendered: null,
  fee: null,
};
export async function finalizeDue(
  db: PrismaClient,
  scope?: { storeId: string; userId: string; tenantId: string },
) {
  const due = await db.courierStop.findMany({
    where: { dueAt: { lte: new Date() }, shift: scope },
    orderBy: { dueAt: 'asc' },
    take: 60,
    include: { shift: true },
  });
  const results = [];
  for (const { orderId, shift } of due) {
    try {
      const result = await db.$transaction((tx) =>
        finish(tx, orderId, shift.storeId, shift.tenantId),
      );
      if (result) results.push(result);
    } catch (error) {
      console.error('[COURIER_RETRY]', orderId, error instanceof Error ? error.name : 'unknown');
    }
  }
  return results;
}
