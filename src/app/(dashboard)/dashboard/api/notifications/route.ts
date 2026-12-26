import type { NextRequest } from 'next/server';

import {
  notificationCommandSchema,
  notificationQuerySchema,
} from '@/features/notifications/schemas';
import { triggerNotificationsChanged } from '@/lib/pusher/server';
import { requireTenantStoreAccess } from '@/server/auth';
import { actionError, actionSuccess, NotFoundError, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { isDeployedRuntime } from '@/server/runtime-environment';
import {
  areStoreNotificationsEnabled,
  dismissBanner,
  getNotificationSummary,
  listNotifications,
  markAllNotificationsRead,
  openNotification,
  openOrder,
  type NotificationReader,
} from '@/server/services/store-notification.service';

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0' };
const STATUS: Record<string, number> = {
  AUTHENTICATION_ERROR: 401,
  AUTHORIZATION_ERROR: 403,
  TENANT_ACCESS_ERROR: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
};

async function respond(run: () => Promise<unknown>) {
  try {
    if (!areStoreNotificationsEnabled()) throw new NotFoundError('Central de notificações');
    return Response.json(actionSuccess(await run()), { headers: PRIVATE_HEADERS });
  } catch (error) {
    const result = actionError(error);
    return Response.json(result, {
      status: result.success ? 200 : (STATUS[result.error.code] ?? 500),
      headers: PRIVATE_HEADERS,
    });
  }
}

/** A loja vem da tela, mas só vale se for do estabelecimento de quem está logado. */
async function readerFor(storeId: string): Promise<NotificationReader> {
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.VIEW_STORE_OVERVIEW,
  );
  return {
    tenantId: session.tenantId,
    storeId: store.id,
    userId: session.userId,
    tenantRole: session.tenantRole,
    permissionOverrides: session.permissionOverrides,
  };
}

export function GET(request: NextRequest) {
  return respond(async () => {
    const parsed = notificationQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    if (!parsed.success) throw new ValidationError();
    const reader = await readerFor(parsed.data.storeId);
    return parsed.data.view === 'summary'
      ? getNotificationSummary(reader)
      : listNotifications(reader, parsed.data);
  });
}

export function POST(request: Request) {
  return respond(async () => {
    const origin = request.headers.get('origin');
    if (
      request.headers.get('sec-fetch-site') === 'cross-site' ||
      (isDeployedRuntime() && !origin) ||
      (origin && new URL(origin).origin !== new URL(request.url).origin)
    ) {
      throw new ValidationError('Origem inválida.');
    }
    const parsed = notificationCommandSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ValidationError();
    const command = parsed.data;
    const reader = await readerFor(command.storeId);
    if (command.action === 'read-all') {
      await markAllNotificationsRead(reader, new Date(command.before));
      return null;
    }
    if (command.action === 'close-banner') {
      await dismissBanner(reader, command.id);
      return null;
    }
    if (command.action === 'order-opened') {
      if (await openOrder(reader, command.orderId)) {
        await triggerNotificationsChanged(reader.storeId);
      }
      return null;
    }
    const { orderOpened, ...result } = await openNotification(reader, command.id);
    // Alguém abriu o pedido: o destaque para nos outros aparelhos na hora.
    if (orderOpened) await triggerNotificationsChanged(reader.storeId);
    return result;
  });
}
