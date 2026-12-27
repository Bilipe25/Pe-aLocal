/**
 * Regra única de atraso, igual no cartão, no quadro, na Visão geral e no sininho:
 * atrasado é só o pedido em aberto que passou do fim da previsão prometida ao
 * cliente. Pedido novo esperando aceite ganha destaque, mas não é atraso.
 * No banco, a mesma regra está em `lateOrdersCondition` (store-pendings.service).
 */
import type { OrderModality, OrderStatus } from '@/types';
import { ORDER_OPERATIONAL_SLA_CRITICAL_MINUTES } from './operational-sla';
import { formatOperationalDuration } from './order-time';

/** Pedido aberto há mais que isto sai das colunas e vai para os antigos. */
export const STALE_ACTIVE_ORDER_HOURS = 24;

type IsoDate = string | null | undefined;

const time = (value: IsoDate) => (value ? new Date(value).getTime() : Number.NaN);

function isFinished(status: OrderStatus) {
  return status === 'DELIVERED' || status === 'CANCELLED';
}

export function isOrderLate(
  order: { status: OrderStatus; promisedFulfillmentMaxAt?: IsoDate },
  now: number,
) {
  return !isFinished(order.status) && now > time(order.promisedFulfillmentMaxAt);
}

/** Conta desde a criação; no agendado, desde o horário marcado. */
export function isOrderStale(
  order: { status: OrderStatus; createdAt: string; scheduledFor?: IsoDate },
  now: number,
) {
  return (
    !isFinished(order.status) &&
    time(order.scheduledFor ?? order.createdAt) < now - STALE_ACTIVE_ORDER_HOURS * 60 * 60_000
  );
}

export interface OrderTimeLine {
  /** `waiting`: novo há tempo demais sem aceite. `courier`: na rua, com quem leva. */
  tone: 'late' | 'waiting' | 'courier' | 'neutral';
  text: string;
}

const DEADLINE: Record<OrderModality, string> = {
  DELIVERY: 'Entregar até',
  PICKUP: 'Retirar até',
  DINE_IN: 'Servir até',
};

/** Hora no fuso da loja; com a data quando não é hoje. */
function clock(at: number, now: number, timeZone?: string) {
  const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone });
  const hour = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone });
  const prefix = day.format(at) === day.format(now) ? '' : `${day.format(at)}, `;
  return prefix + hour.format(at);
}

/** A única linha de tempo do cartão, em minutos. */
export function getOrderTimeLine(
  order: {
    status: OrderStatus;
    modality: OrderModality;
    createdAt: string;
    statusChangedAt: string;
    stageStartedAt: string;
    scheduledFor?: IsoDate;
    promisedFulfillmentMaxAt?: IsoDate;
    courierName?: string | null;
  },
  now: number,
  timeZone?: string,
): OrderTimeLine {
  const minutesSince = (value: string) => Math.max(0, Math.floor((now - time(value)) / 60_000));
  const ago = (value: string) => `há ${formatOperationalDuration(minutesSince(value))}`;

  if (isFinished(order.status)) {
    const verb = order.status === 'CANCELLED' ? 'Cancelado às' : 'Concluído às';
    return {
      tone: 'neutral',
      text: `${verb} ${clock(time(order.statusChangedAt), now, timeZone)}`,
    };
  }
  if (isOrderStale(order, now)) {
    return { tone: 'neutral', text: `Aberto ${ago(order.scheduledFor ?? order.createdAt)}` };
  }

  const promisedAt = time(order.promisedFulfillmentMaxAt);
  if (isOrderLate(order, now)) {
    const late = formatOperationalDuration(Math.max(1, Math.floor((now - promisedAt) / 60_000)));
    return { tone: 'late', text: `Atrasado ${late} · era até ${clock(promisedAt, now, timeZone)}` };
  }
  // Agendado que ainda não entrou no quadro mostra o prazo, não a espera.
  if (order.status === 'PENDING' && now >= time(order.stageStartedAt)) {
    const tooLong = minutesSince(order.stageStartedAt) >= ORDER_OPERATIONAL_SLA_CRITICAL_MINUTES;
    return {
      tone: tooLong ? 'waiting' : 'neutral',
      text: `Esperando ${ago(order.stageStartedAt)}`,
    };
  }
  const courier = order.status === 'OUT_FOR_DELIVERY' ? order.courierName : null;
  if (Number.isNaN(promisedAt)) {
    // Pedido sem previsão gravada: só dá para dizer há quanto tempo existe.
    return courier
      ? { tone: 'courier', text: `Com ${courier} · ${ago(order.createdAt)}` }
      : { tone: 'neutral', text: ago(order.createdAt).replace(/^h/, 'H') };
  }
  const until = clock(promisedAt, now, timeZone);
  return courier
    ? { tone: 'courier', text: `Com ${courier} · até ${until}` }
    : { tone: 'neutral', text: `${DEADLINE[order.modality]} ${until}` };
}
