import 'server-only';
import { assignStop, program, lockStore } from './courier-ledger';

import type { Prisma } from '@prisma/client';

import { getPaymentCollection } from '@/domain/orders/payment-collection';
import { requirePermission } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, NotFoundError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import type { CourierDeliveriesDTO, CourierOptionDTO } from '@/types/courier';

// =============================================================================
// Entregadores
// =============================================================================
//
// O atendente escolhe quem leva o pedido; o entregador só enxerga e conclui os
// pedidos que estão no nome dele, em qualquer loja do mesmo dono.

/** Um turno, mesmo que atravesse a meia-noite. */
const RECENT_DELIVERIES_MS = 12 * 60 * 60_000;
const DELIVERIES_LIMIT = 50;

const activeCourier = {
  role: 'COURIER',
  isActive: true,
  removedAt: null,
  user: { isActive: true },
} satisfies Prisma.TenantMemberWhereInput;

/** Quem pode levar um pedido agora, com quantas entregas já está na rua. */
export async function listCouriers(
  tenantId: string,
  storeId?: string,
): Promise<CourierOptionDTO[]> {
  const db = getDb();
  const enabled =
    storeId && (await db.courierProgram.findFirst({ where: { storeId, tenantId, enabled: true } }));
  const ids = enabled
    ? (
        await db.courierShift.findMany({
          where: { tenantId, storeId, closedAt: null, requestedAt: null },
        })
      ).map((s) => s.userId)
    : undefined;
  const linked = enabled
    ? []
    : await db.courierLink.findMany({
        where: { program: { tenantId, enabled: true } },
        select: { userId: true },
      });
  const members = await db.tenantMember.findMany({
    where: {
      tenantId,
      ...activeCourier,
      userId: ids ? { in: ids } : { notIn: linked.map((l) => l.userId) },
    },
    orderBy: [{ user: { name: 'asc' } }, { id: 'asc' }],
    select: { userId: true, user: { select: { name: true } } },
  });
  if (members.length === 0) return [];
  const open = await db.order.groupBy({
    by: ['courierId'],
    where: {
      tenantId,
      status: 'OUT_FOR_DELIVERY',
      ...(enabled ? { storeId } : {}),
      courierId: { in: members.map((member) => member.userId) },
    },
    _count: { _all: true },
  });
  const openByCourier = new Map(open.map((group) => [group.courierId, group._count._all]));
  return members.map((member) => ({
    id: member.userId,
    name: member.user.name,
    openDeliveries: openByCourier.get(member.userId) ?? 0,
  }));
}

/** Confere, dentro da mesma transação, que o entregador é desta equipe e está ativo. */
export async function requireActiveCourier(
  tx: Prisma.TransactionClient,
  tenantId: string,
  courierId: string,
): Promise<{ id: string; name: string }> {
  const member = await tx.tenantMember.findFirst({
    where: { tenantId, userId: courierId, ...activeCourier },
    select: { userId: true, user: { select: { name: true } } },
  });
  if (!member) {
    throw new BusinessRuleError('Este entregador não está mais disponível. Escolha outro.');
  }
  return { id: member.userId, name: member.user.name };
}

/** Troca, ou retira, o entregador de um pedido que já está na rua. */
export async function reassignCourier(
  context: { tenantId: string; storeId: string; userId: string },
  input: { orderId: string; courierId: string | null },
): Promise<{ previousCourierId: string | null; courier: { id: string; name: string } | null }> {
  return getDb().$transaction(async (tx) => {
    const pilot = await program(tx, context);
    await lockStore(tx, context);
    const order = await tx.order.findFirst({
      where: {
        id: input.orderId,
        tenantId: context.tenantId,
        storeId: context.storeId,
      },
      select: { id: true, status: true, modality: true, courierId: true },
    });
    if (!order) throw new NotFoundError('Pedido');
    if (order.modality !== 'DELIVERY' || order.status !== 'OUT_FOR_DELIVERY') {
      throw new BusinessRuleError('Só dá para trocar o entregador de um pedido que está na rua.');
    }
    const courier = input.courierId
      ? await requireActiveCourier(tx, context.tenantId, input.courierId)
      : null;
    if ((courier?.id ?? null) === order.courierId) return { previousCourierId: null, courier };

    await assignStop(tx, context, order.id, courier?.id ?? null);
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: 'OUT_FOR_DELIVERY', courierId: order.courierId },
      data: { courierId: courier?.id ?? null, ...(pilot ? { version: { increment: 1 } } : {}) },
    });
    if (updated.count !== 1) {
      throw new BusinessRuleError('O pedido mudou enquanto você escolhia. Abra de novo.');
    }
    await auditRepo.createAuditLog(
      {
        tenantId: context.tenantId,
        storeId: context.storeId,
        userId: context.userId,
        action: 'UPDATE',
        entity: 'Order',
        entityId: order.id,
        metadata: {
          source: 'DASHBOARD',
          summary: courier ? `Entregador: ${courier.name}` : 'Pedido ficou sem entregador',
          previousCourierId: order.courierId,
          nextCourierId: courier?.id ?? null,
        },
      },
      tx,
    );
    return { previousCourierId: order.courierId, courier };
  });
}

