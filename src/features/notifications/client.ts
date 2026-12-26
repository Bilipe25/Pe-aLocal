import type {
  NotificationFilter,
  NotificationOpenResult,
  NotificationPage,
  NotificationSummary,
} from './types';

/** A Central de pedidos escuta: o detalhe é o id do pedido. */
export const OPEN_ORDER_EVENT = 'pedidolocal-open-order';

const ENDPOINT = '/dashboard/api/notifications';
const TIMEOUT_MS = 15_000;

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...init,
  });
  const result = (await response.json().catch(() => null)) as
    { success: true; data: T } | { success: false; error: { message: string } } | null;
  if (!result?.success) {
    throw new Error(result?.error.message ?? 'Não foi possível carregar as notificações.');
  }
  return result.data;
}

function send<T>(body: object) {
  return request<T>(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function fetchNotificationSummary(storeId: string) {
  return request<NotificationSummary>(
    `${ENDPOINT}?${new URLSearchParams({ view: 'summary', storeId })}`,
  );
}

export function fetchNotificationPage(
  storeId: string,
  filter: NotificationFilter,
  cursor: string | null,
) {
  const params = new URLSearchParams({ view: 'list', storeId, filter });
  if (cursor) params.set('cursor', cursor);
  return request<NotificationPage>(`${ENDPOINT}?${params}`);
}

export function openNotificationById(storeId: string, id: string) {
  return send<NotificationOpenResult>({ action: 'open', storeId, id });
}

export function markNotificationsRead(storeId: string, before: string) {
  return send<null>({ action: 'read-all', storeId, before });
}

export function markOrderOpened(storeId: string, orderId: string) {
  return send<null>({ action: 'order-opened', storeId, orderId });
}

export function closeAnnouncementBanner(storeId: string, id: string) {
  return send<null>({ action: 'close-banner', storeId, id });
}
