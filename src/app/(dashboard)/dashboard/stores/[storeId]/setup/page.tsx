import { ArrowRight, Check, Circle } from 'lucide-react';
import Link from 'next/link';

import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { StoreShareCard } from '@/features/stores/components/store-share-card';
import { loadStorePageData } from '@/features/stores/page-access';
import { buildSetupSteps } from '@/features/stores/setup-steps';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import { cn } from '@/lib/utils';
import { OrderSimulation } from '@/components/shared/order-simulation';
import { getSetupSample, getStoreOverview } from '@/server/services/store-settings.service';

export const metadata = { title: 'Configurar a loja' };

export default async function StoreSetupPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const [{ store, readiness }, sample] = await loadStorePageData(() =>
    Promise.all([getStoreOverview(storeId), getSetupSample(storeId)]),
  );
  const { steps, completed, total, next } = buildSetupSteps({
    storeId: store.id,
    issueCodes: readiness.issues.map((issue) => issue.code),
    blockerCodes: readiness.blockers.map((issue) => issue.code),
    isReady: readiness.isReady,
    storeOpen: store.status === 'OPEN',
  });
  const percent = Math.round((completed / total) * 100);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Configurar a loja"
        description="Salve cada etapa e volte quando quiser. As sugestões opcionais podem esperar."
        backHref={`/dashboard/stores/${store.id}`}
      />

      <section className="border-border bg-surface mb-6 rounded-xl border p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-text-primary font-semibold">
            {next ? `${completed} de ${total} passos concluídos` : 'Tudo pronto!'}
          </p>
          <p className="text-text-secondary text-sm tabular-nums">{percent}%</p>
        </div>
        <div
          className="bg-surface-secondary mt-3 h-2 overflow-hidden rounded-full"
          role="progressbar"
          aria-label="Progresso da configuração"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={completed}
        >
          <div className="bg-brand-600 h-full rounded-full" style={{ width: `${percent}%` }} />
        </div>
        {next ? (
          <Button
            asChild
            className="mt-4 h-auto min-h-12 w-full text-center whitespace-normal sm:w-auto"
          >
            <Link href={next.href}>
              {next.optional ? 'Sugestão' : 'Continuar'} · {next.title}{' '}
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <p className="text-text-secondary mt-3 text-sm">
            Configuração concluída. Confira os horários e compartilhe o cardápio.
          </p>
        )}
      </section>

      <ol className="divide-border border-border bg-surface divide-y overflow-hidden rounded-xl border">
        {steps.map((step, index) => {
          const isNext = next?.key === step.key;
          return (
            <li key={step.key}>
              <Link
                href={step.href}
                aria-current={isNext ? 'step' : undefined}
                className={cn(
                  'hover:bg-surface-secondary flex min-h-18 items-center gap-3 p-4 transition-colors sm:px-5',
                  isNext && 'bg-brand-50',
                )}
              >
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                    step.done
                      ? 'bg-success-light text-success'
                      : isNext
                        ? 'bg-brand-600 text-white'
                        : 'bg-surface-secondary text-text-secondary',
                  )}
                  aria-hidden="true"
                >
                  {step.done ? <Check className="h-4 w-4" /> : index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="text-text-primary font-semibold">
                    {step.title}
                    {step.optional && !step.done ? (
                      <span className="text-text-muted ml-2 text-xs font-normal">opcional</span>
                    ) : null}
                  </span>
                  <span className="text-text-secondary mt-0.5 block text-sm">
                    {step.description}
                  </span>
                </span>
                <span className="sr-only">{step.done ? 'Concluído' : 'Pendente'}</span>
                {step.done ? (
                  <Check className="text-success h-5 w-5 shrink-0" aria-hidden="true" />
                ) : (
                  <Circle className="text-text-muted h-5 w-5 shrink-0" aria-hidden="true" />
                )}
              </Link>
            </li>
          );
        })}
      </ol>

      {sample && (
        <section id="simulacao" className="mt-5 scroll-mt-24 rounded-2xl bg-[#f4e9d8] p-4 sm:p-7">
          <h2 className="font-display text-center text-2xl font-bold">
            Ensaie seu primeiro pedido
          </h2>
          <p className="text-text-secondary mx-auto mt-2 mb-5 max-w-md text-center text-sm">
            Veja como um item do seu cardápio chega ao balcão. Usamos o preço base, sem adicionais
            ou descontos. O estoque e as vendas ficam intactos.
          </p>
          <OrderSimulation
            shop={store.name}
            dish={{ name: sample.name, cents: sample.basePrice }}
          />
        </section>
      )}
      <StoreShareCard
        className="mt-6"
        storeName={store.name}
        storeUrl={getStorefrontUrl(store.slug)}
      />
    </div>
  );
}
