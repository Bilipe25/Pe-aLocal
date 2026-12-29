import 'server-only';

import type { Prisma } from '@prisma/client';

import {
  activeExtraPrep,
  currentPrepRange,
  extraPrepUntil,
  formatPrepRange,
  toPrepTime,
  type ExtraPrepDuration,
} from '@/domain/orders/prep-time';
import { extraPrepLimits } from '@/features/stores/next-business-day';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, NotFoundError } from '@/server/errors';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import type { ExtraPrepDto, ExtraPrepSummaryDto } from '@/types/extra-prep';

interface Scope {
  tenantId: string;
  storeId: string;
}
interface Actor extends Scope {
  userId: string;
}
type Client = Pick<Prisma.TransactionClient, 'store'>;

const settingsSelect = {
  estimatedTimeMinMinutes: true,
  estimatedTimeMaxMinutes: true,
  extraPrepMinutes: true,
  extraPrepUntil: true,
} satisfies Prisma.StoreSettingsSelect;

async function loadStore(client: Client, { tenantId, storeId }: Scope, now: Date) {
  const store = await client.store.findFirst({
    where: { id: storeId, tenantId },
    select: {
      slug: true,
      status: true,
      timeZone: true,
      settings: { select: settingsSelect },
      openingHours: {
        where: { isActive: true },
        select: { dayOfWeek: true, openTime: true, closeTime: true },
      },
      scheduleExceptions: {
        where: { date: { gte: new Date(now.getTime() - 2 * 86_400_000) } },
        select: { date: true, type: true, openTime: true, closeTime: true },
      },
      deliveryZones: {
        where: { isActive: true, estimatedTime: { not: null } },
        take: 1,
        select: { id: true },
      },
    },
  });
  if (!store) throw new NotFoundError('Loja');
  return {
    ...store,
    prep: toPrepTime(store.settings),
    limits: store.status === 'CLOSED' ? null : extraPrepLimits(store, now),
  };
}

export async function getExtraPrep(scope: Scope, now = new Date()): Promise<ExtraPrepDto> {
  const store = await loadStore(getDb(), scope, now);
  return {
    timeZone: store.timeZone,
    min: store.prep.min,
    max: store.prep.max,
    extra: activeExtraPrep(store.prep, now),
    limits: store.limits,
    zonesWithOwnTime: store.deliveryZones.length > 0,
  };
}

/** Resumo para o painel e a Cozinha; `null` com o prazo normal. */
export async function getExtraPrepSummary(
  { tenantId, storeId }: Scope,
  now = new Date(),
): Promise<ExtraPrepSummaryDto | null> {
  const settings = await getDb().storeSettings.findFirst({
    where: { storeId, store: { tenantId } },
    select: settingsSelect,
  });
  const prep = toPrepTime(settings);
  const extra = activeExtraPrep(prep, now);
  return extra && { ...extra, range: formatPrepRange(currentPrepRange(prep, now)) };
}

/** Aplicar de novo substitui o anterior; a configuração da loja não muda. */
export async function applyExtraPrep(
  actor: Actor,
  input: { minutes: number; duration: ExtraPrepDuration },
  now = new Date(),
) {
  return getDb().$transaction(async (tx) => {
    const store = await loadStore(tx, actor, now);
    if (!store.limits) {
      throw new BusinessRuleError('A loja está fechada. Use o Mais tempo com a loja aberta.');
    }
    const until = extraPrepUntil(store.limits, input.duration, now);
    const updated = await tx.storeSettings.updateMany({
      // Quem fechou a loja neste instante vale mais que o tempo extra.
      where: {
        storeId: actor.storeId,
        store: { tenantId: actor.tenantId, status: { not: 'CLOSED' } },
      },
      data: { extraPrepMinutes: input.minutes, extraPrepUntil: until },
    });
    if (updated.count !== 1) {
      throw new BusinessRuleError('Não foi possível mudar o prazo. Confira se a loja está aberta.');
    }
    const previous = activeExtraPrep(store.prep, now);
    await audit(tx, actor, {
      change: previous ? 'CHANGED' : 'APPLIED',
      minutes: input.minutes,
      until: until.toISOString(),
      ...(previous ? { previous } : {}),
    });
    return { slug: store.slug, minutes: input.minutes, until: until.toISOString() };
  });
}

const NORMAL = { extraPrepMinutes: null, extraPrepUntil: null };

export async function endExtraPrep(actor: Actor, now = new Date()) {
  return getDb().$transaction(async (tx) => {
    const store = await loadStore(tx, actor, now);
    await clear(tx, actor, activeExtraPrep(store.prep, now), 'ENDED');
    return { slug: store.slug };
  });
}

async function clear(
  tx: Prisma.TransactionClient,
  actor: Actor,
  previous: { minutes: number; until: string } | null,
  change: 'ENDED' | 'ENDED_BY_CLOSING',
) {
  if (!previous) return;
  await tx.storeSettings.updateMany({
    where: { storeId: actor.storeId, store: { tenantId: actor.tenantId } },
    data: NORMAL,
  });
  await audit(tx, actor, { change, previous });
}

/**
 * O tempo extra nunca passa do fechamento. Chamado, na mesma transação, por quem
 * fecha a loja ou muda o horário de hoje. Diz se mudou algo, para avisar a equipe.
 */
export async function keepExtraPrepWithinOpening(
  tx: Prisma.TransactionClient,
  actor: Actor,
  now = new Date(),
): Promise<boolean> {
  const settings = await tx.storeSettings.findFirst({
    where: { storeId: actor.storeId, store: { tenantId: actor.tenantId } },
    select: settingsSelect,
  });
  const extra = activeExtraPrep(toPrepTime(settings), now);
  if (!extra) return false;
  const { limits } = await loadStore(tx, actor, now);
  if (!limits) {
    await clear(tx, actor, extra, 'ENDED_BY_CLOSING');
    return true;
  }
  if (Date.parse(extra.until) <= Date.parse(limits.hoursLimit)) return false;
  await tx.storeSettings.updateMany({
    where: { storeId: actor.storeId, store: { tenantId: actor.tenantId } },
    data: { extraPrepUntil: new Date(limits.hoursLimit) },
  });
  await audit(tx, actor, {
    change: 'SHORTENED_BY_HOURS',
    minutes: extra.minutes,
    until: limits.hoursLimit,
    previous: extra,
  });
  return true;
}

function audit(
  tx: Prisma.TransactionClient,
  actor: Actor,
  metadata: {
    change: string;
    minutes?: number;
    until?: string;
    previous?: { minutes: number; until: string };
  },
) {
  return auditRepo.createAuditLog(
    {
      tenantId: actor.tenantId,
      storeId: actor.storeId,
      userId: actor.userId,
      action: 'UPDATE',
      entity: 'Store',
      entityId: actor.storeId,
      metadata: { section: 'extra-prep', ...metadata },
    },
    tx,
  );
}
