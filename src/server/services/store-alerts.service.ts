import 'server-only';

import { buildStoreAlerts, type StoreAlert } from '@/domain/ai/store-alerts';
import { getDb } from '@/server/database/client';
import { getPartialReports, type ReportsServiceContext } from '@/server/services/reports.service';

/**
 * Alertas do dia para a tela inicial. Usa só as partes dos relatórios que os
 * alertas leem e duas consultas pequenas; não chama a IA. Erro aqui não derruba a
 * tela: sem alertas.
 */
export async function getStoreAlerts(
  context: ReportsServiceContext & { advanced?: boolean },
  now: Date = new Date(),
): Promise<StoreAlert[]> {
  try {
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const [today, last7, unavailable, lowReviews] = await Promise.all([
      // Só o resumo de hoje e os produtos da semana: ~5 consultas em vez de ~24.
      getPartialReports(context, { preset: 'TODAY' }, {}, now),
      context.advanced
        ? getPartialReports(context, { preset: 'LAST_7_DAYS' }, { products: true }, now)
        : null,
      getDb().product.findMany({
        where: {
          tenantId: context.tenantId,
          storeId: context.storeId,
          archivedAt: null,
          OR: [{ isAvailable: false }, { isSoldOut: true }],
        },
        select: { id: true, name: true, isSoldOut: true },
        take: 200,
      }),
      getDb().orderReview.count({
        where: {
          tenantId: context.tenantId,
          storeId: context.storeId,
          rating: { lte: 2 },
          createdAt: { gte: weekAgo },
        },
      }),
    ]);
    return buildStoreAlerts({
      topProducts: last7?.products.top ?? [],
      unavailable,
      movements: last7?.products.movements ?? [],
      today: {
        operationalOrders: today.summary.operationalOrders,
        cancelledOrders: today.summary.cancelledOrders,
        cancelledRatePercent: today.summary.cancelledRatePercent,
      },
      lowReviews,
    });
  } catch (error) {
    console.error('[STORE_ALERTS_ERROR]', error instanceof Error ? error.message : error);
    return [];
  }
}
