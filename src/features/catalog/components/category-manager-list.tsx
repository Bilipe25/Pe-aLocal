'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpDown, Check, ChevronRight, LayoutGrid, Plus } from 'lucide-react';

import { tenantStoreAssetUrl } from '@/features/assets/urls';
import { CatalogOrderControls } from '@/features/catalog/components/catalog-order-controls';
import { CatalogSortableList } from '@/features/catalog/components/catalog-sortable-list';
import { categoryHref } from '@/features/catalog/components/category-actions';
import { describeCategorySchedule, type CategoryWeekday } from '@/domain/catalog/category-schedule';
import { cn } from '@/lib/utils';

export interface ManagedCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  imageAssetId: string | null;
  availableWeekdays?: CategoryWeekday[];
  availableStartMinute?: number | null;
  availableEndMinuteExclusive?: number | null;
  _count: { products: number };
}

const ALWAYS = 'Sempre que a loja está aberta';
const divider = 'border-t border-[rgb(28_25_21/0.07)]! dark:border-white/[0.07]!';
const card = 'border-border bg-surface overflow-hidden rounded-[0.875rem] border';
const tableColumns = 'xl:grid-cols-[minmax(0,1.6fr)_7.5rem_9.375rem_minmax(0,1.3fr)_3rem]';
const primaryClass =
  'bg-brand-500 hover:bg-brand-600 focus-visible:ring-brand-500 inline-flex h-12 items-center justify-center gap-2 rounded-[0.625rem] pr-[1.125rem] pl-3.5 text-[0.9375rem] font-semibold text-white focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none xl:h-11';

function productsLabel(count: number) {
  return count === 1 ? '1 produto' : `${count} produtos`;
}

function VisibilityTag({ isActive }: { isActive: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center rounded-full px-2 text-xs font-semibold',
        isActive ? 'bg-success-light text-success' : 'bg-surface-tertiary text-text-secondary',
      )}
    >
      {isActive ? 'Visível' : 'Oculta'}
    </span>
  );
}

function CategoryThumb({ category }: { category: ManagedCategory }) {
  return (
    <span className="bg-surface-tertiary text-text-muted flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-[0.625rem] xl:size-11">
      {category.imageAssetId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={tenantStoreAssetUrl(category.imageAssetId, 96)}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        <LayoutGrid className="size-5" aria-hidden="true" />
      )}
    </span>
  );
}

/**
 * Página Categorias: a lista é a ordem do cardápio. Tocar abre a categoria;
 * "Organizar" troca as linhas por alça e setas, que salvam na hora.
 */
