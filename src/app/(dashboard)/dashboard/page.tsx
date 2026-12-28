import Link from 'next/link';
import { AlertTriangle, ArrowRight, ListChecks } from 'lucide-react';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { DashboardOverview } from '@/components/dashboard/dashboard-overview';
import { MerchantOverview } from '@/components/dashboard/merchant-overview';
import { OverviewSkeleton } from '@/components/dashboard/overview-skeleton';
import { StorePausedScreen } from '@/features/billing/components/store-paused-screen';
import { StoreWelcome } from '@/features/stores/components/store-welcome';
import {
  getActiveOrderCountsAction,
  getDailyOrderMetricsAction,
} from '@/features/orders/query-actions';
import { ClosingNotice } from '@/features/store-day/components/closing-notice';
import { buildSetupSteps, setupAssistantHref } from '@/features/stores/setup-steps';
import { panelAvailabilityReason } from '@/features/stores/panel-hours';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import { getStoreSchedule } from '@/server/services/store-sales.service';
import { requireTenantMember } from '@/server/auth';
import {
  hasTenantPermission,
  Permission,
  tenantAccessScope,
  singleScreenHome,
} from '@/server/permissions';
import { isAiAvailable } from '@/server/services/ai-assistant.service';
import { readSavedDailySummary } from '@/server/services/ai-insights.service';
import { getExtraPrepSummary } from '@/server/services/extra-prep.service';
import { getOptionStockSummary } from '@/server/services/option-stock.service';
import { getActiveStoreContext } from '@/server/services/store-context.service';
import { getOwnerBillingNotice } from '@/server/services/owner-billing.service';
import { getStoreOverview } from '@/server/services/store-settings.service';
import { shouldInviteToStoreWhatsapp } from '@/server/services/store-whatsapp.service';
import { getDashboardReviewSummary } from '@/server/services/order-review.service';
import { countOpenStorePaymentAlerts } from '@/server/services/payment-provider-alert-query.service';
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
  const { tenantRole } = await requireTenantMember();
  const ownScreen = singleScreenHome(tenantRole);
  if (ownScreen) redirect(ownScreen);

  const activeStore = await getActiveStoreContext();
  if (!activeStore) redirect('/dashboard/stores');
  const overview = await getStoreOverview(activeStore.store.id).catch(() => null);
  // Pausada por fatura atrasada: o dono vê como pagar; o resto do painel continua
  // acessível pelo menu, para terminar os pedidos já recebidos.
  if (overview?.availability.state === 'ON_HOLD' && tenantRole === 'OWNER') {
    const notice = await getOwnerBillingNotice(activeStore.store.id);
    if (notice?.kind === 'PAUSED' && notice.invoice) {
      return (
        <StorePausedScreen
          storeName={notice.storeName}
          invoice={notice.invoice}
          today={notice.today}
        />
      );
    }
  }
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
  const scheduleQuery = getStoreSchedule({ tenantId: session.tenantId, storeId: store.id });
  const can = (permission: Permission) => hasTenantPermission(session, permission);
  const canReply = can(Permission.VIEW_BASIC_REPORTS);
  const aiEnabled = canReply && isAiAvailable();
  const advanced = Boolean(
    store.entitlement?.advancedReportsEnabled && can(Permission.VIEW_REPORTS),
  );

  // Cada consulta falha de forma independente para manter os demais cartões acessíveis.
  const [
    ordersResult,
    metricsResult,
    products,
    reviews,
    savedSummary,
    paymentAlertCount,
    stock,
    extraPrep,
    schedule,
    inviteToWhatsapp,
  ] = await Promise.all([
    getActiveOrderCountsAction().catch(() => null),
    getDailyOrderMetricsAction({}).catch(() => null),
    listSoldOutProducts(session.tenantId, store.id).catch(() => null),
    getDashboardReviewSummary(session.tenantId, store.id).catch(() => null),
    aiEnabled
      ? scheduleQuery
          .then((schedule) => readSavedDailySummary(store.id, schedule, advanced))
          .catch(() => null)
      : Promise.resolve(null),
    can(Permission.VIEW_PAYMENT_SETTINGS)
      ? countOpenStorePaymentAlerts(session.tenantId, store.id).catch(() => 0)
      : Promise.resolve(0),
    can(Permission.MARK_OPTIONS_OUT_TODAY)
      ? getOptionStockSummary({ tenantId: session.tenantId, storeId: store.id }).catch(() => null)
      : Promise.resolve(null),
    can(Permission.ADD_PREP_TIME)
      ? getExtraPrepSummary({ tenantId: session.tenantId, storeId: store.id }).catch(() => null)
      : Promise.resolve(null),
    scheduleQuery,
    can(Permission.MANAGE_STORE_WHATSAPP)
      ? shouldInviteToStoreWhatsapp({
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
        }).catch(() => false)
      : Promise.resolve(false),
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

  const paymentAlertBanner =
    paymentAlertCount > 0 ? (
      <Link
        href={`/dashboard/stores/${encodeURIComponent(store.id)}/payments`}
        className="border-error/30 bg-error-light/40 mb-4 flex min-h-16 items-center gap-3 rounded-xl border p-4"
      >
        <AlertTriangle className="text-error size-5 shrink-0" aria-hidden="true" />
        <span className="text-text-primary min-w-0 flex-1 font-semibold">
          {paymentAlertCount === 1
            ? '1 pagamento online precisa da sua atenção'
            : `${paymentAlertCount} pagamentos online precisam da sua atenção`}
        </span>
        <ArrowRight className="text-text-secondary shrink-0" aria-hidden="true" />
      </Link>
    ) : null;

  return (
    <>
      {paymentAlertBanner}
      {can(Permission.CLOSE_STORE_DAY) ? (
        <Suspense fallback={null}>
          <ClosingNotice tenantId={session.tenantId} storeId={store.id} />
        </Suspense>
      ) : null}
      <MerchantOverview
        key={store.id}
        store={{
          id: store.id,
          name: store.name,
          url: getStorefrontUrl(store.slug),
          timeZone: store.timeZone,
        }}
        schedule={schedule}
        initialNow={now.toISOString()}
        authorizationScope={tenantAccessScope(session.userId, session)}
        availability={overview?.availability ?? null}
        storeStatus={
          overview
            ? {
                storeId: store.id,
                status: overview.store.status,
                configurationVersion: overview.store.configurationVersion,
                state: overview.availability.state,
                reason: panelAvailabilityReason(overview.availability, store.timeZone, now),
                canChange: overview.capabilities.changeStatus,
                canEditHours: can(Permission.EDIT_STORE_HOURS),
              }
            : null
        }
        orderCounts={orderCounts}
        dailyMetrics={dailyMetrics}
        soldOut={products}
        canMarkOutToday={can(Permission.MARK_OPTIONS_OUT_TODAY)}
        outToday={stock}
        canAddPrepTime={can(Permission.ADD_PREP_TIME)}
        extraPrep={extraPrep}
        reviews={reviews}
        canManageAvailability={can(Permission.MANAGE_PRODUCT_AVAILABILITY)}
        canOperatePos={Boolean(
          (store.entitlement?.posEnabled || session.tenantRole === 'OWNER') &&
          can(Permission.OPERATE_POS),
        )}
        canViewOrders={can(Permission.VIEW_ORDERS)}
        canViewReports={
          advanced || (session.tenantRole === 'OWNER' && can(Permission.VIEW_REPORTS))
        }
        canReply={canReply}
        aiEnabled={aiEnabled}
        savedSummary={savedSummary}
        setup={setupCard}
        inviteToWhatsapp={inviteToWhatsapp && !setupCard}
      />
    </>
  );
}
