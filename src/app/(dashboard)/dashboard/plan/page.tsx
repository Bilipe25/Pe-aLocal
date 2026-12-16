import { redirect } from 'next/navigation';
import { CircleCheck, CircleMinus, Clock } from 'lucide-react';

import { PageHeader } from '@/components/shared/page-header';
import type { SubscriptionState } from '@/domain/billing/subscription';
import { formatCurrency } from '@/lib/utils';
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
  const overview = await getActiveStorePlanOverview();
  if (!overview) redirect('/dashboard/stores');
  const subscription = await getStoreSubscriptionOverview(overview.tenantId, overview.storeId);

  const included = overview.features.filter((feature) => feature.included);
  const notIncluded = overview.features.filter((feature) => !feature.included);

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Plano e recursos"
        description={`O que está liberado para ${overview.storeName}. Para mudar de plano, fale com o suporte PedidoLocal.`}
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
          <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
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
          <section key={group.title} className="border-border bg-surface mt-4 rounded-xl border">
            <h2 className="text-text-primary px-5 pt-5 text-base font-semibold">{group.title}</h2>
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
                  </span>
                  <IncludedMark
                    included={feature.included}
                    comingSoon={feature.comingSoonOnPlatform}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}

      {overview.branding.length > 0 ? (
        <section className="border-border bg-surface mt-4 rounded-xl border">
          <h2 className="text-text-primary px-5 pt-5 text-base font-semibold">Marca e cardápio</h2>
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
        </section>
      ) : null}
    </div>
  );
}
