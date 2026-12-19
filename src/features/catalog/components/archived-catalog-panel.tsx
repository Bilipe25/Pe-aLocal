'use client';

import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import type { ComponentProps, ReactNode } from 'react';
import { Archive, FolderOpen, Package, RotateCcw } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { restoreCategoryAction, restoreProductAction } from '@/features/catalog/actions';
import { formatCurrency } from '@/lib/utils';

function relativeTime(date: Date | null): string {
  if (!date) return '';
  const diffMs = Date.now() - new Date(date).getTime();
  const diffSec = Math.round(diffMs / 1000);
  const diffMin = Math.round(diffSec / 60);
  const diffHr = Math.round(diffMin / 60);
  const diffDay = Math.round(diffHr / 24);
  const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
  if (diffSec < 60) return rtf.format(-diffSec, 'second');
  if (diffMin < 60) return rtf.format(-diffMin, 'minute');
  if (diffHr < 24) return rtf.format(-diffHr, 'hour');
  return rtf.format(-diffDay, 'day');
}

interface ArchivedCategory {
  id: string;
  name: string;
  description: string | null;
  archivedAt: Date | null;
  archiveReason: string | null;
  _count: { products: number };
}

interface ArchivedProduct {
  id: string;
  name: string;
  basePrice: number;
  archivedAt: Date | null;
  archiveReason: string | null;
  category: { id: string; name: string } | null;
}

interface ArchivedCatalogPanelProps {
  categories: ArchivedCategory[];
  products: ArchivedProduct[];
}

export function ArchivedCatalogPanel({ categories, products }: ArchivedCatalogPanelProps) {
  const router = useRouter();
  const hasItems = categories.length > 0 || products.length > 0;

  async function handleRestoreCategory(id: string): Promise<boolean> {
    const result = await restoreCategoryAction(id);
    if (result.success) {
      toast.success('Categoria restaurada! Ela voltou ao catálogo como inativa para revisão.');
      router.refresh();
      return true;
    } else {
      toast.error(result.error.message);
      return false;
    }
  }

  async function handleRestoreProduct(id: string): Promise<boolean> {
    const result = await restoreProductAction(id);
    if (result.success) {
      toast.success('Produto restaurado! Ele voltou ao catálogo como indisponível para revisão.');
      router.refresh();
      return true;
    } else {
      toast.error(result.error.message);
      return false;
    }
  }

  if (!hasItems) {
    return (
      <div className="border-border bg-surface flex max-w-[68.75rem] flex-col items-center gap-2 rounded-[0.875rem] border px-6 py-14 text-center">
        <span className="bg-surface-tertiary text-text-secondary flex size-12 items-center justify-center rounded-full">
          <Archive className="size-6" aria-hidden="true" />
        </span>
        <p className="text-text-primary text-[0.9375rem] font-semibold">Nada arquivado</p>
        <p className="text-text-secondary max-w-xs text-[0.8125rem]">
          Quando você arquivar uma categoria ou um produto, ele fica guardado aqui para restaurar
          depois.
        </p>
      </div>
    );
  }

  return (
    <div className="flex max-w-[68.75rem] flex-col gap-5 xl:gap-6">
      {categories.length > 0 ? (
        <ArchivedSection title="Categorias" count={categories.length}>
          {categories.map((category) => (
            <ArchivedRow
              key={category.id}
              icon={<FolderOpen className="size-[1.125rem]" aria-hidden="true" />}
              name={category.name}
              meta={[
                category._count.products === 1
                  ? '1 produto'
                  : `${category._count.products} produtos`,
                category.archivedAt ? `arquivada ${relativeTime(category.archivedAt)}` : null,
              ]}
              reason={category.archiveReason}
              restore={
                <ConfirmDialog
                  title={`Restaurar "${category.name}"?`}
                  description="A categoria voltará ao catálogo como inativa. Verifique e ative quando estiver pronta."
                  confirmLabel="Restaurar categoria"
                  onConfirm={() => handleRestoreCategory(category.id)}
                  trigger={<RestoreButton label={`Restaurar categoria ${category.name}`} />}
                />
              }
            />
          ))}
        </ArchivedSection>
      ) : null}

      {products.length > 0 ? (
        <ArchivedSection title="Produtos" count={products.length}>
          {products.map((product) => (
            <ArchivedRow
              key={product.id}
              icon={<Package className="size-[1.125rem]" aria-hidden="true" />}
              name={product.name}
              meta={[
                formatCurrency(product.basePrice),
                product.category ? `em ${product.category.name}` : null,
                product.archivedAt ? `arquivado ${relativeTime(product.archivedAt)}` : null,
              ]}
              reason={product.archiveReason}
              restore={
                <ConfirmDialog
                  title={`Restaurar "${product.name}"?`}
                  description="O produto voltará ao catálogo como indisponível. Configure e ative quando estiver pronto."
                  confirmLabel="Restaurar produto"
                  onConfirm={() => handleRestoreProduct(product.id)}
                  trigger={<RestoreButton label={`Restaurar produto ${product.name}`} />}
                />
              }
            />
          ))}
        </ArchivedSection>
      ) : null}
    </div>
  );
}

function ArchivedSection({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="text-text-secondary text-sm font-bold xl:text-[0.9375rem]">
        {title} <span className="font-semibold">· {count}</span>
      </h2>
      <ul className="border-border bg-surface rounded-[0.875rem] border">{children}</ul>
    </section>
  );
}

function ArchivedRow({
  icon,
  name,
  meta,
  reason,
  restore,
}: {
  icon: ReactNode;
  name: string;
  meta: Array<string | null>;
  reason: string | null;
  restore: ReactNode;
}) {
  return (
    <li className="flex min-h-[3.75rem] items-center gap-3 py-2 pr-1.5 pl-3.5 [&+&]:border-t [&+&]:border-[rgb(28_25_21/0.07)]! dark:[&+&]:border-white/[0.07]!">
      <span className="bg-surface-tertiary text-text-secondary flex size-9 shrink-0 items-center justify-center rounded-[0.625rem]">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-text-primary block truncate text-[0.9375rem] font-semibold">
          {name}
        </span>
        <span className="text-text-secondary block text-[0.8125rem]">
          {meta.filter(Boolean).join(' · ')}
        </span>
        {reason ? (
          <span className="text-text-muted block truncate text-[0.8125rem] italic">
            &ldquo;{reason}&rdquo;
          </span>
        ) : null}
      </span>
      {restore}
    </li>
  );
}

function RestoreButton({ label, ...props }: { label: string } & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-label={label}
      className="text-brand-700 hover:bg-brand-50 focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[0.625rem] px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
      {...props}
    >
      <RotateCcw className="size-4" aria-hidden="true" />
      Restaurar
    </button>
  );
}
