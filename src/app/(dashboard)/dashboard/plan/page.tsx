import { redirect } from 'next/navigation';
import { ArrowUpRight, CircleCheck, CircleMinus, Clock } from 'lucide-react';

import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { PageHeader } from '@/components/shared/page-header';
import { formatPlanPrice } from '@/domain/billing/site-offer';
import {
  featurePlanHint,
  minimumPlanForFeature,
  planUpgradeWhatsappHref,
  upgradeOptions,
} from '@/domain/entitlements/plan-upgrade';
import { OwnerBillingSections } from '@/features/billing/components/owner-billing';
import { loadStorePageData } from '@/features/stores/page-access';
import { requirePermission } from '@/server/auth';
import { Permission } from '@/server/permissions';
import { getSiteOffer } from '@/server/queries/site-offer';
import { getOwnerBilling } from '@/server/services/owner-billing.service';
import { getActiveStorePlanOverview } from '@/server/services/store-feature-gate';

export const metadata = { title: 'Plano e cobrança' };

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

export default async function StorePlanPage() {
  await loadStorePageData(() => requirePermission(Permission.VIEW_STORE_PLAN));
  const overview = await getActiveStorePlanOverview();
  if (!overview) redirect('/dashboard/stores');
  // Só o proprietário vê cobrança e valores; o gerente vê os recursos.
  const billing = overview.canChangePlan ? await getOwnerBilling(overview.storeId) : null;
  const prices = billing ? (await getSiteOffer()).prices : null;
  const exempt = billing?.situation === 'EXEMPT';

  const included = overview.features.filter((feature) => feature.included);
  const notIncluded = overview.features.filter((feature) => !feature.included);
  // Quem tem mensalidade compara com o que paga, inclusive valor combinado.
  const planPriceCents = prices && overview.planKey ? prices[overview.planKey] : null;
  const currentPriceCents = exempt ? planPriceCents : (billing?.priceCents ?? planPriceCents);
  const upgrades = upgradeOptions(
    overview.planKey,
    notIncluded.map((feature) => feature.key),
  );

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={billing ? 'Plano e cobrança' : 'Plano e recursos'}
        backHref={`/dashboard/stores/${overview.storeId}`}
        description={
          billing ? overview.storeName : `O que está liberado para ${overview.storeName}.`
        }
      />

      {billing ? (
        <>
          <OwnerBillingSections billing={billing} />
          <h2 className="text-text-primary mt-8 mb-3 text-base font-semibold">Recursos da loja</h2>
        </>
      ) : null}

      <section className="border-border bg-surface rounded-xl border p-5">
        <p className="text-text-secondary text-sm">
          {billing && !exempt ? 'Recursos liberados' : 'Plano atual'}
        </p>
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

      {billing && upgrades.length > 0 ? (
        <section className="border-brand-200 bg-brand-50 mt-4 rounded-xl border p-5">
          <h2 className="text-text-primary text-base font-semibold">Mudar de plano</h2>
          <p className="text-text-secondary mt-1 text-sm">
            O botão abre o WhatsApp do suporte {MERCHANT_BRAND_NAME} com o pedido de troca já
            escrito.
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
                className="border-border bg-surface text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-600 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-2 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
              >
                Mudar para {plan.label}
                {prices ? ` · ${formatPlanPrice(prices[plan.key])}/mês` : ''}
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
                        {prices
                          ? featurePlanHint(feature.key, currentPriceCents, prices)
                          : `no ${minimumPlanForFeature(feature.key)?.label ?? 'plano personalizado'}`}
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
