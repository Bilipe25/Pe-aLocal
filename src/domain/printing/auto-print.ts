import type { OrderModality, OrderPrintCopy, OrderStatus } from '@prisma/client';

import { SCHEDULED_ORDER_RELEASE_LEAD_MINUTES } from '@/features/stores/scheduling';

// =============================================================================
// Impressão automática de comandas
// =============================================================================

/** Computador desligado: ao voltar, só sai sozinho o que é recente. O resto vira aviso. */
export const AUTO_PRINT_BACKLOG_MINUTES = 30;
/** Via reservada e sem confirmação depois disso vira "conferir impressão". */
export const PRINT_CONFIRMATION_MINUTES = 2;
/** Sem sinal do computador que imprime por esse tempo, ele é dado como parado. */
export const PRINT_STATION_OFFLINE_MINUTES = 3;

/** Depois disso, avisar a cozinha de um cancelamento já não muda nada. */
export const CANCELLATION_ALERT_MINUTES = 180;

/** Etapas em que a comanda ainda serve para alguém. */
export const AUTO_PRINT_STATUSES = [
  'CONFIRMED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
] as const satisfies readonly OrderStatus[];

export interface AutoPrintOrder {
  status: OrderStatus;
  acceptedAt: Date | null;
  preparingAt: Date | null;
  scheduledFor: Date | null;
}

export function minutesBefore(date: Date, minutes: number) {
  return new Date(date.getTime() - minutes * 60_000);
}

/**
 * Momento em que a comanda deve sair: no aceite. O pedido agendado espera até
 * entrar na janela de preparo, a não ser que alguém comece antes.
 */
export function autoPrintDueAt(order: AutoPrintOrder): Date | null {
  if (!order.acceptedAt) return null;
  if (!order.scheduledFor) return order.acceptedAt;
  const release = minutesBefore(order.scheduledFor, SCHEDULED_ORDER_RELEASE_LEAD_MINUTES);
  const due = release > order.acceptedAt ? release : order.acceptedAt;
  return order.preparingAt && order.preparingAt < due ? order.preparingAt : due;
}

/** NOW = imprime sozinho; LATE = passou do prazo, só avisa; null = não é da impressão automática. */
export function autoPrintTiming(
  order: AutoPrintOrder,
  autoPrintSince: Date,
  now: Date,
): 'NOW' | 'LATE' | null {
  const due = autoPrintDueAt(order);
  if (!due || due > now || due < autoPrintSince) return null;
  return due >= minutesBefore(now, AUTO_PRINT_BACKLOG_MINUTES) ? 'NOW' : 'LATE';
}

export function missingPrintCopies(
  settings: { kitchenCopy: boolean; courierCopy: boolean },
  modality: OrderModality,
  existing: readonly OrderPrintCopy[],
): OrderPrintCopy[] {
  const wanted: OrderPrintCopy[] = [];
  if (settings.kitchenCopy) wanted.push('KITCHEN');
  if (settings.courierCopy && modality === 'DELIVERY') wanted.push('COURIER');
  return wanted.filter((copy) => !existing.includes(copy));
}
