import type { AnnouncementType } from '@/domain/notifications/announcements';
import type { NotificationKind } from '@/domain/notifications/kinds';

export type NotificationFilter = 'all' | 'pending' | 'news';

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  occurredAt: string;
  read: boolean;
  resolved: boolean;
  needsAction: boolean;
  action: string | null;
  href: string | null;
}

export interface NewOrderHighlight {
  notificationId: string;
  orderId: string;
  orderNumber: number;
  firstName: string | null;
  totalCents: number | null;
  modality: 'DELIVERY' | 'PICKUP' | 'DINE_IN' | null;
}

/** Aviso do Super Admin que também aparece no topo do painel. */
export interface AnnouncementBanner {
  id: string;
  type: AnnouncementType;
  title: string;
  message: string;
  href: string | null;
}

export interface NotificationSummary {
  unread: number;
  pending: number;
  news: number;
  /** Pedidos novos que ninguém da loja abriu ainda, do mais antigo para o mais novo. */
  newOrders: NewOrderHighlight[];
  banner: AnnouncementBanner | null;
}

export interface NotificationPage {
  /** Só na primeira página de "Todas". */
  pending: NotificationItem[];
  items: NotificationItem[];
  nextCursor: string | null;
  /** Hora do servidor na leitura: "marcar lidas" não alcança o que chegar depois. */
  readAt: string;
}

export type NotificationOpenResult =
  | { state: 'open'; href: string | null }
  | { state: 'resolved'; href: string | null; message: string }
  | { state: 'missing'; message: string };
