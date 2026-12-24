import { redirect } from 'next/navigation';
import { ArrowUpRight, CircleCheck, CircleMinus, Clock } from 'lucide-react';

import { PageHeader } from '@/components/shared/page-header';
import {
  STORE_PLAN_MONTHLY_PRICE_CENTS,
  type SubscriptionState,
} from '@/domain/billing/subscription';
import {
  featurePlanHint,
  formatPlanPrice,
  planUpgradeWhatsappHref,
  upgradeOptions,
} from '@/domain/entitlements/plan-upgrade';
import { loadStorePageData } from '@/features/stores/page-access';
import { formatCurrency } from '@/lib/utils';
import { requirePermission } from '@/server/auth';
import { Permission } from '@/server/permissions';
import { getActiveStorePlanOverview } from '@/server/services/store-feature-gate';
import { getStoreSubscriptionOverview } from '@/server/services/store-subscription.service';

export const metadata = { title: 'Plano e recursos' };

function IncludedMark({ included, comingSoon }: { included: boolean; comingSoon?: boolean }) {
  if (included && comingSoon) {
    return (
      <span className="text-warning inline-flex shrink-0 items-center gap-1 text-xs font-semibold">
        <Clock className="size-4" aria-hidden="true" /> Em breve
      </span>
    );
  }
  return included ? (
    <span className="text-success inline-flex shrink-0 items-center gap-1 text-xs font-semibold">
      <CircleCheck className="size-4" aria-hidden="true" /> Incluído
    </span>
  ) : (
    <span className="text-text-secondary inline-flex shrink-0 items-center gap-1 text-xs font-medium">
      <CircleMinus className="size-4" aria-hidden="true" /> Não incluído
    </span>
  );
}

