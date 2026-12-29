import 'server-only';

import { Prisma, type PrismaClient } from '@prisma/client';

import { announcementKey, type AnnouncementType } from '@/domain/notifications/announcements';
import {
  isNotificationKind,
  listedNotificationKinds,
  needsActionFrom,
  notificationHref,
  notificationKind,
  visibleNotificationKinds,
  type NotificationKind,
} from '@/domain/notifications/kinds';
import { nextPushAt, PUSH_RECENT_MS } from '@/domain/notifications/push';
import type {
  AnnouncementBanner,
  NewOrderHighlight,
  NotificationFilter,
  NotificationItem,
  NotificationOpenResult,
  NotificationPage,
  NotificationSummary,
} from '@/features/notifications/types';
import { getDb } from '@/server/database/client';
import { ValidationError } from '@/server/errors';
import type { TenantAccess } from '@/server/permissions';

type Db = PrismaClient | Prisma.TransactionClient;

export interface NotificationScope {
  tenantId: string;
  storeId: string;
}

export interface NotificationReader extends NotificationScope, TenantAccess {
  userId: string;
}

export interface NotificationInput {
  kind: NotificationKind;
  /** Um por assunto na loja: o mesmo evento repetido não cria outro aviso. */
  dedupeKey: string;
  title: string;
  body?: string | null;
  refId?: string | null;
  data?: Prisma.InputJsonObject;
  occurredAt?: Date;
  /** `false`: fica só no sininho. Os tipos que tocam estão em `domain/notifications/push.ts`. */
  push?: boolean;
  /** Mudou de fase (ex.: a fatura venceu): atualiza o aviso e volta a contar como não lido. */
  update?: boolean;
}

const PAGE_SIZE = 20;
const PENDING_PREVIEW = 20;
const HIGHLIGHT_LIMIT = 50;

export function areStoreNotificationsEnabled() {
  return String(process.env.STORE_NOTIFICATIONS_ENABLED) === 'true';
}

/**
 * Única porta de criação de avisos. Repetir a mesma chave não duplica. Aviso já
 * resolvido não volta. Devolve se algo mudou, para só então avisar as telas.
 */
export async function publishStoreNotification(
  scope: NotificationScope,
  input: NotificationInput,
  db: Db = getDb(),
): Promise<boolean> {
  const occurredAt = input.occurredAt ?? new Date();
  const pushes = input.push !== false && Date.now() - occurredAt.getTime() < PUSH_RECENT_MS;
  const content = {
    title: input.title.slice(0, 120),
    body: input.body?.slice(0, 300) ?? null,
    refId: input.refId ?? null,
    data: input.data,
    occurredAt,
    // Só marca a hora: quem envia é a tarefa de fundo, longe do pedido.
    pushDueAt: pushes ? nextPushAt(input.kind, occurredAt, 0) : null,
  };
  const created = await db.storeNotification.createMany({
    data: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      kind: input.kind,
      dedupeKey: input.dedupeKey,
      ...content,
    },
    skipDuplicates: true,
  });
  if (created.count > 0) return true;
  if (!input.update) return false;

  // Só mexe se o texto mudou: repetir a mesma fase não "deslê" o aviso de ninguém.
  const key = { storeId: scope.storeId, dedupeKey: input.dedupeKey };
  const changed = await db.storeNotification.updateMany({
    where: {
      ...key,
      tenantId: scope.tenantId,
      resolvedAt: null,
      OR: [
        { title: { not: content.title } },
        ...(content.body === null
          ? [{ body: { not: null } }]
          : [{ body: null }, { body: { not: content.body } }]),
      ],
    },
    data: content,
  });
  if (changed.count === 0) return false;
  await db.storeNotificationRead.deleteMany({ where: { notification: key } });
  return true;
}

/** Vale para a loja inteira. Quem já resolveu primeiro fica registrado. */
export async function resolveStoreNotifications(
  scope: NotificationScope,
  dedupeKeys: string[],
  reason: string,
  db: Db = getDb(),
): Promise<boolean> {
  if (dedupeKeys.length === 0) return false;
  const resolved = await db.storeNotification.updateMany({
    where: { ...scope, dedupeKey: { in: dedupeKeys }, resolvedAt: null },
    data: { resolvedAt: new Date(), resolvedReason: reason.slice(0, 40) },
  });
  return resolved.count > 0;
}

