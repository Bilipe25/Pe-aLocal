import 'server-only';

import { Prisma } from '@prisma/client';

import {
  announcementKey,
  storeCount,
  type AnnouncementAudience,
  type AnnouncementStatus,
  type AnnouncementTargetKey,
  type AnnouncementType,
} from '@/domain/notifications/announcements';
import { announcementSchema } from '@/schemas/announcement';
import { requireSuperAdmin } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationError } from '@/server/errors';
import { createAuditLog } from '@/server/repositories/audit-log.repository';
import {
  addAudience,
  audienceWhere,
  deliverAnnouncement,
} from '@/server/services/platform-announcement-delivery.service';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';
import { parseBillingInput } from '@/server/services/store-billing-transaction';

// Avisos do Super Admin às lojas. Cada função confere quem chama e registra quem fez.

export const ANNOUNCEMENTS_PAGE_SIZE = 20;
/** O resto segue pela varredura, sem prender a tela. */
const INLINE_DELIVERIES = 60;
const YEAR_MS = 366 * 24 * 60 * 60_000;

type Tx = Prisma.TransactionClient;

async function requireAnnouncements() {
  const session = await requireSuperAdmin();
  if (!areStoreNotificationsEnabled()) throw new NotFoundError('Avisos');
  return session;
}

function audit(tx: Tx, userId: string, id: string, metadata: Prisma.InputJsonObject) {
  return createAuditLog(
    {
      userId,
      action: metadata.operation === 'created' ? 'CREATE' : 'UPDATE',
      entity: 'PlatformAnnouncement',
      entityId: id,
      metadata,
    },
    tx,
  );
}

const fieldError = (field: string, message: string) =>
  new ValidationError('Revise os campos destacados.', [{ field, message }]);