/** Loja do pedido, só se ele estiver no nome de quem pergunta. */
export async function findOwnDeliveryStoreId(
  courier: { tenantId: string; userId: string },
  orderId: string,
): Promise<string> {
  const order = await getDb().order.findFirst({
    where: {
      id: orderId,
      tenantId: courier.tenantId,
      courierId: courier.userId,
      modality: 'DELIVERY',
      status: 'OUT_FOR_DELIVERY',
    },
    select: { storeId: true },
  });
  if (!order) throw new NotFoundError('Pedido');
  return order.storeId;
}

/** Entregas de quem está logado: as que estão na rua e as que ele concluiu no turno. */
export async function getOwnDeliveries(): Promise<CourierDeliveriesDTO> {
  const session = await requirePermission(Permission.DELIVER_ORDERS);
  const db = getDb();
  const pilots = await db.courierProgram.findMany({
    where: { tenantId: session.tenantId, enabled: true },
  });
  const own = {
    storeId: { notIn: pilots.map((p) => p.storeId) },
    tenantId: session.tenantId,
    courierId: session.userId,
    modality: 'DELIVERY',
  } satisfies Prisma.OrderWhereInput;
  const [open, done] = await Promise.all([
    db.order.findMany({
      where: { ...own, status: 'OUT_FOR_DELIVERY' },
      orderBy: [{ dispatchedAt: 'asc' }, { id: 'asc' }],
      take: DELIVERIES_LIMIT,
      select: {
        id: true,
        orderNumber: true,
        version: true,
        customerName: true,
        customerPhone: true,
        deliveryAddress: true,
        deliveryStreet: true,
        deliveryNumber: true,
        deliveryNeighborhood: true,
        deliveryZoneName: true,
        deliveryCity: true,
        deliveryState: true,
        deliveryComplement: true,
        deliveryReference: true,
        notes: true,
        total: true,
        changeFor: true,
        paymentMethod: true,
        paymentStatus: true,
        promisedFulfillmentMaxAt: true,
        store: { select: { name: true, timeZone: true } },
        items: {
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
          select: { id: true, productName: true, quantity: true },
        },
      },
    }),
    // Depois de entregue, some o que é do cliente: ficam só número, bairro e valor.
    db.order.findMany({
      where: {
        ...own,
        status: 'DELIVERED',
        deliveredAt: { gte: new Date(Date.now() - RECENT_DELIVERIES_MS) },
      },
      orderBy: [{ deliveredAt: 'desc' }, { id: 'desc' }],
      take: DELIVERIES_LIMIT,
      select: {
        id: true,
        orderNumber: true,
        total: true,
        paymentMethod: true,
        deliveryNeighborhood: true,
        deliveryZoneName: true,
        deliveredAt: true,
        store: { select: { timeZone: true } },
        payment: { select: { status: true, confirmedBy: true } },
      },
    }),
  ]);

  return {
    open: open.map((order) => {
      const street = [order.deliveryStreet, order.deliveryNumber].filter(Boolean).join(', ');
      const region = order.deliveryNeighborhood ?? order.deliveryZoneName;
      const city = [order.deliveryCity, order.deliveryState].filter(Boolean).join(' - ');
      const address = street
        ? [street, region, city].filter(Boolean).join(' · ')
        : (order.deliveryAddress ?? region);
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        version: order.version,
        storeName: order.store.name,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        address,
        complement: street ? order.deliveryComplement : null,
        reference: street ? order.deliveryReference : null,
        notes: order.notes,
        items: order.items,
        promisedUntil: order.promisedFulfillmentMaxAt?.toISOString() ?? null,
        timeZone: order.store.timeZone,
        collection: getPaymentCollection(order),
        // Pix sem confirmação e pagamento com problema são resolvidos pela loja.
        awaitingStorePayment:
          order.paymentStatus !== 'PAID' &&
          (order.paymentMethod === 'PIX' || order.paymentStatus !== 'PENDING'),
      };
    }),
    done: done.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      region: order.deliveryNeighborhood ?? order.deliveryZoneName,
      deliveredAt: order.deliveredAt!.toISOString(),
      timeZone: order.store.timeZone,
      /** Só o que ele mesmo recebeu na porta, em dinheiro: é o que ele acerta com a loja. */
      cashReceived:
        order.paymentMethod === 'CASH' &&
        order.payment?.status === 'PAID' &&
        order.payment.confirmedBy === session.userId
          ? order.total
          : 0,
    })),
  };
}
