import { formatCurrency } from '@/lib/utils';

import type { NewOrderHighlight, NotificationItem } from './types';

export function badgeCount(count: number) {
  return count > 9 ? '9+' : String(count);
}

export function unreadLabel(count: number) {
  return count === 1 ? '1 não lida' : `${count} não lidas`;
}

export function bellLabel(unread: number, unopenedOrders: number) {
  return [
    'Notificações',
    unread > 0 ? unreadLabel(unread) : 'nenhuma não lida',
    ...(unopenedOrders > 0
      ? [
          unopenedOrders === 1
            ? '1 pedido novo sem abrir'
            : `${unopenedOrders} pedidos novos sem abrir`,
        ]
      : []),
  ].join(', ');
}

function dayKey(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(date);
}

export function dayTitle(value: string, timeZone: string, now: Date) {
  const date = new Date(value);
  const key = dayKey(date, timeZone);
  if (key === dayKey(now, timeZone)) return 'Hoje';
  if (key === dayKey(new Date(now.getTime() - 86_400_000), timeZone)) return 'Ontem';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: 'numeric',
    month: 'long',
    ...(key.slice(0, 4) === dayKey(now, timeZone).slice(0, 4) ? {} : { year: 'numeric' }),
  }).format(date);
}

export function groupByDay(items: NotificationItem[], timeZone: string, now: Date) {
  const groups: { title: string; items: NotificationItem[] }[] = [];
  for (const item of items) {
    const title = dayTitle(item.occurredAt, timeZone, now);
    const last = groups.at(-1);
    if (last?.title === title) last.items.push(item);
    else groups.push({ title, items: [item] });
  }
  return groups;
}

/** "agora", "há 5 min" ou a hora; de outro dia, também a data. */
export function whenLabel(value: string, timeZone: string, now: Date) {
  const date = new Date(value);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const time = new Intl.DateTimeFormat('pt-BR', { timeZone, timeStyle: 'short' }).format(date);
  if (dayKey(date, timeZone) === dayKey(now, timeZone)) return time;
  const day = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
  }).format(date);
  return `${day}, ${time}`;
}

const MODALITY = { DELIVERY: 'Entrega', PICKUP: 'Retirada', DINE_IN: 'Mesa' } as const;

export function newOrderText(orders: NewOrderHighlight[]) {
  const [order] = orders;
  if (!order) return null;
  if (orders.length > 1) {
    return {
      title: `${orders.length} pedidos novos`,
      detail: 'Toque em Ver para abrir a Central.',
    };
  }
  return {
    title: `Pedido novo #${order.orderNumber}`,
    detail: [
      order.firstName,
      order.totalCents === null ? null : formatCurrency(order.totalCents),
      order.modality ? MODALITY[order.modality] : null,
    ]
      .filter(Boolean)
      .join(' · '),
  };
}
