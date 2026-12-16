import Link from 'next/link';
import { ArrowRight, ExternalLink, Gift, ListChecks, UserRoundSearch } from 'lucide-react';
import { redirect } from 'next/navigation';

import { StoreWelcome } from '@/features/stores/components/store-welcome';
import { DashboardOverview } from '@/components/dashboard/dashboard-overview';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import {
  getActiveOrderCountsAction,
  getDailyOrderMetricsAction,
} from '@/features/orders/query-actions';
import { StoreShareCard } from '@/features/stores/components/store-share-card';
import { buildSetupSteps, setupAssistantHref } from '@/features/stores/setup-steps';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import { getStoreLocalDate } from '@/lib/time/store-time';
import { getActiveStoreContext } from '@/server/services/store-context.service';
import { getStoreOverview } from '@/server/services/store-settings.service';
import { getCustomerRelationshipHomeInsights } from '@/server/services/customer-relationship.service';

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

  const localDate = getStoreLocalDate(new Date(), activeStore.store.timeZone);
  const [overview, ordersResult, metricsResult, relationshipInsights] = await Promise.all([
    getStoreOverview(activeStore.store.id),
    getActiveOrderCountsAction(),
    getDailyOrderMetricsAction({ localDate }),
    getCustomerRelationshipHomeInsights(),
  ]);
  const store = overview.store;
  const setup = buildSetupSteps({
    storeId: store.id,
    issueCodes: overview.readiness.issues.map((issue) => issue.code),
    blockerCodes: overview.readiness.blockers.map((issue) => issue.code),
    isReady: overview.readiness.isReady,
    storeOpen: store.status === 'OPEN',
  });

  const firstVisit = (await searchParams)['boas-vindas'] === '1';
  const guide =
    overview.capabilities.changeStatus &&
    (firstVisit || (!overview.readiness.isReady && store.status !== 'OPEN'));
  return (
    <div>
      {guide ? (
        <StoreWelcome
          name={store.name}
          storeId={store.id}
          setup={setup}
          firstVisit={firstVisit}
          firstName={activeStore.session.name?.trim().split(/\s+/)[0]}
          categories={overview.summary.categoryCount}
          products={overview.summary.productCount}
        />
      ) : (
        <PageHeader
          title="Visão geral"
          description="Acompanhe a operação e mantenha o estabelecimento pronto para receber pedidos."
          actions={
            <Button asChild variant="outline" className="hidden sm:inline-flex">
              <Link href={`/${store.slug}`} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden="true" /> Ver cardápio
              </Link>
            </Button>
          }
        />
      )}
      {!guide && setup.next && overview.capabilities.changeStatus ? (
        <Link
          href={setupAssistantHref(store.id)}
          className="border-brand-200 bg-brand-50 hover:bg-brand-100 mb-6 flex min-h-20 items-center gap-3 rounded-xl border p-4 transition-colors sm:p-5"
        >
          <span className="bg-brand-600 rounded-lg p-2 text-white">
            <ListChecks className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="text-brand-800 block font-semibold">
              {setup.completed === 0
                ? 'Vamos deixar sua loja pronta para vender'
                : `Continue a configuração · ${setup.completed} de ${setup.total}`}
            </span>
            <span className="text-brand-800/80 mt-0.5 block text-sm">
              Próximo passo: {setup.next.title}
            </span>
          </span>
          <ArrowRight className="text-brand-700 shrink-0" aria-hidden="true" />
        </Link>
      ) : null}
      <DashboardOverview
        hideSetup={guide}
        store={{ id: store.id, name: store.name, slug: store.slug }}
        summary={overview.summary}
        readiness={overview.readiness}
        availability={overview.availability}
        orderCounts={ordersResult.success ? ordersResult.data : undefined}
        dailyMetrics={metricsResult.success ? metricsResult.data : undefined}
      />
      {relationshipInsights &&
      (relationshipInsights.attention > 0 || relationshipInsights.nearReward > 0) ? (
        <section
          className="border-border bg-surface mt-5 divide-y rounded-xl border sm:mt-6"
          aria-labelledby="customer-insights-title"
        >
          <h2 id="customer-insights-title" className="px-4 pt-4 pb-3 font-bold">
            Para cuidar hoje
          </h2>
          {relationshipInsights.attention > 0 ? (
            <Link
              href="/dashboard/customers?sort=ATTENTION"
              className="hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-16 items-center gap-3 px-4 py-3 focus-visible:ring-2 focus-visible:outline-none"
            >
              <UserRoundSearch className="text-brand-600 size-5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-sm">
                <strong className="block font-semibold">
                  {relationshipInsights.attention}{' '}
                  {relationshipInsights.attention === 1 ? 'cliente está' : 'clientes estão'} há mais
                  tempo sem voltar
                </strong>
                <span className="text-text-secondary">Ver quem precisa de atenção</span>
              </span>
            </Link>
          ) : null}
          {relationshipInsights.nearReward > 0 ? (
            <Link
              href="/dashboard/loyalty"
              className="hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-16 items-center gap-3 px-4 py-3 focus-visible:ring-2 focus-visible:outline-none"
            >
              <Gift className="text-brand-600 size-5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-sm">
                <strong className="block font-semibold">
                  {relationshipInsights.nearReward}{' '}
                  {relationshipInsights.nearReward === 1 ? 'cliente está' : 'clientes estão'} a um
                  pedido de ganhar um benefício
                </strong>
                <span className="text-text-secondary">Ver fidelidade</span>
              </span>
            </Link>
          ) : null}
        </section>
      ) : null}
      {!guide && (
        <StoreShareCard
          className="mt-6"
          storeName={store.name}
          storeUrl={getStorefrontUrl(store.slug)}
        />
      )}
    </div>
  );
}