export function CategoryManagerList({
  categories,
  canManageCatalog,
  canReorderCatalog,
}: {
  categories: ManagedCategory[];
  canManageCatalog: boolean;
  canReorderCatalog: boolean;
}) {
  const [organizing, setOrganizing] = useState(false);
  const byId = new Map(categories.map((category) => [category.id, category]));
  const summary = categories.length === 1 ? '1 categoria' : `${categories.length} categorias`;
  const hasBottomBar = organizing || canManageCatalog;

  const header = (
    <div className="flex items-start gap-1 pt-1 xl:items-center xl:gap-4">
      <div className="min-w-0 flex-1">
        <h1 className="font-display text-text-primary text-[1.875rem] leading-tight font-semibold xl:text-4xl">
          {organizing ? 'Organizar' : 'Categorias'}
        </h1>
        <p className="text-text-secondary text-[0.8125rem] xl:text-[0.9375rem]">
          {organizing
            ? 'Arraste pela alça ou use as setas. Salva na hora.'
            : `${summary} · a ordem aqui é a do cardápio`}
        </p>
      </div>
      {organizing ? (
        <button
          type="button"
          onClick={() => setOrganizing(false)}
          className={cn(primaryClass, 'hidden xl:inline-flex')}
        >
          <Check className="size-[1.125rem]" aria-hidden="true" /> Concluir
        </button>
      ) : (
        <div className="flex shrink-0 items-center gap-2">
          {canReorderCatalog ? (
            <button
              type="button"
              onClick={() => setOrganizing(true)}
              className="border-border bg-surface text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center gap-2 rounded-[0.625rem] border pr-3.5 pl-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none xl:pr-[1.125rem] xl:pl-3.5"
            >
              <ArrowUpDown className="size-[1.125rem]" aria-hidden="true" />
              <span>
                Organizar<span className="hidden xl:inline"> ordem</span>
              </span>
            </button>
          ) : null}
          {canManageCatalog ? (
            <Link
              href="/dashboard/catalog/categories/new"
              className={cn(primaryClass, 'hidden xl:inline-flex')}
            >
              <Plus className="size-[1.125rem]" aria-hidden="true" /> Nova categoria
            </Link>
          ) : null}
        </div>
      )}
    </div>
  );

  function renderOrganizeRow(categoryId: string, index: number) {
    const category = byId.get(categoryId);
    if (!category) return null;
    return (
      <div className="flex min-h-[4.25rem] items-center gap-1.5 py-2 pr-2.5">
        <span className="min-w-0 flex-1">
          <span className="text-text-primary block text-base font-semibold break-words">
            {category.name}
          </span>
          <span className="text-text-secondary text-[0.8125rem]">
            {productsLabel(category._count.products)}
          </span>
        </span>
        <CatalogOrderControls
          id={category.id}
          kind="category"
          label={`categoria ${category.name}`}
          canMoveUp={index > 0}
          canMoveDown={index < categories.length - 1}
          bordered
        />
      </div>
    );
  }

  const list = organizing ? (
    <section className={card} aria-label="Ordem das categorias">
      <CatalogSortableList
        kind="category"
        label="categorias"
        items={categories.map((category) => ({ id: category.id, name: category.name }))}
      >
        {(item, index) => renderOrganizeRow(item.id, index)}
      </CatalogSortableList>
    </section>
  ) : (
    <section className={card} aria-label="Categorias do cardápio">
      {/* Cabeçalho da tabela (computador). */}
      <div
        className={cn(
          'bg-surface-tertiary hidden min-h-11 items-center gap-3 pr-2 pl-4 xl:grid',
          tableColumns,
        )}
        aria-hidden="true"
      >
        {['Categoria', 'Produtos', 'No cardápio', 'Quando aparece', ''].map((label) => (
          <span key={label} className="text-text-secondary text-[0.8125rem] font-semibold">
            {label}
          </span>
        ))}
      </div>
      <ol>
        {categories.map((category, index) => {
          const schedule = describeCategorySchedule(category);
          const content = (
            <>
              <span className="flex min-w-0 items-center gap-3 xl:gap-3.5">
                <CategoryThumb category={category} />
                <span className="min-w-0">
                  <span className="text-text-primary block text-base font-semibold break-words">
                    {category.name}
                  </span>
                  <span className="text-text-secondary block text-[0.8125rem] xl:hidden">
                    {productsLabel(category._count.products)} ·{' '}
                    <span
                      className={cn(
                        'font-semibold',
                        category.isActive ? 'text-success' : 'text-text-secondary',
                      )}
                    >
                      {category.isActive ? 'Visível' : 'Oculta'}
                    </span>
                    {schedule ? ` · ${schedule}` : ''}
                  </span>
                </span>
              </span>
              <span className="text-text-primary hidden text-[0.9375rem] xl:block">
                {productsLabel(category._count.products)}
              </span>
              <span className="hidden xl:block">
                <VisibilityTag isActive={category.isActive} />
              </span>
              <span className="text-text-secondary hidden text-sm xl:block">
                {schedule ?? ALWAYS}
              </span>
              <span className="text-text-muted flex justify-center" aria-hidden="true">
                {canManageCatalog ? <ChevronRight className="size-5" /> : null}
              </span>
            </>
          );
          const rowClass = cn(
            'grid min-h-[4.5rem] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 pr-2.5 pl-3 xl:py-0 xl:pr-2 xl:pl-4',
            tableColumns,
            index > 0 && divider,
          );
          return (
            <li key={category.id}>
              {canManageCatalog ? (
                <Link
                  href={categoryHref(category.id)}
                  className={cn(
                    rowClass,
                    'hover:bg-surface-secondary focus-visible:ring-brand-500 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
                  )}
                >
                  {content}
                </Link>
              ) : (
                <div className={rowClass}>{content}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );

  return (
    <div className={cn('flex flex-col gap-3 xl:gap-5', hasBottomBar && 'pb-20 xl:pb-0')}>
      {header}
      {list}

      {/* Celular: ação principal fixa, acima da barra de navegação. */}
      {hasBottomBar ? (
        <div
          data-catalog-bottom-bar
          className="bg-surface-secondary fixed right-0 bottom-[var(--dashboard-bottom-nav-offset)] left-[var(--dashboard-rail-width,0px)] z-20 border-t border-[rgb(28_25_21/0.07)]! px-4 py-2.5 xl:hidden dark:border-white/[0.07]!"
        >
          {organizing ? (
            <button
              type="button"
              onClick={() => setOrganizing(false)}
              className={cn(primaryClass, 'w-full')}
            >
              <Check className="size-[1.125rem]" aria-hidden="true" /> Concluir
            </button>
          ) : (
            <Link href="/dashboard/catalog/categories/new" className={cn(primaryClass, 'w-full')}>
              <Plus className="size-[1.125rem]" aria-hidden="true" /> Nova categoria
            </Link>
          )}
        </div>
      ) : null}
    </div>
  );
}
