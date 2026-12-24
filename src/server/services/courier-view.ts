import type { PrismaClient } from '@prisma/client';
import { requireLink, type Scope } from './courier-ledger';

export async function courierStores(db: PrismaClient, tenantId: string, userId: string) {
  const links = await db.courierLink.findMany({
    where: { userId, program: { tenantId, enabled: true } },
  });
  const active = await db.courierShift.findFirst({ where: { tenantId, userId, closedAt: null } });
  return db.store.findMany({
    where: { tenantId, id: { in: links.map((l) => l.storeId), equals: active?.storeId } },
    select: { id: true, name: true, timeZone: true },
    orderBy: { name: 'asc' },
  });
}
export async function courierView(db: PrismaClient, c: Scope) {
  const { tenantId, storeId, userId } = c;
  return db.$transaction(
    async (tx) => {
      await requireLink(tx, c);
      const config = await tx.courierProgram.findUniqueOrThrow({ where: { storeId } });
      const store = await tx.store.findFirstOrThrow({
        where: { id: storeId, tenantId },
        select: { name: true, timeZone: true },
      });
      const shift = await tx.courierShift.findFirst({ where: { ...c, closedAt: null } });
      const running = shift && !shift.requestedAt;

      const base = { tenantId, storeId, modality: 'DELIVERY' as const };
      const stops = running
        ? await tx.courierStop.findMany({
            where: { shiftId: shift.id },
            orderBy: [{ position: 'asc' }, { assignedAt: 'asc' }],
          })
        : [];
      const list = running
        ? await tx.order.findMany({
            where: {
              ...base,
              OR: [
                { status: 'READY', courierId: null },
                {
                  status: 'OUT_FOR_DELIVERY',
                  courierId: userId,
                  id: { in: stops.map((s) => s.orderId) },
                },
              ],
            },
            orderBy: { readyAt: 'asc' },
            include: {
              payment: true,
              items: {
                select: { quantity: true, productName: true },
                orderBy: { position: 'asc' },
              },
            },
          })
        : [];
      const cards = list.map((o) => {
        const stop = stops.find((s) => s.orderId === o.id);
        const privateData = !!stop && !stop.pendingId && !stop.issue;
        const street =
          [o.deliveryStreet, o.deliveryNumber].filter(Boolean).join(', ') ||
          o.deliveryAddress ||
          'Endereço não informado';
        const region = o.deliveryNeighborhood || o.deliveryZoneName || '';
        const paid =
          o.paymentStatus === 'PAID' &&
          o.payment?.status === 'PAID' &&
          o.payment.amount === o.total &&
          o.payment.method === o.paymentMethod;
        const blocked =
          !paid &&
          (!o.payment ||
            !!o.payment.provider ||
            !['PENDING', 'CUSTOMER_REPORTED_PAID'].includes(o.paymentStatus) ||
            o.payment.status !== o.paymentStatus ||
            o.payment.amount !== o.total ||
            o.payment.method !== o.paymentMethod);
        return {
          id: o.id,
          number: o.orderNumber,
          version: o.version,
          region,
          street: stop && !privateData ? '' : street,
          customer: privateData ? o.customerName : stop ? '' : o.customerName?.split(' ')[0],
          phone: privateData ? o.customerPhone : null,
          reference: privateData ? o.deliveryReference : null,
          complement: privateData ? o.deliveryComplement : null,
          notes: privateData ? o.notes : null,
          map: privateData
            ? [
                street,
                o.deliveryComplement,
                region,
                o.deliveryCity,
                o.deliveryState,
                o.deliveryPostalCode,
              ]
                .filter(Boolean)
                .join(', ')
            : null,
          items: privateData ? o.items : [],
          total: o.total,
          method: o.paymentMethod,
          paid,
          reported: o.paymentStatus === 'CUSTOMER_REPORTED_PAID',
          blocked,
          changeFor: o.changeFor,
          ready: (o.readyAt ?? o.statusChangedAt).toISOString(),
          out: o.dispatchedAt?.toISOString(),
          assignedAt: stop?.assignedAt.toISOString() ?? '',
          issue: stop?.issue,
          pendingId: stop?.pendingId,
          due: stop?.dueAt?.getTime(),
          arrived: !!stop?.arrivedAt,
        };
      });
      const kitchen = running
        ? await tx.order.findMany({
            where: { ...base, status: { in: ['PREPARING', 'CONFIRMED'] }, courierId: null },
            select: {
              orderNumber: true,
              deliveryNeighborhood: true,
              deliveryZoneName: true,
              statusChangedAt: true,
            },
            orderBy: { statusChangedAt: 'asc' },
          })
        : [];
      const receipts = shift
        ? await tx.courierReceipt.findMany({
            where: { shiftId: shift.id },
            orderBy: { createdAt: 'desc' },
          })
        : [];
      const orders = receipts.length
        ? await tx.order.findMany({
            where: { ...base, id: { in: receipts.map((r) => r.orderId) } },
            select: {
              id: true,
              orderNumber: true,
              deliveryNeighborhood: true,
              deliveryZoneName: true,
            },
          })
        : [];
      return {
        storeId,
        ...store,
        serverNow: Date.now(),
        fee: config.fee,
        shift: shift
          ? { id: shift.id, initial: shift.initial, closing: !!shift.requestedAt }
          : null,
        ready: cards.filter((o) => !o.assignedAt),
        route: stops.flatMap((s) => cards.filter((o) => o.id === s.orderId)),
        kitchen: kitchen.map((o) => ({
          number: o.orderNumber,
          region: o.deliveryNeighborhood ?? o.deliveryZoneName,
          since: o.statusChangedAt.toISOString(),
        })),
        done: receipts.map((r) => {
          const o = orders.find((o) => o.id === r.orderId);
          return {
            id: r.orderId,
            number: o?.orderNumber,
            region: o?.deliveryNeighborhood ?? o?.deliveryZoneName,
            at: r.createdAt.toISOString(),
            cash: r.cash,
            total: r.total,
            method: r.method,
            fee: r.fee,
          };
        }),
      };
    },
    { isolationLevel: 'RepeatableRead' },
  );
}
export type CourierView = Awaited<ReturnType<typeof courierView>>;
export type StopCard = CourierView['route'][number];
