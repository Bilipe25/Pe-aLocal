import 'server-only';

import { isDiningSessionPaymentResolved } from '@/domain/dining-room';
import { triggerDiningRoomUpdated, triggerPaymentUpdated } from '@/lib/pusher/server';
import { receiveDiningBillSchema, type ReceiveDiningBillInput } from '@/schemas/dining-room';
import { requireTenantStoreAccess } from '@/server/auth';
import { BusinessRuleError, NotFoundError } from '@/server/errors';
import { hasTenantPermission, Permission } from '@/server/permissions';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import {
  parseDiningInput,
  resolveOpenServiceRequests,
  runSerializableDiningOperation,
} from '@/server/services/dining-table-session.service';
import { createDiningRoomOperationalEvent } from '@/server/services/operational-outbox.service';
import { dispatchCommittedOrderEvents } from '@/server/services/order-event-dispatch.service';
import type { OrderMutationResult } from '@/server/services/order-mutation.types';
import { confirmManualPaymentInTransaction } from '@/server/services/order-payment.service';

/**
 * Recebe de uma vez os pedidos escolhidos da mesa. Cada pedido continua com o
 * próprio pagamento, histórico e versão: ou todos são confirmados, ou nenhum.
 */
export async function receiveDiningBill(storeId: string, rawInput: ReceiveDiningBillInput) {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.OPERATE_DINING_ROOM,
  );
  const input = parseDiningInput(receiveDiningBillSchema.safeParse(rawInput));
  const context = {
    tenantId: session.tenantId,
    storeId: store.id,
    userId: session.userId,
    userName: session.name,
    canConfirmPayment: hasTenantPermission(session, Permission.CONFIRM_MANUAL_PAYMENT),
    canRefundPayment: false,
  };

  const result = await runSerializableDiningOperation(async (tx) => {
    await tx.$executeRaw`SELECT "id" FROM "dining_table_sessions" WHERE "id" = ${input.sessionId} FOR UPDATE`;
    const current = await tx.diningTableSession.findFirst({
      where: { id: input.sessionId, tenantId: session.tenantId, storeId: store.id },
      select: {
        id: true,
        status: true,
        diningTableId: true,
        orders: {
          select: { id: true, orderNumber: true, status: true, paymentStatus: true, total: true },
        },
        payments: { where: { status: { in: ['PENDING', 'CONFIRMED'] } }, select: { id: true } },
      },
    });
    if (!current) throw new NotFoundError('Atendimento da mesa');
    if (current.status !== 'OPEN')
      throw new BusinessRuleError('Este atendimento já foi encerrado.');
    if (current.payments.length > 0) {
      throw new BusinessRuleError(
        'Esta conta já tem pagamento por pessoa. Termine de receber por pessoa.',
      );
    }

    const byId = new Map(current.orders.map((order) => [order.id, order]));
    const payments: OrderMutationResult[] = [];
    let receivedCents = 0;
    for (const selected of input.orders) {
      const order = byId.get(selected.orderId);
      if (!order) throw new BusinessRuleError('Um dos pedidos não pertence a esta mesa.');
      payments.push(
        await confirmManualPaymentInTransaction(tx, context, {
          ...selected,
          method: input.method,
        }),
      );
      receivedCents += order.total;
      order.paymentStatus = 'PAID';
    }

    const settled = current.orders.every((order) => isDiningSessionPaymentResolved(order));
    // Conta quitada encerra o pedido de conta; enquanto faltar valor, o aviso continua no Salão.
    const resolved = settled
      ? (await resolveOpenServiceRequests(tx, current.id, new Date(), session.userId, 'BILL')).count
      : 0;
    const updated = await tx.diningTableSession.update({
      where: { id: current.id },
      data: { version: { increment: 1 } },
      select: { version: true },
    });
    await auditRepo.createAuditLog(
      {
        tenantId: session.tenantId,
        storeId: store.id,
        userId: session.userId,
        action: 'PAYMENT_CONFIRMED',
        entity: 'DiningTableSession',
        entityId: current.id,
        metadata: {
          diningTableId: current.diningTableId,
          orderCount: payments.length,
          receivedCents,
          method: input.method,
          settled,
        },
      },
      tx,
    );
    const roomEvent = resolved
      ? await createDiningRoomOperationalEvent(tx, {
          tenantId: session.tenantId,
          storeId: store.id,
          sessionId: current.id,
          tableId: current.diningTableId,
          eventType: 'DINING_REQUEST_RESOLVED',
          reason: 'REQUEST_RESOLVED',
          version: updated.version,
        })
      : null;
    return { current, payments, receivedCents, settled, roomEvent, version: updated.version };
  });

  await dispatchCommittedOrderEvents({
    eventIds: result.payments.flatMap((payment) => payment.outboxEventIds),
    publishDirect: async () => {
      await Promise.all(
        result.payments.map((payment) =>
          triggerPaymentUpdated(payment.storeId, payment.orderId, payment.paymentStatus),
        ),
      );
    },
  });
  if (result.roomEvent) {
    await triggerDiningRoomUpdated(store.id, {
      eventId: result.roomEvent.id,
      tableId: result.current.diningTableId,
      sessionId: result.current.id,
      reason: 'REQUEST_RESOLVED',
      version: result.version,
    }).catch(() => undefined);
  }
  return {
    receivedCents: result.receivedCents,
    orderCount: result.payments.length,
    settled: result.settled,
  };
}
