import Link from 'next/link';
import { ArrowUpRight, LockKeyhole } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  featurePlanHint,
  minimumPlanForFeature,
  planUpgradeWhatsappHref,
} from '@/domain/entitlements/plan-upgrade';
import {
  STORE_FEATURE_DEFINITIONS,
  type StoreFeatureKey,
} from '@/domain/entitlements/store-features';
import { getSiteOffer } from '@/server/queries/site-offer';
import { getActiveStorePlanOverview } from '@/server/services/store-feature-gate';

/**
 * Tela mostrada quando a loja abre um recurso que não está no plano dela
 * (link antigo, atalho do app instalado, favorito). Substitui a tela de erro
 * genérica e o redirecionamento silencioso.
 */
export async function FeatureNotIncluded({
  feature,
  note,
}: {
  feature: StoreFeatureKey;
  /** Situação que continua valendo mesmo sem o recurso (ex.: benefícios já emitidos). */
  note?: ReactNode;
}) {
  const definition = STORE_FEATURE_DEFINITIONS[feature];
  const overview = await getActiveStorePlanOverview().catch(() => null);
  const target = minimumPlanForFeature(feature);
  const canViewPlan = overview?.canViewPlan === true;
  // Sem os preços a tela continua explicando o recurso.
  const prices = canViewPlan
    ? await getSiteOffer().then(
        (offer) => offer.prices,
        () => null,
      )
    : null;
  const currentPrice = prices && overview?.planKey ? prices[overview.planKey] : null;
  const hint = prices ? featurePlanHint(feature, currentPrice, prices) : null;
  return (
    <section
      aria-labelledby="feature-not-included-title"
      className="bg-surface shadow-card mx-auto mt-6 max-w-xl rounded-2xl p-6 text-center sm:p-8"
    >
      <span className="bg-surface-secondary text-text-secondary mx-auto flex size-12 items-center justify-center rounded-full">
        <LockKeyhole className="size-6" aria-hidden="true" />
      </span>
      <h1
        id="feature-not-included-title"
        className="font-display text-text-primary mt-4 text-2xl leading-tight font-semibold text-balance"
      >
        {definition.label} não está no plano desta loja
      </h1>
      <p className="text-text-secondary mt-2 text-sm">{definition.description}</p>
      {hint ? <p className="text-brand-700 mt-2 text-sm font-semibold">Disponível {hint}</p> : null}
      {overview && !overview.canChangePlan ? (
        <p className="text-text-secondary mt-2 text-sm">
          Só o proprietário da loja pode pedir a troca de plano.
        </p>
      ) : null}
      {note ? (
        <p
          className="bg-surface-secondary text-text-primary mt-4 rounded-lg p-3 text-sm"
          role="note"
        >
          {note}
        </p>
      ) : null}
      <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
        {overview?.canChangePlan && target ? (
          <a
            href={planUpgradeWhatsappHref({
              storeName: overview.storeName,
              targetPlan: target.key,
              featureLabel: definition.label,
            })}
            target="_blank"
            rel="noreferrer"
            className="bg-brand-600 hover:bg-brand-700 focus-visible:ring-brand-500 inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold text-white focus-visible:ring-2 focus-visible:outline-none"
          >
            Mudar para {target.label}
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        ) : null}
        {canViewPlan ? (
          <Link
            href="/dashboard/plan"
            className="border-border text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
          >
            Comparar planos
          </Link>
        ) : null}
        <Link
          href="/dashboard"
          className="border-border text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
        >
          Voltar ao início
        </Link>
      </div>
    </section>
  );
}