/** Guarda a primeira abertura. Devolve `true` só para quem abriu primeiro. */
export async function recordOrderOpening(
  scope: NotificationScope & { userId: string },
  orderId: string,
): Promise<boolean> {
  const db = getDb();
  const order = await db.order.findFirst({
    where: { id: orderId, tenantId: scope.tenantId, storeId: scope.storeId },
    select: { id: true },
  });
  if (!order) return false;
  const opening = await db.orderOpening.createMany({
    data: {
      orderId,
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      openedById: scope.userId,
    },
    skipDuplicates: true,
  });
  return opening.count > 0;
}

function kindsFor(reader: NotificationReader) {
  const visible = visibleNotificationKinds(reader);
  const listed = listedNotificationKinds(reader);
  const pending = listed.filter((kind) => needsActionFrom(kind, reader));
  return { visible, pending, informative: listed.filter((kind) => !pending.includes(kind)) };
}

/** Tudo parte daqui: loja da sessão e só os tipos que a pessoa pode ver. */
function visibleWhere(reader: NotificationReader, kinds: NotificationKind[]) {
  return {
    tenantId: reader.tenantId,
    storeId: reader.storeId,
    kind: { in: kinds },
  } satisfies Prisma.StoreNotificationWhereInput;
}

function numberOrNull(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function highlightFrom(row: {
  id: string;
  refId: string | null;
  data: Prisma.JsonValue;
}): NewOrderHighlight | null {
  const data =
    row.data && typeof row.data === 'object' && !Array.isArray(row.data) ? row.data : null;
  const orderNumber = numberOrNull(data?.orderNumber);
  if (!row.refId || orderNumber === null) return null;
  const modality = data?.modality;
  return {
    notificationId: row.id,
    orderId: row.refId,
    orderNumber,
    firstName: typeof data?.firstName === 'string' ? data.firstName : null,
    totalCents: numberOrNull(data?.totalCents),
    modality:
      modality === 'DELIVERY' || modality === 'PICKUP' || modality === 'DINE_IN' ? modality : null,
  };
}

async function unopenedNewOrders(reader: NotificationReader, kinds: NotificationKind[]) {
  if (!kinds.includes('NEW_ORDER')) return [];
  const db = getDb();
  const rows = await db.storeNotification.findMany({
    where: { ...visibleWhere(reader, ['NEW_ORDER']), resolvedAt: null },
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    take: HIGHLIGHT_LIMIT,
    select: { id: true, refId: true, data: true },
  });
  const orderIds = rows.flatMap((row) => (row.refId ? [row.refId] : []));
  if (orderIds.length === 0) return [];
  const opened = new Set(
    (
      await db.orderOpening.findMany({
        where: { orderId: { in: orderIds }, storeId: reader.storeId },
        select: { orderId: true },
      })
    ).map((row) => row.orderId),
  );
  return rows
    .reverse()
    .map(highlightFrom)
    .filter((row): row is NewOrderHighlight => row !== null && !opened.has(row.orderId));
}

/** A faixa mais recente que esta pessoa ainda não fechou. */
async function currentBanner(reader: NotificationReader): Promise<AnnouncementBanner | null> {
  const row = await getDb().platformAnnouncement.findFirst({
    where: {
      bannerUntil: { gt: new Date() },
      status: { in: ['SENDING', 'SENT'] },
      stores: { some: { storeId: reader.storeId, deliveredAt: { not: null } } },
      dismissals: { none: { userId: reader.userId } },
    },
    orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    select: { id: true, type: true, title: true, message: true, target: true },
  });
  if (!row) return null;
  const { target, type, ...banner } = row;
  return {
    ...banner,
    type: type as AnnouncementType,
    href: notificationHref('ANNOUNCEMENT', target, reader),
  };
}

/** Fechar vale para a pessoa, em todos os aparelhos, e conta como lido. */
export async function dismissBanner(reader: NotificationReader, announcementId: string) {
  if (!kindsFor(reader).visible.includes('ANNOUNCEMENT')) return;
  const db = getDb();
  const notice = await db.storeNotification.findFirst({
    where: {
      ...visibleWhere(reader, ['ANNOUNCEMENT']),
      dedupeKey: announcementKey(announcementId),
    },
    select: { id: true },
  });
  // Retirado ou de outra loja: não há o que fechar.
  if (!notice) return;
  await db.platformAnnouncementDismissal.createMany({
    data: { announcementId, userId: reader.userId },
    skipDuplicates: true,
  });
  await db.storeNotificationRead.createMany({
    data: { notificationId: notice.id, userId: reader.userId },
    skipDuplicates: true,
  });
  await recordAnnouncementReads(reader);
}

/** A loja conta como lida na primeira pessoa autorizada. Repetir não muda a hora. */
async function recordAnnouncementReads(scope: NotificationScope) {
  await getDb().$executeRaw`
    UPDATE "platform_announcement_stores" s
    SET "firstReadAt" = ${new Date().toISOString().slice(0, -1)}::timestamp
    WHERE s."storeId" = ${scope.storeId}
      AND s."firstReadAt" IS NULL
      AND EXISTS (
        SELECT 1
        FROM "store_notifications" n
        JOIN "store_notification_reads" r ON r."notificationId" = n.id
        WHERE n."storeId" = s."storeId"
          AND n."dedupeKey" = 'announcement:' || s."announcementId"
      )`;
}

export async function getNotificationSummary(
  reader: NotificationReader,
): Promise<NotificationSummary> {
  const db = getDb();
  const { visible, pending, informative } = kindsFor(reader);
  const unread = { reads: { none: { userId: reader.userId } } };
  const [unreadPending, unreadInformative, pendingCount, news, newOrders, banner] =
    await Promise.all([
      // Pendência já resolvida por outra pessoa não chama mais ninguém.
      db.storeNotification.count({
        where: { ...visibleWhere(reader, pending), ...unread, resolvedAt: null },
      }),
      db.storeNotification.count({ where: { ...visibleWhere(reader, informative), ...unread } }),
      db.storeNotification.count({ where: { ...visibleWhere(reader, pending), resolvedAt: null } }),
      visible.includes('ANNOUNCEMENT')
        ? db.storeNotification.count({
            where: { ...visibleWhere(reader, ['ANNOUNCEMENT']), ...unread },
          })
        : 0,
      unopenedNewOrders(reader, visible),
      visible.includes('ANNOUNCEMENT') ? currentBanner(reader) : null,
    ]);
  return {
    unread: unreadPending + unreadInformative,
    pending: pendingCount,
    news,
    newOrders,
    banner,
  };
}

function parseCursor(cursor: string) {
  const separator = cursor.indexOf('_');
  const occurredAt = new Date(cursor.slice(0, separator));
  const id = cursor.slice(separator + 1);
  if (separator < 1 || !id || Number.isNaN(occurredAt.getTime())) {
    throw new ValidationError('Não foi possível continuar a lista. Atualize a tela.');
  }
  return { occurredAt, id };
}

const itemSelect = (userId: string) =>
  ({
    id: true,
    kind: true,
    title: true,
    body: true,
    refId: true,
    occurredAt: true,
    resolvedAt: true,
    reads: { where: { userId }, select: { userId: true } },
  }) satisfies Prisma.StoreNotificationSelect;

type ItemRow = Prisma.StoreNotificationGetPayload<{ select: ReturnType<typeof itemSelect> }>;

function toItem(row: ItemRow, reader: NotificationReader): NotificationItem[] {
  if (!isNotificationKind(row.kind)) return [];
  const definition = notificationKind(row.kind);
  const needsAction = needsActionFrom(row.kind, reader);
  return [
    {
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      occurredAt: row.occurredAt.toISOString(),
      read: row.reads.length > 0,
      resolved: needsAction && row.resolvedAt !== null,
      needsAction: needsAction && row.resolvedAt === null,
      action: needsAction && row.resolvedAt === null ? definition.action : null,
      href: notificationHref(row.kind, row.refId, reader),
    },
  ];
}

export async function listNotifications(
  reader: NotificationReader,
  { filter, cursor }: { filter: NotificationFilter; cursor?: string },
): Promise<NotificationPage> {
  const db = getDb();
  const readAt = new Date().toISOString();
  const { visible, pending, informative } = kindsFor(reader);
  const orderBy: Prisma.StoreNotificationOrderByWithRelationInput[] = [
    { occurredAt: 'desc' },
    { id: 'desc' },
  ];
  const select = itemSelect(reader.userId);
  const open = { ...visibleWhere(reader, pending), resolvedAt: null };

  const where: Prisma.StoreNotificationWhereInput =
    filter === 'pending'
      ? open
      : filter === 'news'
        ? visibleWhere(
            reader,
            visible.filter((kind) => kind === 'ANNOUNCEMENT'),
          )
        : {
            tenantId: reader.tenantId,
            storeId: reader.storeId,
            // O que ainda está pendente já aparece em cima.
            AND: {
              OR: [
                { kind: { in: informative } },
                { kind: { in: pending }, resolvedAt: { not: null } },
              ],
            },
          };
  const after = cursor ? parseCursor(cursor) : null;

  const [pendingRows, rows] = await Promise.all([
    filter === 'all' && !after
      ? db.storeNotification.findMany({ where: open, orderBy, take: PENDING_PREVIEW, select })
      : [],
    db.storeNotification.findMany({
      where: after
        ? {
            ...where,
            OR: [
              { occurredAt: { lt: after.occurredAt } },
              { occurredAt: after.occurredAt, id: { lt: after.id } },
            ],
          }
        : where,
      orderBy,
      take: PAGE_SIZE + 1,
      select,
    }),
  ]);
  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    pending: pendingRows.flatMap((row) => toItem(row, reader)),
    items: page.flatMap((row) => toItem(row, reader)),
    nextCursor:
      rows.length > PAGE_SIZE && last ? `${last.occurredAt.toISOString()}_${last.id}` : null,
    readAt,
  };
}

