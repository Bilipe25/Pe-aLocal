import 'server-only';

import type { PrismaClient } from '@prisma/client';

import { DEFAULT_PUSH_PREFERENCES, type PushPreferences } from '@/domain/notifications/push';
import { getDb } from '@/server/database/client';

interface Person {
  tenantId: string;
  userId: string;
}

const preferenceSelect = {
  delivery: true,
  payment: true,
  billing: true,
  reviews: true,
  news: true,
  muteWhenClosed: true,
} as const;

/** São da pessoa: valem em todos os aparelhos e lojas dela neste estabelecimento. */
export async function getPushPreferences(
  { tenantId, userId }: Person,
  db: PrismaClient = getDb(),
): Promise<PushPreferences> {
  const saved = await db.notificationPreference.findUnique({
    where: { tenantId_userId: { tenantId, userId } },
    select: preferenceSelect,
  });
  return saved ?? DEFAULT_PUSH_PREFERENCES;
}

/** Só o que mudou: dois aparelhos da mesma pessoa não desfazem a escolha um do outro. */
export async function savePushPreference(
  { tenantId, userId }: Person,
  key: keyof PushPreferences,
  enabled: boolean,
) {
  await getDb().notificationPreference.upsert({
    where: { tenantId_userId: { tenantId, userId } },
    create: { tenantId, userId, ...DEFAULT_PUSH_PREFERENCES, [key]: enabled },
    update: { [key]: enabled },
  });
}
