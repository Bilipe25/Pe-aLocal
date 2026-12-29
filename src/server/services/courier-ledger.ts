import type { Prisma, PaymentMethodType } from '@prisma/client';
import { BusinessRuleError } from '@/server/errors';
import type { OrderMutationContext } from './order-mutation.types';
type Tx = Prisma.TransactionClient;
export type Scope = Pick<OrderMutationContext, 'tenantId' | 'storeId' | 'userId'>;
/** Situação da parada quando a própria loja pediu o pedido de volta. */
export const returning = 'Voltando para a loja';
export function fail(message: string): never {
  throw new BusinessRuleError(message);
}
export async function lockStore(tx: Tx, c: Pick<Scope, 'tenantId' | 'storeId'>) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM stores WHERE id=${c.storeId} AND "tenantId"=${c.tenantId} FOR NO KEY UPDATE`;
  if (!rows.length) fail('Loja indisponível.');
}
export async function event(
  tx: Tx,
  c: Scope,
  kind: string,
  payload: Prisma.InputJsonValue,
  orderId?: string,
  id?: string,
) {
  await tx.courierEvent.create({
    data: { id, tenantId: c.tenantId, storeId: c.storeId, actor: c.userId, kind, payload, orderId },
  });
}
export async function activeMember(tx: Tx, tenantId: string, userId: string) {
  const member = await tx.tenantMember.findFirst({
    where: {
      tenantId,
      userId,
      role: 'COURIER',
      isActive: true,
      removedAt: null,
      user: { isActive: true },
    },
    select: { user: { select: { name: true, id: true } } },
  });
  return member?.user ?? fail('Este entregador não está mais disponível. Escolha outro.');
}
export async function program(tx: Tx, c: Scope) {
  return tx.courierProgram.findFirst({
    where: { tenantId: c.tenantId, storeId: c.storeId, enabled: true },
  });
}
export async function requireLink(tx: Tx, c: Scope) {
  await activeMember(tx, c.tenantId, c.userId);
  if (
    !(await tx.courierLink.findFirst({
      where: {
        storeId: c.storeId,
        userId: c.userId,
        program: { tenantId: c.tenantId, enabled: true },
      },
    }))
  )
    fail('Sem acesso a esta loja.');
}
export async function currentShift(tx: Tx, c: Scope) {
  await requireLink(tx, c);
  const shift = await tx.courierShift.findFirst({
    where: { ...c, closedAt: null, requestedAt: null },
  });
  return shift ?? fail('Inicie o turno nesta loja antes de sair.');
}
export async function assignStop(tx: Tx, c: Scope, orderId: string, userId: string | null) {
  await lockStore(tx, c);
  if (!(await program(tx, c))) {
    if (
      userId &&
      (await tx.courierLink.findFirst({
        where: { userId, program: { tenantId: c.tenantId, enabled: true } },
      }))
    )
      fail('Este entregador está vinculado à operação de outra loja.');
    return;
  }
  const old = await tx.courierStop.findUnique({ where: { orderId } });
  if (old?.pendingId) fail('Aguarde a confirmação da entrega.');
  await tx.courierStop.deleteMany({ where: { orderId } });
  if (userId) {
    const shift = await currentShift(tx, { tenantId: c.tenantId, storeId: c.storeId, userId });
    const last = await tx.courierStop.aggregate({
      where: { shiftId: shift.id },
      _max: { position: true },
    });
    await tx.courierStop.create({
      data: { orderId, shiftId: shift.id, position: (last._max.position ?? 0) + 1 },
    });
  }
  await event(tx, c, 'ASSIGN', { userId, previousShift: old?.shiftId ?? null }, orderId);
}
export function change(total: number, amount: number | null) {
  if (amount === null || !Number.isSafeInteger(amount) || amount < total)
    fail('O valor recebido não pode ser menor que o pedido.');
  return amount - total;
}
export async function recordDelivery(
  tx: Tx,
  c: OrderMutationContext,
  o: {
    id: string;
    courierId: string | null;
    total: number;
    paymentMethod: PaymentMethodType;
    paymentStatus: string;
  },
) {
  if (!o.courierId || !(await program(tx, c))) return;
  await lockStore(tx, c);
  const stop = await tx.courierStop.findUnique({
    where: { orderId: o.id },
    include: { shift: true },
  });
  if (
    !stop ||
    stop.shift.userId !== o.courierId ||
    stop.shift.closedAt ||
    stop.shift.storeId !== c.storeId
  )
    fail('Confira o turno do entregador.');
  if (stop.issue) fail('Resolva o problema da entrega antes de concluir.');
  if (stop.pendingId !== (c.pendingId ?? null)) fail('Aguarde a confirmação da entrega.');
  if (c.onlyCourierId && !c.pendingId) fail('Atualize a tela para registrar a entrega.');
  const method = c.pendingId ? stop.method : o.paymentStatus === 'PAID' ? null : o.paymentMethod;
  if (method === 'CASH' && !c.pendingId && !c.cashHolder)
    throw new BusinessRuleError('Informe com quem ficou o dinheiro.', [{ field: 'cashHolder' }]);
  const cash = method === 'CASH' && (c.pendingId || c.cashHolder === 'courier') ? o.total : 0;
  const fee = c.pendingId ? stop.fee : (await program(tx, c))?.fee;
  await tx.courierReceipt.create({
    data: {
      orderId: o.id,
      actor: c.userId,
      shiftId: stop.shiftId,
      original: c.originalMethod ?? o.paymentMethod,
      method,
      total: o.total,
      cash,
      fee,
      tendered: stop.tendered,
      returned: stop.tendered === null ? null : change(o.total, stop.tendered),
    },
  });
  await tx.courierStop.delete({ where: { orderId: o.id } });
  await event(tx, c, 'DELIVERED', { method, cash, shiftId: stop.shiftId }, o.id);
}
export async function releaseCourier(tx: Tx, tenantId: string, userId: string, actor: string) {
  // A mesma trava da abertura evita que um turno apareça no meio da revogação.
  const links = await tx.courierLink.findMany({
    where: { userId, program: { tenantId } },
    orderBy: { storeId: 'asc' },
  });
  for (const link of links) await lockStore(tx, { tenantId, storeId: link.storeId });
  const shifts = await tx.courierShift.findMany({
    where: { tenantId, userId, closedAt: null },
    include: { stops: true },
  });
  for (const shift of shifts) {
    const c = { tenantId, storeId: shift.storeId, userId: actor };
    await lockStore(tx, c);
    const stops = await tx.courierStop.findMany({ where: { shiftId: shift.id } });
    for (const stop of stops) {
      await tx.order.updateMany({
        where: { id: stop.orderId, tenantId, courierId: userId, status: 'OUT_FOR_DELIVERY' },
        data: { courierId: null, version: { increment: 1 } },
      });
      await event(
        tx,
        c,
        'RELEASE',
        { userId, shiftId: shift.id, pending: stop.pendingId },
        stop.orderId,
      );
    }
    await tx.courierStop.deleteMany({ where: { shiftId: shift.id } });
    await tx.courierShift.update({ where: { id: shift.id }, data: { requestedAt: new Date() } });
  }
  await tx.courierLink.deleteMany({ where: { userId, program: { tenantId } } });
}