/** Marca como lido para esta pessoa e diz para onde ir, conferindo o estado de agora. */
export async function openNotification(
  reader: NotificationReader,
  id: string,
): Promise<NotificationOpenResult & { orderOpened?: boolean }> {
  const db = getDb();
  const { visible } = kindsFor(reader);
  const row = await db.storeNotification.findFirst({
    where: { ...visibleWhere(reader, visible), id },
    select: { id: true, kind: true, refId: true, resolvedAt: true },
  });
  if (!row || !isNotificationKind(row.kind)) {
    return { state: 'missing', message: 'Este aviso não está mais disponível.' };
  }
  await db.storeNotificationRead.createMany({
    data: { notificationId: row.id, userId: reader.userId },
    skipDuplicates: true,
  });
  if (row.kind === 'ANNOUNCEMENT') await recordAnnouncementReads(reader);
  const href = notificationHref(row.kind, row.refId, reader);
  if (needsActionFrom(row.kind, reader) && row.resolvedAt) {
    return { state: 'resolved', href, message: 'Alguém da loja já resolveu este aviso.' };
  }
  const orderOpened =
    row.kind === 'NEW_ORDER' && row.refId ? await recordOrderOpening(reader, row.refId) : false;
  return { state: 'open', href, orderOpened };
}

