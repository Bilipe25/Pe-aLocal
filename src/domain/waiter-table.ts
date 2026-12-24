import type { DiningServiceRequestType } from '@/domain/dining-room';

export type WaiterTableState =
  'FREE' | 'READY' | 'CALLING' | 'NEW_ORDER' | 'BILL' | 'OCCUPIED' | 'MERGED';

export type ServingOrderStatus =
  | 'PENDING'
  | 'AWAITING_PAYMENT'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type ServingGroup = 'READY' | 'KITCHEN' | 'SERVED' | 'WAITING_ACCEPT';

/** Em que parte da comanda o item aparece; nulo = fora da comanda. */
export function servingGroup(
  orderStatus: ServingOrderStatus,
  servedAt: Date | null,
): ServingGroup | null {
  if (orderStatus === 'CANCELLED') return null;
  if (orderStatus === 'PENDING' || orderStatus === 'AWAITING_PAYMENT') return 'WAITING_ACCEPT';
  if (servedAt || orderStatus === 'DELIVERED') return 'SERVED';
  return orderStatus === 'READY' ? 'READY' : 'KITCHEN';
}

/** Uma situação por mesa, a mais urgente primeiro. */
export function waiterTableState(input: {
  open: boolean;
  merged: boolean;
  readyItems: number;
  newOrders: number;
  requests: readonly DiningServiceRequestType[];
}): WaiterTableState {
  if (!input.open) return 'FREE';
  if (input.merged) return 'MERGED';
  if (input.readyItems > 0) return 'READY';
  if (input.requests.includes('ASSISTANCE')) return 'CALLING';
  if (input.newOrders > 0) return 'NEW_ORDER';
  if (input.requests.includes('BILL')) return 'BILL';
  return 'OCCUPIED';
}

/** Mesmo pedido reenviado: compara o que foi pedido, sem depender da ordem. */
export function sameItemSet(
  left: readonly { productId: string; quantity: number }[],
  right: readonly { productId: string; quantity: number }[],
) {
  const key = (items: typeof left) => {
    const totals = new Map<string, number>();
    for (const item of items) {
      totals.set(item.productId, (totals.get(item.productId) ?? 0) + item.quantity);
    }
    return JSON.stringify([...totals].sort(([a], [b]) => a.localeCompare(b)));
  };
  return key(left) === key(right);
}

/** "Mesa 4" para "4" e "Mesa 4"; "Varanda" continua "Varanda". */
export function tableTitle(label: string) {
  return /^\d+$/.test(label.trim()) ? `Mesa ${label.trim()}` : label.trim();
}

export function tableShortLabel(label: string) {
  return label.trim().replace(/^mesa\s+(?=\S)/i, '');
}
