import 'server-only';

import { Prisma } from '@prisma/client';

import { readAiConfig } from '@/server/ai/config';
import { requireSuperAdmin } from '@/server/auth';
import { getDb } from '@/server/database/client';

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDayStart(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

interface DailyRow {
  day: string;
  calls: number;
  errors: number;
  neurons: number;
  costMicroUsd: number;
}

export interface AdminAiUsage {
  today: {
    neurons: number;
    neuronBudget: number;
    paidMicroUsd: number;
    paidBudgetUsd: number;
    calls: number;
    errors: number;
  };
  days: DailyRow[];
  features: Array<{
    feature: string;
    calls: number;
    errors: number;
    neurons: number;
    costMicroUsd: number;
    averageLatencyMs: number;
  }>;
  stores: Array<{
    storeId: string;
    storeName: string;
    tenantName: string;
    calls: number;
    neurons: number;
  }>;
  feedback: {
    available: boolean;
    up: number;
    down: number;
    byFeature: Array<{ feature: string; up: number; down: number }>;
    recentDown: Array<{
      id: string;
      storeName: string;
      question: string;
      answer: string;
      reason: string | null;
      createdAt: Date;
    }>;
  };
}

async function feedbackSummary(since: Date): Promise<AdminAiUsage['feedback']> {
  try {
    const db = getDb();
    const [groups, recent] = await Promise.all([
      db.aiFeedback.groupBy({
        by: ['feature', 'rating'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      db.aiFeedback.findMany({
        where: { rating: 'DOWN', createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          question: true,
          answer: true,
          reason: true,
          createdAt: true,
          store: { select: { name: true } },
        },
      }),
    ]);
    const byFeature = new Map<string, { feature: string; up: number; down: number }>();
    for (const group of groups) {
      const row = byFeature.get(group.feature) ?? { feature: group.feature, up: 0, down: 0 };
      if (group.rating === 'UP') row.up += group._count._all;
      else row.down += group._count._all;
      byFeature.set(group.feature, row);
    }
    const rows = [...byFeature.values()];
    return {
      available: true,
      up: rows.reduce((sum, row) => sum + row.up, 0),
      down: rows.reduce((sum, row) => sum + row.down, 0),
      byFeature: rows.sort((a, b) => b.up + b.down - (a.up + a.down)),
      recentDown: recent.map((item) => ({
        id: item.id,
        storeName: item.store.name,
        question: item.question,
        answer: item.answer,
        reason: item.reason,
        createdAt: item.createdAt,
      })),
    };
  } catch (error) {
    // Sem a tabela (migração pendente) o resto do painel continua.
    console.error('[ADMIN_AI_FEEDBACK_ERROR]', error instanceof Error ? error.message : error);
    return { available: false, up: 0, down: 0, byFeature: [], recentDown: [] };
  }
}

/** Uso de IA da plataforma: hoje (UTC, como a franquia), 7 dias e 30 dias de votos. */
export async function getAdminAiUsage(now: Date = new Date()): Promise<AdminAiUsage> {
  await requireSuperAdmin();
  const db = getDb();
  const config = readAiConfig();
  const staleBefore = new Date(now.getTime() - 300_000);
  const finished = {
    OR: [
      { errorCode: null },
      { errorCode: { not: 'RESERVED' } },
      { createdAt: { lt: staleBefore } },
    ],
  };
  const todayStart = utcDayStart(now);
  const weekStart = new Date(todayStart.getTime() - 6 * DAY_MS);

  const [todayFree, todayPaid, todayStatus, days, features, storeGroups, feedback] =
    await Promise.all([
      db.aiUsageEvent.aggregate({
        where: { provider: 'workers-ai', createdAt: { gte: todayStart } },
        _sum: { neurons: true },
      }),
      db.aiUsageEvent.aggregate({
        where: { provider: { not: 'workers-ai' }, createdAt: { gte: todayStart } },
        _sum: { costMicroUsd: true },
      }),
      db.aiUsageEvent.groupBy({
        by: ['status'],
        where: { ...finished, createdAt: { gte: todayStart } },
        _count: { _all: true },
      }),
      db.$queryRaw<
        Array<{ day: string; calls: number; errors: number; neurons: bigint; cost: bigint }>
      >(
        Prisma.sql`
          SELECT
            to_char(date_trunc('day', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS "day",
            COUNT(*)::integer AS "calls",
            COUNT(*) FILTER (WHERE "status" = 'ERROR')::integer AS "errors",
            COALESCE(SUM("neurons"), 0)::bigint AS "neurons",
            COALESCE(SUM("costMicroUsd"), 0)::bigint AS "cost"
          FROM "ai_usage_events"
          WHERE "createdAt" >= ${weekStart}
            AND ("errorCode" IS DISTINCT FROM 'RESERVED' OR "createdAt" < ${staleBefore})
          GROUP BY 1
          ORDER BY 1
        `,
      ),
      db.aiUsageEvent.groupBy({
        by: ['feature', 'status'],
        where: { ...finished, createdAt: { gte: weekStart } },
        _count: { _all: true },
        _sum: { neurons: true, costMicroUsd: true, latencyMs: true },
      }),
      db.aiUsageEvent.groupBy({
        by: ['storeId'],
        where: { ...finished, createdAt: { gte: weekStart } },
        _count: { _all: true },
        _sum: { neurons: true },
        orderBy: { _count: { storeId: 'desc' } },
        take: 10,
      }),
      feedbackSummary(new Date(todayStart.getTime() - 29 * DAY_MS)),
    ]);

  const byDay = new Map(days.map((row) => [row.day, row]));
  const dailyRows: DailyRow[] = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(weekStart.getTime() + index * DAY_MS).toISOString().slice(0, 10);
    const row = byDay.get(day);
    return {
      day,
      calls: row?.calls ?? 0,
      errors: row?.errors ?? 0,
      neurons: Number(row?.neurons ?? 0),
      costMicroUsd: Number(row?.cost ?? 0),
    };
  });

  const featureMap = new Map<string, AdminAiUsage['features'][number] & { latencyTotal: number }>();
  for (const group of features) {
    const row = featureMap.get(group.feature) ?? {
      feature: group.feature,
      calls: 0,
      errors: 0,
      neurons: 0,
      costMicroUsd: 0,
      averageLatencyMs: 0,
      latencyTotal: 0,
    };
    row.calls += group._count._all;
    if (group.status === 'ERROR') row.errors += group._count._all;
    row.neurons += group._sum.neurons ?? 0;
    row.costMicroUsd += group._sum.costMicroUsd ?? 0;
    row.latencyTotal += group._sum.latencyMs ?? 0;
    featureMap.set(group.feature, row);
  }

  const storeRows = storeGroups.length
    ? await db.store.findMany({
        where: { id: { in: storeGroups.map((group) => group.storeId) } },
        select: { id: true, name: true, tenant: { select: { name: true } } },
      })
    : [];
  const storeNames = new Map(storeRows.map((store) => [store.id, store]));

  const statusCount = (status: 'SUCCESS' | 'ERROR') =>
    todayStatus.find((group) => group.status === status)?._count._all ?? 0;

  return {
    today: {
      neurons: todayFree._sum.neurons ?? 0,
      neuronBudget: config.dailyNeuronBudget,
      paidMicroUsd: todayPaid._sum.costMicroUsd ?? 0,
      paidBudgetUsd: config.paidDailyBudgetUsd,
      calls: statusCount('SUCCESS') + statusCount('ERROR'),
      errors: statusCount('ERROR'),
    },
    days: dailyRows,
    features: [...featureMap.values()]
      .map(({ latencyTotal, ...row }) => ({
        ...row,
        averageLatencyMs: row.calls ? Math.round(latencyTotal / row.calls) : 0,
      }))
      .sort((a, b) => b.calls - a.calls),
    stores: storeGroups.map((group) => ({
      storeId: group.storeId,
      storeName: storeNames.get(group.storeId)?.name ?? 'Loja removida',
      tenantName: storeNames.get(group.storeId)?.tenant.name ?? '',
      calls: group._count._all,
      neurons: group._sum.neurons ?? 0,
    })),
    feedback,
  };
}
