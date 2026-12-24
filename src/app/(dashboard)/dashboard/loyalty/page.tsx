import { CircleCheck, Clock3, Gift, Sparkles, UsersRound } from 'lucide-react';

import { PageHeader } from '@/components/shared/page-header';
import { LoyaltyProgramForm } from '@/features/loyalty/components/loyalty-program-form';
import { loadStorePageData } from '@/features/stores/page-access';
import { requirePermission } from '@/server/auth';
import { Permission } from '@/server/permissions';
import {
  getLoyaltyDashboard,
  getOutstandingLoyaltyRewardsSummary,
} from '@/server/services/loyalty.service';
import { getActiveStoreContext } from '@/server/services/store-context.service';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { isActiveStoreFeatureIncluded } from '@/server/services/store-feature-gate';

export const metadata = { title: 'Fidelidade' };

/** Benefícios já emitidos continuam valendo depois que a Fidelidade sai do plano. */
async function outstandingRewardsNote() {
  const context = await getActiveStoreContext();
  if (!context) return null;
  const summary = await getOutstandingLoyaltyRewardsSummary(
    context.session.tenantId,
    context.store.id,
  );
  if (summary.count === 0) return null;
  const plural = summary.count === 1 ? 'benefício ainda vale' : 'benefícios ainda valem';
  const until =
    summary.withoutExpiry > 0
      ? 'até serem usados (há benefício sem prazo de validade)'
      : summary.lastExpiresAt
        ? `até serem usados ou vencerem; o último vence em ${summary.lastExpiresAt.toLocaleDateString('pt-BR', { timeZone: context.store.timeZone ?? 'America/Sao_Paulo' })}`
        : 'até serem usados';
  return `${summary.count} ${plural} para os clientes, ${until}. Eles podem usar no checkout normalmente.`;
}

export default async function LoyaltyPage() {
  await loadStorePageData(() => requirePermission(Permission.VIEW_LOYALTY));
  if (!(await isActiveStoreFeatureIncluded('loyalty'))) {
    return <FeatureNotIncluded feature="loyalty" note={await outstandingRewardsNote()} />;
  }
  const result = await getLoyaltyDashboard();
  const metrics = [
    { label: 'Clientes participando', value: result.metrics.participating, icon: UsersRound },
    { label: 'Benefícios conquistados', value: result.metrics.earned, icon: Sparkles },
    { label: 'Benefícios usados', value: result.metrics.used, icon: Gift },
    { label: 'Benefícios disponíveis', value: result.metrics.available, icon: CircleCheck },
    { label: 'Benefícios expirados', value: result.metrics.expired, icon: Clock3 },
  ];
  return (
    <div>
      <PageHeader
        title="Fidelidade"
        description={`Faça o cliente voltar a ${result.store.name}.`}
      />
      <LoyaltyProgramForm
        initial={result.program}
        canEdit={result.canEdit}
        advancedEnabled={result.advancedEnabled}
        products={result.products}
      />
      <section
        className="border-border bg-surface mt-8 rounded-xl border p-4 sm:p-6"
        aria-labelledby="loyalty-results-title"
      >
        <div className="max-w-2xl">
          <h2 id="loyalty-results-title" className="font-bold">
            Resultados da fidelidade
          </h2>
          <p className="text-text-secondary mt-1 text-sm">
            Acompanhe adesão, benefícios e o valor já concedido aos clientes.
          </p>
        </div>
        <dl className="border-border mt-5 grid grid-cols-2 border-y sm:grid-cols-3 lg:grid-cols-5">
          {metrics.map((metric) => (
            <div key={metric.label} className="min-w-0 px-3 py-4 first:pl-0 lg:last:pr-0">
              <dt className="text-text-secondary flex items-center gap-2 text-sm">
                <metric.icon className="text-brand-600 size-4 shrink-0" aria-hidden="true" />
                <span>{metric.label}</span>
              </dt>
              <dd className="mt-2 text-2xl font-semibold tracking-[-0.02em]">{metric.value}</dd>
            </div>
          ))}
        </dl>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-text-secondary">Pedidos com benefício</dt>
            <dd className="mt-1 text-xl font-semibold tracking-[-0.02em]">
              {result.metrics.ordersUsing}
            </dd>
          </div>
          <div>
            <dt className="text-text-secondary">Valor concedido</dt>
            <dd className="mt-1 text-xl font-semibold tracking-[-0.02em]">
              {(result.metrics.benefitValueUsed / 100).toLocaleString('pt-BR', {
                style: 'currency',
                currency: 'BRL',
              })}
            </dd>
          </div>
        </dl>
        {result.advancedEnabled ? (
          <p className="text-text-secondary mt-4 text-sm">
            Resgates por tipo: desconto em reais {result.metrics.usedByType.FIXED_DISCOUNT ?? 0} ·
            percentual {result.metrics.usedByType.PERCENT_DISCOUNT ?? 0} · produto grátis{' '}
            {result.metrics.usedByType.FREE_PRODUCT ?? 0}
          </p>
        ) : null}
      </section>
    </div>
  );
}
