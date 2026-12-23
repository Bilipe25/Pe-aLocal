import { formatScheduledSlotLabel } from '@/features/stores/scheduling';
import type { CustomerOrderSummaryDTO } from '@/types/order-tracking';

type Order = CustomerOrderSummaryDTO;

const STEPS = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export function isOpenOrder(order: Pick<Order, 'status'>) {
  return order.status !== 'DELIVERED' && order.status !== 'CANCELLED';
}

export function orderModalityLabel(modality: string) {
  if (modality === 'DELIVERY') return 'Entrega';
  return modality === 'DINE_IN' ? 'Mesa' : 'Retirada';
}

export function orderStatusLabel(order: Order) {
  switch (order.status) {
    case 'AWAITING_PAYMENT':
      return 'Falta pagar';
    case 'PENDING':
      return 'Recebido';
    case 'CONFIRMED':
      return 'Confirmado';
    case 'PREPARING':
      return 'Em preparo';
    case 'READY':
      return order.modality === 'PICKUP' ? 'Pronto para retirar' : 'Pronto';
    case 'OUT_FOR_DELIVERY':
      return 'Saiu para entrega';
    case 'DELIVERED':
      return order.modality === 'PICKUP' ? 'Retirado' : 'Entregue';
    case 'CANCELLED':
      return order.cancellationReasonCode === 'PIX_EXPIRED'
        ? 'Cancelado: o Pix expirou'
        : 'Cancelado';
  }
}

/** Na retirada e na mesa não existe "saiu para entrega". */
export function orderProgress(order: Pick<Order, 'status' | 'modality'>) {
  const steps =
    order.modality === 'DELIVERY' ? STEPS : STEPS.filter((step) => step !== 'OUT_FOR_DELIVERY');
  return {
    done: Math.max(1, steps.indexOf(order.status) + 1),
    total: steps.length,
    lastLabel:
      order.modality === 'DELIVERY'
        ? 'Entregue'
        : order.modality === 'PICKUP'
          ? 'Retirado'
          : 'Servido',
  };
}

export function orderItemsLabel(order: Order) {
  if (!order.items?.length) return order.itemsSummary ?? 'Itens do pedido';
  return order.items
    .map((item) => (item.quantity > 1 ? `${item.quantity}× ` : '') + item.productName)
    .join(', ');
}

function time(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(
    new Date(value),
  );
}

export function orderForecastLabel(order: Order, timeZone: string) {
  const forecast = order.forecast;
  if (order.status === 'READY' && order.modality !== 'DELIVERY') {
    return order.modality === 'PICKUP' ? 'Já pode buscar na loja' : 'Já vai para a sua mesa';
  }
  if (!forecast) return null;
  if (forecast.scheduled) {
    return `Agendado: ${formatScheduledSlotLabel(forecast.minAt, forecast.maxAt, timeZone)}`;
  }
  const verb = order.modality === 'DELIVERY' ? 'Chega' : 'Pronto';
  const min = time(forecast.minAt, timeZone);
  const max = time(forecast.maxAt, timeZone);
  return min === max ? `${verb} por volta de ${min}` : `${verb} entre ${min} e ${max}`;
}

export function orderLateLabel(order: Order, timeZone: string) {
  if (!order.forecast) return '';
  const verb = order.modality === 'DELIVERY' ? 'chegar' : 'ficar pronto';
  return `Era para ${verb} até ${time(order.forecast.maxAt, timeZone)}.`;
}

/** "Hoje, 14:20", "Ontem" ou "16 de dez.", na hora da loja. */
export function orderDateLabel(value: string, timeZone: string, now = new Date()) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Data indisponível';
  const day = (moment: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(moment);
  if (day(date) === day(now)) return `Hoje, ${time(value, timeZone)}`;
  if (day(date) === day(new Date(now.getTime() - 86_400_000))) return 'Ontem';
  return new Intl.DateTimeFormat('pt-BR', { timeZone, day: '2-digit', month: 'short' }).format(
    date,
  );
}