/** Lojas ativas, com o que a tela precisa para contar cada público. */
export async function getAnnouncementAudience(now = new Date()) {
  await requireAnnouncements();
  const db = getDb();
  const ids = async (audience: 'TRIAL' | 'OVERDUE') =>
    (await db.store.findMany({ where: audienceWhere(audience, now), select: { id: true } })).map(
      (store) => store.id,
    );
  const [stores, trial, overdue] = await Promise.all([
    db.store.findMany({
      where: audienceWhere('ALL', now),
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
    ids('TRIAL'),
    ids('OVERDUE'),
  ]);
  return { stores, trial: trial.length, overdue: overdue.length };
}
export type AnnouncementAudienceData = Awaited<ReturnType<typeof getAnnouncementAudience>>;

async function chosenStores(tx: Tx, ids: string[], now: Date) {
  const stores = await tx.store.findMany({
    where: { ...audienceWhere('ALL', now), id: { in: [...new Set(ids)] } },
    select: { id: true, tenantId: true },
  });
  if (stores.length !== new Set(ids).size) {
    throw fieldError('storeIds', 'Uma das lojas não está mais ativa. Escolha de novo.');
  }
  return stores;
}

/** Cria, agenda ou altera um agendado. Devolve as lojas que receberam na hora. */
export async function saveAnnouncement(raw: unknown, now = new Date()) {
  const session = await requireAnnouncements();
  const input = parseBillingInput(announcementSchema, raw);
  if (input.scheduledFor) {
    if (input.scheduledFor <= now) throw fieldError('scheduledFor', 'Escolha um horário futuro.');
    if (input.scheduledFor.getTime() > now.getTime() + YEAR_MS) {
      throw fieldError('scheduledFor', 'Escolha uma data em até um ano.');
    }
  }
  if (input.bannerUntil && input.bannerUntil <= (input.scheduledFor ?? now)) {
    throw fieldError('bannerUntil', 'A faixa precisa acabar depois do envio.');
  }
  const content = {
    type: input.type,
    title: input.title,
    message: input.message,
    audience: input.audience,
    target: input.target,
    bannerUntil: input.bannerUntil,
    pushEnabled: input.pushEnabled,
    scheduledFor: input.scheduledFor,
    status: input.scheduledFor ? 'SCHEDULED' : 'SENDING',
    sentAt: input.scheduledFor ? null : now,
  };
  const db = getDb();

  const save = () =>
    db.$transaction(async (tx) => {
      let id = input.id;
      if (id) {
        const updated = await tx.platformAnnouncement.updateMany({
          where: { id, status: 'SCHEDULED' },
          data: content,
        });
        if (updated.count === 0) {
          throw new ConflictError('Este aviso já foi enviado ou cancelado. Atualize a tela.');
        }
        await tx.platformAnnouncementStore.deleteMany({ where: { announcementId: id } });
      } else {
        id = (
          await tx.platformAnnouncement.create({
            data: { ...content, requestKey: input.requestKey, createdById: session.userId },
            select: { id: true },
          })
        ).id;
      }

      let stores: number;
      if (input.audience === 'CHOSEN') {
        const chosen = await chosenStores(tx, input.storeIds, now);
        await tx.platformAnnouncementStore.createMany({
          data: chosen.map((store) => ({
            announcementId: id,
            storeId: store.id,
            tenantId: store.tenantId,
          })),
        });
        stores = chosen.length;
      } else if (input.scheduledFor) {
        stores = await tx.store.count({ where: audienceWhere(input.audience, now) });
      } else {
        stores = await addAudience(tx, id, input.audience, now);
        if (stores === 0) throw new BusinessRuleError('Nenhuma loja está nesta situação agora.');
      }
      // Quem confirmou viu um número: se mudou nesse meio-tempo, precisa ver de novo.
      if (!input.scheduledFor && stores !== input.expectedStores) {
        throw new ConflictError(
          `Agora este aviso vai para ${storeCount(stores)}. Confira e envie de novo.`,
        );
      }
      await audit(tx, session.userId, id, {
        operation: input.id ? 'edited' : 'created',
        type: input.type,
        title: input.title,
        audience: input.audience,
        stores,
        pushEnabled: input.pushEnabled,
        scheduledFor: input.scheduledFor?.toISOString() ?? null,
      });
      return id;
    });

  let id: string;
  try {
    id = await save();
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
      throw error;
    }
    // Toque duplo ou nova tentativa depois de a internet cair: o primeiro já valeu.
    const existing = await db.platformAnnouncement.findUnique({
      where: { requestKey: input.requestKey },
      select: { id: true, title: true, message: true },
    });
    if (!existing) throw error;
    if (existing.title !== input.title || existing.message !== input.message) {
      throw new ConflictError(
        'O aviso anterior já foi enviado. Confira a lista antes de mandar outro.',
      );
    }
    return { id: existing.id, deliveredTo: new Set<string>() };
  }
  if (input.scheduledFor) return { id, deliveredTo: new Set<string>() };
  // Já está gravado: se a entrega parar aqui, a varredura termina.
  const deliveredTo = await deliverAnnouncement(db, id, now, INLINE_DELIVERIES).catch((error) => {
    console.error('[ANNOUNCEMENT_INLINE_DELIVERY_FAILED]', {
      announcementId: id,
      error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
    });
    return new Set<string>();
  });
  return { id, deliveredTo };
}

export async function cancelAnnouncement(id: string, now = new Date()) {
  const session = await requireAnnouncements();
  await getDb().$transaction(async (tx) => {
    const cancelled = await tx.platformAnnouncement.updateMany({
      where: { id, status: 'SCHEDULED' },
      data: { status: 'CANCELLED', endedAt: now },
    });
    if (cancelled.count === 0) {
      throw new ConflictError('Este aviso já foi enviado ou cancelado. Atualize a tela.');
    }
    await audit(tx, session.userId, id, { operation: 'cancelled' });
  });
}

/** Sai do sininho e da faixa de todas as lojas; o histórico e quem leu ficam. */
export async function withdrawAnnouncement(id: string, now = new Date()) {
  const session = await requireAnnouncements();
  return getDb().$transaction(async (tx) => {
    const withdrawn = await tx.platformAnnouncement.updateMany({
      where: { id, status: { in: ['SENDING', 'SENT'] } },
      data: { status: 'WITHDRAWN', endedAt: now },
    });
    if (withdrawn.count === 0) {
      throw new ConflictError('Este aviso não está mais no sininho. Atualize a tela.');
    }
    const stores = await tx.platformAnnouncementStore.findMany({
      where: { announcementId: id, deliveredAt: { not: null } },
      select: { storeId: true },
    });
    const storeIds = stores.map((store) => store.storeId);
    await tx.storeNotification.deleteMany({
      where: { storeId: { in: storeIds }, dedupeKey: announcementKey(id) },
    });
    await audit(tx, session.userId, id, { operation: 'withdrawn', stores: storeIds.length });
    return new Set(storeIds);
  });
}

const announcementSelect = {
  id: true,
  type: true,
  title: true,
  message: true,
  audience: true,
  target: true,
  bannerUntil: true,
  pushEnabled: true,
  status: true,
  scheduledFor: true,
  sentAt: true,
  endedAt: true,
  createdBy: { select: { name: true } },
} satisfies Prisma.PlatformAnnouncementSelect;

type Row = Prisma.PlatformAnnouncementGetPayload<{ select: typeof announcementSelect }>;

/** As colunas são texto no banco, com os valores presos por regra na migration. */
function toAnnouncement(row: Row) {
  return {
    ...row,
    type: row.type as AnnouncementType,
    audience: row.audience as AnnouncementAudience,
    target: row.target as AnnouncementTargetKey | null,
    status: row.status as AnnouncementStatus,
    createdBy: row.createdBy?.name ?? null,
  };
}

export async function listAnnouncements(requestedPage: number) {
  await requireAnnouncements();
  const db = getDb();
  const total = await db.platformAnnouncement.count();
  const pageCount = Math.max(1, Math.ceil(total / ANNOUNCEMENTS_PAGE_SIZE));
  const page = Math.min(Math.max(1, requestedPage), pageCount);
  const rows = await db.platformAnnouncement.findMany({
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * ANNOUNCEMENTS_PAGE_SIZE,
    take: ANNOUNCEMENTS_PAGE_SIZE,
    select: announcementSelect,
  });
  const counts = await db.platformAnnouncementStore.groupBy({
    by: ['announcementId'],
    where: { announcementId: { in: rows.map((row) => row.id) } },
    _count: { _all: true, deliveredAt: true, firstReadAt: true },
  });
  return {
    page,
    pageCount,
    rows: rows.map((row) => {
      const count = counts.find((item) => item.announcementId === row.id)?._count;
      return {
        ...toAnnouncement(row),
        stores: count?._all ?? 0,
        delivered: count?.deliveredAt ?? 0,
        read: count?.firstReadAt ?? 0,
      };
    }),
  };
}
export type AnnouncementBoard = Awaited<ReturnType<typeof listAnnouncements>>;

export async function getAnnouncement(id: string) {
  await requireAnnouncements();
  const row = await getDb().platformAnnouncement.findUnique({
    where: { id },
    select: {
      ...announcementSelect,
      stores: {
        orderBy: { store: { name: 'asc' } },
        select: {
          storeId: true,
          deliveredAt: true,
          firstReadAt: true,
          store: { select: { name: true } },
        },
      },
    },
  });
  if (!row) return null;
  const { stores, ...announcement } = row;
  return {
    ...toAnnouncement(announcement),
    stores: stores.map(({ store, ...item }) => ({ ...item, name: store.name })),
  };
}
export type AnnouncementDetail = NonNullable<Awaited<ReturnType<typeof getAnnouncement>>>;
