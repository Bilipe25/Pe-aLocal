import type { OrderStatus } from '@prisma/client';

export const ORDER_BOARD_LANE_PAGE_SIZE = 10;
/** O Histórico é uma tabela: cabem mais pedidos por vez. */
export const ORDER_HISTORY_PAGE_SIZE = 30;
export const STALE_ORDERS_PAGE_SIZE = 100;
export const STALE_ORDERS_MAX = 1_000;
export const ORDER_NOTIFICATION_SEEN_EVENT_LIMIT = 250;

export const ORDER_ACTIVE_STATUSES: OrderStatus[] = [
  'PENDING',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
];

export const ORDER_FINISHED_STATUSES: OrderStatus[] = ['DELIVERED', 'CANCELLED'];
