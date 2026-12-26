import 'server-only';

import type { Prisma, PrismaClient } from '@prisma/client';

import { announcementKey, type AnnouncementAudience } from '@/domain/notifications/announcements';
import { billingDayToDate, billingToday } from '@/domain/billing/invoice-dates';
import { publishStoreNotification } from '@/server/services/store-notification.service';

// =============================================================================
// Entrega dos avisos do Super Admin
// =============================================================================
//
// Usada na hora do envio e pela varredura de cada minuto, que dispara os agendados
// e tenta de novo só as lojas que falharam. Não confere quem chama: isso é de
// `platform-announcement.service.ts`.

type Db = PrismaClient | Prisma.TransactionClient;

export const MAX_DELIVERY_ATTEMPTS = 5;
const SWEEP_LIMIT = 500;

export function audienceWhere(
  audience: Exclude<AnnouncementAudience, 'CHOSEN'>,
  now: Date,
): Prisma.StoreWhereInput {
  const active: Prisma.StoreWhereInput = { isActive: true, tenant: { status: 'ACTIVE' } };
  if (audience === 'TRIAL')
    return { ...active, subscription: { is: { billingSituation: 'TRIAL' } } };
  if (audience === 'OVERDUE') {
    const today = billingDayToDate(billingToday(now));
    return { ...active, invoices: { some: { status: 'PENDING', dueOn: { lt: today } } } };
  }
  return active;
}

export async function addAudience(
  db: Db,
  announcementId: string,
  audience: Exclude<AnnouncementAudience, 'CHOSEN'>,
  now: Date,
) {
  const stores = await db.store.findMany({
    where: audienceWhere(audience, now),
    select: { id: true, tenantId: true },
  });
  await db.platformAnnouncementStore.createMany({
    data: stores.map((store) => ({ announcementId, storeId: store.id, tenantId: store.tenantId })),
    skipDuplicates: true,
  });
  return stores.length;
}

/** Devolve as lojas que receberam agora, para avisar as telas. */
export async function deliverAnnouncement(
  db: PrismaClient,
  id: string,
  now: Date,
  limit: number,
): Promise<Set<string>> {
  const delivered = new Set<string>();
  const waiting = {
    announcementId: id,
    deliveredAt: null,
    attempts: { lt: MAX_DELIVERY_ATTEMPTS },
  };
  const recipients = await db.platformAnnouncementStore.findMany({
    where: waiting,
    orderBy: [{ attempts: 'asc' }, { storeId: 'asc' }],
    take: limit,
    select: { storeId: true, tenantId: true },
  });
  for (const scope of recipients) {
    try {
      const sent = await db.$transaction(async (tx) => {
        // Segura a retirada até esta loja terminar: nada chega depois de retirado.
        const [row] = await tx.$queryRaw<
          {
            status: string;
            type: string;
            title: string;
            message: string;
            target: string | null;
            pushEnabled: boolean;
          }[]
        >`SELECT "status", "type", "title", "message", "target", "pushEnabled" FROM "platform_announcements"
          WHERE "id" = ${id} FOR SHARE`;
        if (row?.status !== 'SENDING') return false;
        await publishStoreNotification(
          scope,
          {
            kind: 'ANNOUNCEMENT',
            dedupeKey: announcementKey(id),
            title: row.title,
            body: row.message,
            refId: row.target,
            data: { type: row.type },
            occurredAt: now,
            push: row.pushEnabled,
          },
          tx,
        );
        await tx.platformAnnouncementStore.updateMany({
          where: { announcementId: id, storeId: scope.storeId, deliveredAt: null },
          data: { deliveredAt: now },
        });
        return true;
      });
      if (!sent) return delivered;
      delivered.add(scope.storeId);
    } catch (error) {
      console.error('[ANNOUNCEMENT_DELIVERY_FAILED]', {
        announcementId: id,
        storeId: scope.storeId,
        error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
      });
      await db.platformAnnouncementStore.updateMany({
        where: { announcementId: id, storeId: scope.storeId, deliveredAt: null },
        data: { attempts: { increment: 1 } },
      });
    }
  }
  if ((await db.platformAnnouncementStore.count({ where: waiting })) === 0) {
    await db.platformAnnouncement.updateMany({
      where: { id, status: 'SENDING' },
      data: { status: 'SENT' },
    });
  }
  return delivered;
}

/** Começa os agendados que chegaram na hora e termina o que ficou pela metade. */
export async function sweepAnnouncements(db: PrismaClient, now: Date): Promise<Set<string>> {
  const due = await db.platformAnnouncement.findMany({
    where: { status: 'SCHEDULED', scheduledFor: { lte: now } },
    orderBy: { scheduledFor: 'asc' },
    take: 20,
    select: { id: true },
  });
  for (const { id } of due) {
    await db.$transaction(async (tx) => {
      const started = await tx.platformAnnouncement.updateMany({
        where: { id, status: 'SCHEDULED', scheduledFor: { lte: now } },
        data: { status: 'SENDING', sentAt: now },
      });
      if (started.count === 0) return;
      const { audience } = await tx.platformAnnouncement.findUniqueOrThrow({
        where: { id },
        select: { audience: true },
      });
      // Quem está em teste ou devendo é decidido agora, não quando foi agendado.
      if (audience !== 'CHOSEN') {
        await addAudience(tx, id, audience as Exclude<AnnouncementAudience, 'CHOSEN'>, now);
      }
    });
  }
  const changed = new Set<string>();
  const sending = await db.platformAnnouncement.findMany({
    where: { status: 'SENDING' },
    orderBy: { sentAt: 'asc' },
    take: 20,
    select: { id: true },
  });
  for (const { id } of sending) {
    for (const storeId of await deliverAnnouncement(db, id, now, SWEEP_LIMIT)) changed.add(storeId);
  }
  return changed;
}
