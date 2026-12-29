'use server';
import { requirePermission, requireTenantStoreAccess } from '@/server/auth';
import { Permission } from '@/server/permissions';
import { getDb } from '@/server/database/client';
import { actionError, actionSuccess, BusinessRuleError } from '@/server/errors';
import { courierView } from '@/server/services/courier-view';
import { operate } from '@/server/services/courier-operation';
import { finalizeDue } from '@/server/services/courier-completion';
import { dispatchCommittedOrderEvents } from '@/server/services/order-event-dispatch.service';
import { syncOrdersAfterCommit } from '@/server/services/store-notification-sync.service';
import {
  notifyCourierDeliveries,
  triggerOrderUpdated,
  triggerPaymentUpdated,
} from '@/lib/pusher/server';
import type { OrderStatusMutationResult } from '@/server/services/order-mutation.types';
import { requestSchema, type Request } from './commands';

async function publish(results: OrderStatusMutationResult[]) {
  await Promise.allSettled(
    results.map((r) =>
      dispatchCommittedOrderEvents({
        eventIds: r.outboxEventIds,
        publishDirect: async () => {
          await triggerOrderUpdated(r.storeId, r.orderId, r.status);
          if (r.paymentUpdated) await triggerPaymentUpdated(r.storeId, r.orderId, r.paymentStatus);
        },
      }),
    ),
  );
}
export async function readCourier(storeId: string) {
  try {
    const { tenantId, userId } = await requirePermission(Permission.DELIVER_ORDERS);
    const c = { tenantId, userId, storeId };
    const db = getDb();
    if (typeof storeId !== 'string' || !storeId) throw new BusinessRuleError('Selecione uma loja.');
    await publish(await finalizeDue(db, c));
    return actionSuccess(await courierView(db, c));
  } catch (e) {
    return actionError(e);
  }
}
export async function runCourier(input: Request) {
  try {
    const parsed = requestSchema.safeParse(input);
    if (!parsed.success) throw new BusinessRuleError('Confira os dados e os valores informados.');
    const { storeId, body: b } = parsed.data;
    const permission =
      b.kind === 'configure'
        ? Permission.MANAGE_TEAM
        : b.kind === 'settle' || b.kind === 'adjust' || b.kind === 'openFor'
          ? Permission.SETTLE_COURIERS
          : b.kind === 'resolve'
            ? Permission.UPDATE_ORDER_STATUS
            : Permission.DELIVER_ORDERS;
    const session =
      permission === Permission.DELIVER_ORDERS
        ? await requirePermission(permission)
        : (await requireTenantStoreAccess(storeId, permission)).session;
    const { tenantId, userId } = session;
    const db = getDb();
    const results = await operate(db, { tenantId, userId, storeId }, session.name, parsed.data);
    // Problema informado ou resolvido não passa pela fila de eventos do pedido.
    if ('orderId' in b) await syncOrdersAfterCommit([b.orderId], db);
    // O pedido já foi gravado. Falhas de entrega dos avisos não devem
    // transformar uma operação confirmada em recusa para a fila do celular.
    const notifyShifts = async () => {
      const shifts = await db.courierShift.findMany({
        where: {
          tenantId,
          storeId,
          ...(b.kind === 'settle' ? { id: b.shiftId } : { closedAt: null }),
        },
        select: { userId: true },
      });
      await Promise.allSettled(
        [...new Set([...shifts.map((s) => s.userId), userId])].map((id) =>
          notifyCourierDeliveries(tenantId, id),
        ),
      );
    };
    const notices = await Promise.allSettled([
      publish(results),
      notifyShifts(),
      ...('orderId' in b
        ? [
            Promise.resolve().then(() =>
              triggerOrderUpdated(storeId, b.orderId, 'OUT_FOR_DELIVERY', {
                notifyCustomer: false,
              }),
            ),
          ]
        : []),
    ]);
    if (notices.some((n) => n.status === 'rejected'))
      console.warn('[COURIER_NOTIFICATION_PENDING]', input.id);
    return actionSuccess({ id: input.id });
  } catch (e) {
    return actionError(e);
  }
}
export async function readOffice(storeId: string) {
  try {
    const {
      session: { tenantId },
    } = await requireTenantStoreAccess(storeId, Permission.MANAGE_TEAM);
    const db = getDb();
    const config = await db.courierProgram.findFirst({
      where: { storeId, tenantId },
      include: { links: true },
    });
    const members = await db.tenantMember.findMany({
      where: {
        tenantId,
        role: 'COURIER',
        removedAt: null,
        isActive: true,
        user: { isActive: true },
      },
      select: { user: { select: { id: true, name: true } } },
    });
    const shifts = await db.courierShift.findMany({
      where: { tenantId, storeId },
      include: { entries: { orderBy: { createdAt: 'asc' } }, receipts: true, stops: true },
      orderBy: { startedAt: 'desc' },
    });
    const users = await db.user.findMany({
      where: { id: { in: shifts.map((s) => s.userId) } },
      select: { id: true, name: true },
    });
    return actionSuccess({
      config,
      members: members.map((m) => m.user),
      shifts: shifts.map((s) => ({
        id: s.id,
        name: users.find((u) => u.id === s.userId)?.name,
        userId: s.userId,
        started: s.startedAt,
        closing: !!s.requestedAt,
        closed: !!s.closedAt,
        entries: s.entries,
        initial: s.initial,
        count: s.receipts.length,
        open: s.stops.length,
        expected: s.receipts.reduce((v, r) => v + r.cash, s.initial),
        earned: s.receipts.reduce((v, r) => v + (r.fee ?? 0), 0),
      })),
    });
  } catch (e) {
    return actionError(e);
  }
}
export async function readStops(storeId: string) {
  try {
    const {
      session: { tenantId },
    } = await requireTenantStoreAccess(storeId, Permission.UPDATE_ORDER_STATUS);
    const db = getDb();
    const stops = await db.courierStop.findMany({
      where: { shift: { tenantId, storeId } },
      select: { orderId: true, assignedAt: true, issue: true, note: true, dueAt: true },
    });
    const orders = await db.order.findMany({
      where: {
        tenantId,
        storeId,
        status: 'OUT_FOR_DELIVERY',
        modality: 'DELIVERY',
        id: { in: stops.map((s) => s.orderId) },
      },
      select: { id: true, orderNumber: true, paymentMethod: true, paymentStatus: true },
    });
    return actionSuccess(
      stops.map((s) => ({
        ...s,
        assignedAt: s.assignedAt.toISOString(),
        order: orders.find((o) => o.id === s.orderId),
      })),
    );
  } catch (e) {
    return actionError(e);
  }
}
