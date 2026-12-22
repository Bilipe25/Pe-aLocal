import 'server-only';

import { getOrderCapabilities } from '@/features/orders/capabilities';
import { getDb } from '@/server/database/client';
import { NotFoundError } from '@/server/errors';
import type { TenantRole } from '@/server/permissions';
import type { OrderTicketDTO } from '@/types/order-ticket';

export interface OrderTicketContext {
  tenantId: string;
  storeId: string;
  storeName: string;
  timeZone: string;
  tenantRole: TenantRole;
}

/** Dados da comanda. A loja vem da sessão: pedido de outra loja não é encontrado. */
export async function getOrderTicket(
  context: OrderTicketContext,
  orderId: string,
): Promise<OrderTicketDTO> {
  const order = await getDb().order.findFirst({
    where: { id: orderId, tenantId: context.tenantId, storeId: context.storeId },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      modality: true,
      diningTableLabelSnapshot: true,
      diningTableSession: {
        select: { status: true, diningTable: { select: { label: true } } },
      },
      createdAt: true,
      scheduledFor: true,
      notes: true,
      customerName: true,
      customerPhone: true,
      deliveryAddress: true,
      deliveryStreet: true,
      deliveryNumber: true,
      deliveryComplement: true,
      deliveryNeighborhood: true,
      deliveryCity: true,
      deliveryState: true,
      deliveryPostalCode: true,
      deliveryReference: true,
      total: true,
      paymentMethod: true,
      paymentStatus: true,
      changeFor: true,
      items: {
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          productName: true,
          quantity: true,
          notes: true,
          offerGroup: { select: { id: true, nameSnapshot: true } },
          options: {
            orderBy: [{ groupPosition: 'asc' }, { position: 'asc' }, { id: 'asc' }],
            select: { id: true, optionName: true, groupName: true },
          },
        },
      },
    },
  });
  if (!order) throw new NotFoundError('Pedido');

  const contact = getOrderCapabilities(context.tenantRole).canViewCustomerContact;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    storeName: context.storeName,
    timeZone: context.timeZone,
    status: order.status,
    modality: order.modality,
    // Mesa trocada durante o atendimento: vale onde o cliente está agora.
    tableLabel:
      order.diningTableSession?.status === 'OPEN'
        ? order.diningTableSession.diningTable.label
        : order.diningTableLabelSnapshot,
    createdAt: order.createdAt.toISOString(),
    scheduledFor: order.scheduledFor?.toISOString() ?? null,
    notes: order.notes,
    items: order.items.map((item) => ({
      id: item.id,
      name: item.productName,
      quantity: item.quantity,
      notes: item.notes,
      combo: item.offerGroup
        ? { id: item.offerGroup.id, name: item.offerGroup.nameSnapshot }
        : null,
      options: item.options.map((option) => ({
        id: option.id,
        name: option.optionName,
        groupName: option.groupName,
      })),
    })),
    delivery:
      order.modality === 'DELIVERY'
        ? {
            customerName: order.customerName,
            customerPhone: contact ? order.customerPhone : null,
            fullAddress: contact ? order.deliveryAddress : null,
            street: contact ? order.deliveryStreet : null,
            number: contact ? order.deliveryNumber : null,
            complement: contact ? order.deliveryComplement : null,
            neighborhood: contact ? order.deliveryNeighborhood : null,
            city: contact ? order.deliveryCity : null,
            state: contact ? order.deliveryState : null,
            postalCode: contact ? order.deliveryPostalCode : null,
            reference: contact ? order.deliveryReference : null,
            total: order.total,
            paymentMethod: order.paymentMethod,
            paymentStatus: order.paymentStatus,
            changeFor: order.paymentMethod === 'CASH' ? order.changeFor : null,
          }
        : null,
  };
}
