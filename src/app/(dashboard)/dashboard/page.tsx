import Link from 'next/link';
import { ArrowRight, ListChecks } from 'lucide-react';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { DashboardOverview } from '@/components/dashboard/dashboard-overview';
import { MerchantOverview } from '@/components/dashboard/merchant-overview';
import { OverviewSkeleton } from '@/components/dashboard/overview-skeleton';
import { StoreWelcome } from '@/features/stores/components/store-welcome';
import {
  getActiveOrderCountsAction,
  getDailyOrderMetricsAction,
} from '@/features/orders/query-actions';
import { buildSetupSteps, setupAssistantHref } from '@/features/stores/setup-steps';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import { getStoreLocalDate } from '@/lib/time/store-time';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { isAiAvailable } from '@/server/services/ai-assistant.service';
import { readSavedDailySummary } from '@/server/services/ai-insights.service';
import { getActiveStoreContext } from '@/server/services/store-context.service';
import { getStoreOverview } from '@/server/services/store-settings.service';
import { getDashboardReviewSummary } from '@/server/services/order-review.service';
import { listSoldOutProducts } from '@/server/repositories/product.repository';

export const metadata = {
  title: 'Visão geral',
  description: 'Painel administrativo do seu estabelecimento.',
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const activeStore = await getActiveStoreContext();
  if (!activeStore) redirect('/dashboard/stores');
  const overview = await getStoreOverview(activeStore.store.id).catch(() => null);
  const firstVisit = (await searchParams)['boas-vindas'] === '1';
  return (
    <Suspense fallback={<OverviewSkeleton availability={overview?.availability} />}>
      <DashboardContent activeStore={activeStore} overview={overview} firstVisit={firstVisit} />
    </Suspense>
  );
}

async function DashboardContent({
  activeStore,
  overview,
  firstVisit,
}: {
  activeStore: NonNullable<Awaited<ReturnType<typeof getActiveStoreContext>>>;
  overview: Awaited<ReturnType<typeof getStoreOverview>> | null;
  firstVisit: boolean;
}) {
  const { store, session } = activeStore;
  const now = new Date();
  const localDate = getStoreLocalDate(now, store.timeZone);
  const can = (permission: Permission) => hasTenantPermission(session.tenantRole, permission);
  const canReply = can(Permission.VIEW_BASIC_REPORTS);
  const aiEnabled = canReply && isAiAvailable();
  const advanced = Boolean(
    store.entitlement?.advancedReportsEnabled && can(Permission.VIEW_REPORTS),
  );

  // Cada consulta falha de forma independente para manter os demais cartões acessíveis.
  const [ordersResult, metricsResult, products, reviews, savedSummary] = await Promise.all([
    getActiveOrderCountsAction().catch(() => null),
    getDailyOrderMetricsAction({ localDate }).catch(() => null),
    listSoldOutProducts(session.tenantId, store.id).catch(() => null),
    getDashboardReviewSummary(session.tenantId, store.id).catch(() => null),
    aiEnabled
      ? readSavedDailySummary(store.id, store.timeZone, advanced).catch(() => null)
      : Promise.resolve(null),
  ]);
  const orderCounts = ordersResult?.success ? ordersResult.data : null;
  const dailyMetrics = metricsResult?.success ? metricsResult.data : null;
  const setup = overview
    ? buildSetupSteps({
        storeId: store.id,
        issueCodes: overview.readiness.issues.map((issue) => issue.code),
        blockerCodes: overview.readiness.blockers.map((issue) => issue.code),
        isReady: overview.readiness.isReady,
        storeOpen: overview.store.status === 'OPEN',
      })
    : null;
  const guide =
    overview &&
    setup &&
    overview.capabilities.changeStatus &&
    (firstVisit || (!overview.readiness.isReady && overview.store.status !== 'OPEN'));

  if (guide && overview && setup) {
    return (
      <div>
        <StoreWelcome
          name={store.name}
          storeId={store.id}
          setup={setup}
          firstVisit={firstVisit}
          firstName={session.name?.trim().split(/\s+/)[0]}
          categories={overview.summary.categoryCount}
          products={overview.summary.productCount}
        />
        <DashboardOverview
          hideSetup
          store={{ id: store.id, name: store.name, slug: store.slug }}
          summary={overview.summary}
          readiness={overview.readiness}
          availability={overview.availability}
          orderCounts={orderCounts ?? undefined}
          dailyMetrics={dailyMetrics ?? undefined}
        />
      </div>
    );
  }

  const setupCard =
    setup?.next && overview?.capabilities.changeStatus ? (
      <Link
        href={setupAssistantHref(store.id)}
        className="border-brand-200 bg-brand-50 hover:bg-brand-100 flex min-h-20 items-center gap-3 rounded-xl border p-4"
      >
        <span className="bg-brand-600 rounded-lg p-2 text-white">
          <ListChecks className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-brand-800 block font-semibold">
            {setup.completed === 0
              ? 'Vamos deixar sua loja pronta para vender'
              : `Continue a configuração · ${setup.completed} de ${setup.total}`}
          </span>
          <span className="text-brand-800 mt-0.5 block text-sm">
            Próximo passo: {setup.next.title}
          </span>
        </span>
        <ArrowRight className="text-brand-700 shrink-0" aria-hidden="true" />
      </Link>
    ) : undefined;

  return (
    <MerchantOverview
      key={store.id}
      store={{
        id: store.id,
        name: store.name,
        url: getStorefrontUrl(store.slug),
        timeZone: store.timeZone,
      }}
      initialNow={now.toISOString()}
      authorizationScope={`${session.userId}:${session.tenantRole}`}
      availability={overview?.availability ?? null}
      storeStatus={
        overview
          ? {
              storeId: store.id,
              status: overview.store.status,
              configurationVersion: overview.store.configurationVersion,
              state: overview.availability.state,
              reason: overview.availability.reason,
              canChange: overview.capabilities.changeStatus,
            }
          : null
      }
      orderCounts={orderCounts}
      dailyMetrics={dailyMetrics}
      soldOut={products}
      reviews={reviews}
      canManageAvailability={can(Permission.MANAGE_PRODUCT_AVAILABILITY)}
      canOperatePos={Boolean(
        (store.entitlement?.posEnabled || session.tenantRole === 'OWNER') &&
        can(Permission.OPERATE_POS),
      )}
      canViewKds={Boolean(
        (store.entitlement?.kdsEnabled || session.tenantRole === 'OWNER') &&
        can(Permission.VIEW_ORDERS) &&
        can(Permission.UPDATE_ORDER_STATUS),
      )}
      canViewReports={advanced || (session.tenantRole === 'OWNER' && can(Permission.VIEW_REPORTS))}
      canReply={canReply}
      aiEnabled={aiEnabled}
      savedSummary={savedSummary}
      setup={setupCard}
    />
  );
}
