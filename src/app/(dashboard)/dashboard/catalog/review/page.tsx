import Link from 'next/link';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';

import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { AiBatchDescriptions } from '@/features/ai/components/ai-batch-descriptions';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { isAiAvailable } from '@/server/services/ai-assistant.service';
import { getCatalogReview } from '@/server/services/catalog-review.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = { title: 'Revisão do cardápio' };

const VISIBLE_ITEMS = 12;

export default async function CatalogReviewPage() {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_CATALOG);
  const review = await getCatalogReview(session.tenantId, store.id);
  const canManage = hasTenantPermission(session.tenantRole, Permission.MANAGE_CATALOG);
  const missingDescriptions =
    review.issues.find((issue) => issue.id === 'NO_DESCRIPTION')?.items.length ?? 0;
  const aiEnabled = canManage && isAiAvailable();
  const showAiDescriptions = aiEnabled && missingDescriptions > 0;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Revisão do cardápio"
        description="O que ajustar para o cardápio vender mais: fotos, descrições, nomes e categorias."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/dashboard/catalog">
              <ArrowLeft aria-hidden="true" /> Catálogo
            </Link>
          </Button>
        }
      />

      <section className="border-border bg-surface mb-5 rounded-xl border p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-bold">Produtos completos</h2>
          <p className="text-text-secondary text-sm">
            {review.productCount} {review.productCount === 1 ? 'produto' : 'produtos'} no cardápio
          </p>
        </div>
        <div
          className="bg-surface-secondary mt-3 h-2.5 overflow-hidden rounded-full"
          role="progressbar"
          aria-valuenow={review.completePercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Produtos com foto e descrição"
        >
          <div className="bg-brand-600 h-full" style={{ width: `${review.completePercent}%` }} />
        </div>
        <p className="text-text-secondary mt-2 text-sm">
          <strong className="text-text-primary">{review.completePercent}%</strong> dos produtos têm
          foto e descrição.
        </p>
      </section>

      {/* Destino de "IA → Escrever descrições" no Catálogo. */}
      {showAiDescriptions ? (
        <div id="descricoes-ia" className="mb-5 scroll-mt-24">
          <AiBatchDescriptions missing={missingDescriptions} />
        </div>
      ) : aiEnabled && review.productCount > 0 ? (
        <p
          id="descricoes-ia"
          className="border-border bg-surface text-text-secondary mb-5 flex scroll-mt-24 items-center gap-2 rounded-xl border p-4 text-sm"
        >
          <CheckCircle2 className="text-success size-5 shrink-0" aria-hidden="true" />
          Todos os produtos já têm descrição. Para reescrever uma, abra o produto e use a IA no
          campo de descrição.
        </p>
      ) : null}

      {review.issues.length === 0 ? (
        <p className="border-border bg-surface flex items-center gap-2 rounded-xl border p-4 text-sm">
          <CheckCircle2 className="text-success size-5" aria-hidden="true" />
          Tudo certo por aqui: nenhum ajuste pendente no cardápio.
        </p>
      ) : (
        <ul className="space-y-3">
          {review.issues.map((issue) => (
            <li key={issue.id} className="border-border bg-surface rounded-xl border p-4">
              <h2 className="flex items-center gap-2 font-semibold">
                {issue.title}
                <span className="bg-surface-secondary text-text-secondary rounded-full px-2 py-0.5 text-xs">
                  {issue.items.length}
                </span>
              </h2>
              <p className="text-text-secondary mt-1 text-sm">{issue.tip}</p>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {issue.items.slice(0, VISIBLE_ITEMS).map((item) => (
                  <li key={`${issue.id}-${item.id}`}>
                    {canManage ? (
                      <Link
                        href={
                          item.kind === 'product'
                            ? `/dashboard/catalog/products/${item.id}/edit`
                            : `/dashboard/catalog/categories/${item.id}/edit`
                        }
                        className="border-border hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex min-h-9 items-center rounded-full border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
                      >
                        {item.name}
                      </Link>
                    ) : (
                      <span className="border-border inline-flex min-h-9 items-center rounded-full border px-3 text-sm">
                        {item.name}
                      </span>
                    )}
                  </li>
                ))}
                {issue.items.length > VISIBLE_ITEMS ? (
                  <li className="text-text-secondary inline-flex min-h-9 items-center px-2 text-sm">
                    e mais {issue.items.length - VISIBLE_ITEMS}
                  </li>
                ) : null}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
