import { ArrowRight, Check, Circle } from 'lucide-react';
import Link from 'next/link';

import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { StoreShareCard } from '@/features/stores/components/store-share-card';
import { loadStorePageData } from '@/features/stores/page-access';
import { buildSetupSteps } from '@/features/stores/setup-steps';
import { getStorefrontUrl } from '@/lib/storefront/urls';
import { cn } from '@/lib/utils';
import { getStoreOverview } from '@/server/services/store-settings.service';

export const metadata = { title: 'Configurar a loja' };

export default async function StoreSetupPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { store, readiness } = await loadStorePageData(() => getStoreOverview(storeId));
  const { steps, completed, total, next } = buildSetupSteps({
    storeId: store.id,
    issueCodes: readiness.issues.map((issue) => issue.code),
    isReady: readiness.isReady,
    storeOpen: store.status === 'OPEN',
  });
  const percent = Math.round((completed / total) * 100);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Configurar a loja"
        description="Siga os passos na ordem. Você pode parar e continuar depois: o progresso fica salvo."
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
          <Button asChild className="mt-4 w-full sm:w-auto">
            <Link href={next.href}>
              Continuar: {next.title} <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <p className="text-text-secondary mt-3 text-sm">
            Sua loja está recebendo pedidos. Agora é divulgar o link.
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

      <StoreShareCard
        className="mt-6"
        storeName={store.name}
        storeUrl={getStorefrontUrl(store.slug)}
      />
    </div>
  );
}
