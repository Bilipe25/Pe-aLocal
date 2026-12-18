import 'server-only';

import { unstable_cache } from 'next/cache';

import { weekdayForecast, type DailyPoint } from '@/domain/ai/forecast';
import { addLocalDays, resolveReportPeriod } from '@/domain/reports/report-period';
import {
  formatStoreFacts,
  hasActivityToSummarize,
  type StoreFactsInput,
} from '@/domain/ai/store-insights';
import { getStoreLocalDate } from '@/lib/time/store-time';
import { CACHE_TAGS } from '@/server/cache';
import { getDb } from '@/server/database/client';
import * as reportsRepo from '@/server/repositories/reports.repository';
import { getStoreReviewSummary } from '@/server/services/order-review.service';
import { getPartialReports, type ReportsServiceContext } from '@/server/services/reports.service';

export interface StoreFactsContext extends ReportsServiceContext {
  storeName: string;
  /** Plano com relatórios avançados e permissão para vê-los. */
  advanced: boolean;
}

async function catalogHealth(tenantId: string, storeId: string) {
  const active = { tenantId, storeId, archivedAt: null };
  const [activeProducts, withoutImage, withoutDescription, unavailable, categories] =
    await Promise.all([
      getDb().product.count({ where: active }),
      getDb().product.count({ where: { ...active, imageAssetId: null, imageUrl: null } }),
      getDb().product.count({
        where: { ...active, OR: [{ description: null }, { description: '' }] },
      }),
      getDb().product.count({
        where: { ...active, OR: [{ isAvailable: false }, { isSoldOut: true }] },
      }),
      getDb().category.count({ where: { tenantId, storeId, archivedAt: null, isActive: true } }),
    ]);
  return { activeProducts, withoutImage, withoutDescription, unavailable, categories };
}

/** Pedidos e vendas por dia num intervalo de datas locais (inclusive). */
export async function getDailyPoints(
  context: ReportsServiceContext,
  startLocalDate: string,
  endLocalDate: string,
  now: Date = new Date(),
): Promise<DailyPoint[]> {
  const period = resolveReportPeriod(
    { preset: 'CUSTOM', startLocalDate, endLocalDate },
    context.timeZone,
    now,
  );
  const rows = await reportsRepo.getReportsSeries(
    {
      tenantId: context.tenantId,
      storeId: context.storeId,
      timeZone: context.timeZone,
      ...period.current,
    },
    'DAY',
  );
  return rows.map((row) => ({
    localDate: row.key,
    orderCount: Number(row.orderCount),
    completedValueCents: Number(row.completedValueCents),
  }));
}

/** Previsão de hoje e amanhã pela média do mesmo dia nas últimas 4 semanas. */
async function forecastFacts(context: ReportsServiceContext, localDate: string, now: Date) {
  const points = await getDailyPoints(
    context,
    addLocalDays(localDate, -28),
    addLocalDays(localDate, -1),
    now,
  );
  return {
    today: weekdayForecast(points, localDate, localDate),
    tomorrow: weekdayForecast(points, addLocalDays(localDate, 1), localDate),
  };
}

/**
 * Junta os números que a IA pode usar, sem nome, telefone nem comentário de
 * cliente. Cada período pede só as partes do relatório que a ficha mostra, e
 * os períodos rodam um depois do outro: três relatórios completos em paralelo
 * (~40 consultas) estouravam o limite de memória do Worker (128 MB).
 */
export async function getStoreFacts(context: StoreFactsContext, now: Date = new Date()) {
  const localDate = getStoreLocalDate(now, context.timeZone);
  const advanced = context.advanced;

  const today = await getPartialReports(
    context,
    { preset: 'TODAY' },
    { rankCurrentProducts: true, products: advanced },
    now,
  );
  const last7 = await getPartialReports(
    context,
    { preset: 'LAST_7_DAYS' },
    { series: true, operation: advanced },
    now,
  );
  const last30 = await getPartialReports(
    context,
    { preset: 'LAST_30_DAYS' },
    { rankCurrentProducts: true, products: advanced, hours: advanced, modalities: advanced },
    now,
  );
  const [reviews, catalog, forecast] = await Promise.all([
    getStoreReviewSummary(context.tenantId, context.storeId, { now }),
    catalogHealth(context.tenantId, context.storeId),
    forecastFacts(context, localDate, now).catch((error: unknown) => {
      console.error('[AI_FORECAST_ERROR]', error instanceof Error ? error.message : error);
      return undefined;
    }),
  ]);

  const input: StoreFactsInput = {
    storeName: context.storeName,
    localDate,
    today,
    last7,
    last30,
    advanced,
    reviews: { average: reviews.average, count: reviews.count },
    forecast,
    catalog,
  };
  return { input, text: formatStoreFacts(input) };
}

/** Tempo em que a ficha é reaproveitada entre perguntas. */
export const STORE_FACTS_TTL_SECONDS = 600;

export interface CachedStoreFacts {
  text: string;
  hasActivity: boolean;
}

/**
 * A ficha guardada por 10 minutos: cada pergunta não refaz três relatórios e,
 * com a ficha igual, a mesma pergunta acerta o cache de respostas. Mudanças no
 * cardápio (pausar, preço) renovam a ficha na hora pela tag do catálogo.
 */
export async function getCachedStoreFacts(
  context: StoreFactsContext,
  fresh = false,
): Promise<CachedStoreFacts> {
  if (fresh) {
    const facts = await getStoreFacts(context);
    return { text: facts.text, hasActivity: hasActivityToSummarize(facts.input) };
  }
  return unstable_cache(
    async () => {
      const facts = await getStoreFacts(context);
      return { text: facts.text, hasActivity: hasActivityToSummarize(facts.input) };
    },
    [
      'ai-store-facts-v4',
      getStoreLocalDate(new Date(), context.timeZone),
      String(Math.floor(Date.now() / 600000)),
      context.storeName,
      context.tenantId,
      context.storeId,
      context.timeZone,
      String(context.advanced),
      String(Boolean(context.operationalSlaEnabled)),
    ],
    { revalidate: STORE_FACTS_TTL_SECONDS, tags: [CACHE_TAGS.catalog(context.storeId)] },
  )();
}