function formatDay(date: Date) {
  return date.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function describeSubscription(state: SubscriptionState) {
  switch (state.kind) {
    case 'TRIAL':
      return `Mês grátis até ${formatDay(state.endsAt)}. Depois disso, a loja precisa da mensalidade em dia para receber pedidos.`;
    case 'ACTIVE':
      return `Paga até ${formatDay(state.endsAt)}.`;
    case 'EXPIRED':
      return `Vencida${state.endedAt ? ` em ${formatDay(state.endedAt)}` : ''}. A loja não recebe pedidos novos até o pagamento.`;
    default:
      return '';
  }
}

export default async function StorePlanPage() {
  await loadStorePageData(() => requirePermission(Permission.VIEW_STORE_PLAN));
  const overview = await getActiveStorePlanOverview();
  if (!overview) redirect('/dashboard/stores');
  const subscription = await getStoreSubscriptionOverview(overview.tenantId, overview.storeId);

  const included = overview.features.filter((feature) => feature.included);
  const notIncluded = overview.features.filter((feature) => !feature.included);
  const currentPriceCents =
    subscription?.monthlyPriceCents ??
    (overview.planKey ? STORE_PLAN_MONTHLY_PRICE_CENTS[overview.planKey] : null);
  const upgrades = upgradeOptions(
    overview.planKey,
    notIncluded.map((feature) => feature.key),
  );

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Plano e recursos"
        backHref={`/dashboard/stores/${overview.storeId}`}
        description={`O que está liberado para ${overview.storeName} e o que outros planos acrescentam.`}
      />

      {subscription ? (
        <section className="border-border bg-surface mb-4 rounded-xl border p-5">
          <p className="text-text-secondary text-sm">Mensalidade</p>
          <p className="text-text-primary mt-1 text-lg font-semibold">
            {subscription.planLabel}: {formatCurrency(subscription.monthlyPriceCents)}/mês
          </p>
          <p className="text-text-secondary mt-1 text-sm">
            {describeSubscription(subscription.state)}
          </p>
        </section>
      ) : null}

      <section className="border-border bg-surface rounded-xl border p-5">
        <p className="text-text-secondary text-sm">Plano atual</p>
        <p className="text-text-primary mt-1 text-2xl font-bold">{overview.planLabel}</p>
        {overview.limits ? (
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-text-secondary">Imagens</dt>
              <dd className="text-text-primary font-semibold">
                até {overview.limits.maxAssetCount}
              </dd>
            </div>
            <div>
              <dt className="text-text-secondary">Armazenamento</dt>
              <dd className="text-text-primary font-semibold">
                {overview.limits.maxAssetStorageMb} MB
              </dd>
            </div>
            <div>
              <dt className="text-text-secondary">Banners</dt>
              <dd className="text-text-primary font-semibold">até {overview.limits.maxBanners}</dd>
            </div>
          </dl>
        ) : null}
      </section>

      {upgrades.length > 0 ? (
        <section className="border-brand-200 bg-brand-50 mt-4 rounded-xl border p-5">
          <h2 className="text-text-primary text-base font-semibold">Mudar de plano</h2>
          <p className="text-text-secondary mt-1 text-sm">
            O botão abre o WhatsApp do suporte PedidoLocal com o pedido de troca já escrito.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {upgrades.map((plan) => (
              <a
                key={plan.key}
                href={planUpgradeWhatsappHref({
                  storeName: overview.storeName,
                  targetPlan: plan.key,
                })}
                target="_blank"
                rel="noreferrer"
                className="bg-brand-600 hover:bg-brand-700 focus-visible:ring-brand-500 inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold text-white focus-visible:ring-2 focus-visible:outline-none"
              >
                Mudar para {plan.label} · {formatPlanPrice(plan.monthlyPriceCents)}/mês
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </a>
            ))}
          </div>
        </section>
      ) : null}

      <section className="border-border bg-surface mt-4 rounded-xl border p-5">
        <h2 className="text-text-primary text-base font-semibold">Em todos os planos</h2>
        <ul className="mt-3 space-y-2">
          {overview.alwaysIncluded.map((item) => (
            <li key={item} className="text-text-primary flex items-center gap-2 text-sm">
              <CircleCheck className="text-success size-4 shrink-0" aria-hidden="true" />
              {item}
            </li>
          ))}
        </ul>
      </section>

      {[
        { title: 'Recursos do seu plano', items: included },
        { title: 'Disponíveis em outros planos', items: notIncluded },
      ]
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <details key={group.title} className="border-border bg-surface mt-4 rounded-xl border">
            <summary className="text-text-primary cursor-pointer p-5 text-base font-semibold">
              {group.title}
            </summary>
            <ul className="divide-border mt-2 divide-y">
              {group.items.map((feature) => (
                <li key={feature.key} className="flex items-start justify-between gap-4 px-5 py-3">
                  <span className="min-w-0">
                    <span className="text-text-primary block text-sm font-medium">
                      {feature.label}
                    </span>
                    <span className="text-text-secondary mt-0.5 block text-sm">
                      {feature.included && feature.comingSoonOnPlatform
                        ? 'Já faz parte do seu plano e será liberado assim que a integração estiver pronta na plataforma.'
                        : feature.description}
                    </span>
                    {!feature.included ? (
                      <span className="text-brand-700 mt-1 block text-xs font-semibold">
                        {featurePlanHint(feature.key, currentPriceCents)}
                      </span>
                    ) : null}
                  </span>
                  <IncludedMark
                    included={feature.included}
                    comingSoon={feature.comingSoonOnPlatform}
                  />
                </li>
              ))}
            </ul>
          </details>
        ))}

      {overview.branding.length > 0 ? (
        <details className="border-border bg-surface mt-4 rounded-xl border">
          <summary className="text-text-primary cursor-pointer p-5 text-base font-semibold">
            Marca e cardápio
          </summary>
          <ul className="divide-border mt-2 divide-y">
            {overview.branding.map((item) => (
              <li
                key={item.label}
                className="text-text-primary flex items-center justify-between gap-4 px-5 py-3 text-sm"
              >
                {item.label}
                <IncludedMark included={item.included} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
