import 'server-only';

import { unstable_cache } from 'next/cache';

import {
  formatStoreFacts,
  hasActivityToSummarize,
  type StoreFactsInput,
} from '@/domain/ai/store-insights';
import { getStoreLocalDate } from '@/lib/time/store-time';
import { CACHE_TAGS } from '@/server/cache';
import { getDb } from '@/server/database/client';
import { getStoreReviewSummary } from '@/server/services/order-review.service';
import { getAdvancedReports, type ReportsServiceContext } from '@/server/services/reports.service';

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

/**
 * Junta os números que a IA pode usar. Reaproveita os relatórios (que já têm
 * cache de 2 minutos) e não inclui nome, telefone nem comentário de cliente.
 */
export async function getStoreFacts(context: StoreFactsContext, now: Date = new Date()) {
  const [today, last7, last30, reviews, catalog] = await Promise.all([
    getAdvancedReports(context, { preset: 'TODAY' }, now),
    getAdvancedReports(context, { preset: 'LAST_7_DAYS' }, now),
    getAdvancedReports(context, { preset: 'LAST_30_DAYS' }, now),
    getStoreReviewSummary(context.tenantId, context.storeId, { now }),
    catalogHealth(context.tenantId, context.storeId),
  ]);

  const input: StoreFactsInput = {
    storeName: context.storeName,
    localDate: getStoreLocalDate(now, context.timeZone),
    today,
    last7,
    last30,
    advanced: context.advanced,
    reviews: { average: reviews.average, count: reviews.count },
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
export function getCachedStoreFacts(context: StoreFactsContext): Promise<CachedStoreFacts> {
  return unstable_cache(
    async () => {
      const facts = await getStoreFacts(context);
      return { text: facts.text, hasActivity: hasActivityToSummarize(facts.input) };
    },
    [
      'ai-store-facts-v1',
      context.tenantId,
      context.storeId,
      context.timeZone,
      String(context.advanced),
      String(Boolean(context.operationalSlaEnabled)),
    ],
    { revalidate: STORE_FACTS_TTL_SECONDS, tags: [CACHE_TAGS.catalog(context.storeId)] },
  )();
}