/** Pedido aberto pela Central, sem passar pelo sininho. Vale o mesmo que tocar no aviso. */
export async function openOrder(reader: NotificationReader, orderId: string): Promise<boolean> {
  if (!kindsFor(reader).visible.includes('NEW_ORDER')) return false;
  const db = getDb();
  const notice = await db.storeNotification.findFirst({
    where: { ...visibleWhere(reader, ['NEW_ORDER']), refId: orderId },
    select: { id: true },
  });
  if (notice) {
    await db.storeNotificationRead.createMany({
      data: { notificationId: notice.id, userId: reader.userId },
      skipDuplicates: true,
    });
  }
  return recordOrderOpening(reader, orderId);
}

/** Só para esta pessoa. As pendências continuam pendentes. */
export async function markAllNotificationsRead(reader: NotificationReader, before: Date) {
  const { visible } = kindsFor(reader);
  if (visible.length === 0) return;
  await getDb().$executeRaw`
    INSERT INTO "store_notification_reads" ("notificationId", "userId")
    SELECT n.id, ${reader.userId}
    FROM "store_notifications" n
    WHERE n."storeId" = ${reader.storeId}
      AND n."tenantId" = ${reader.tenantId}
      AND n.kind IN (${Prisma.join(visible)})
      AND n."updatedAt" <= ${before.toISOString().slice(0, -1)}::timestamp
    ON CONFLICT DO NOTHING`;
  if (visible.includes('ANNOUNCEMENT')) await recordAnnouncementReads(reader);
}
