'use client';

import Link from 'next/link';
import { Clock, ImageIcon } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { tenantStoreAssetUrl } from '@/features/assets/urls';
import { CatalogOrderControls } from '@/features/catalog/components/catalog-order-controls';
import { CatalogSortableList } from '@/features/catalog/components/catalog-sortable-list';
import {
  categoryHref,
  CategoryMenu,
  type CategoryMenuProduct,
  CategoryVisibilitySwitch,
} from '@/features/catalog/components/category-actions';
import { describeCategorySchedule, type CategoryWeekday } from '@/domain/catalog/category-schedule';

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

/** Lista das categorias: arraste ou use as setas para mudar a ordem do cardápio. */
export function CategoryManagerList({
  categories,
  productsByCategory,
  canManageCatalog,
  canReorderCatalog,
  canManageAvailability,
  canArchiveCatalog,
}: {
  categories: ManagedCategory[];
  /** Produtos de cada categoria, para as ações em lote do menu. */
  productsByCategory: Record<string, CategoryMenuProduct[]>;
  canManageCatalog: boolean;
  canReorderCatalog: boolean;
  canManageAvailability: boolean;
  canArchiveCatalog: boolean;
}) {
  const byId = new Map(categories.map((category) => [category.id, category]));

  function renderRow(categoryId: string, index: number, total: number) {
    const category = byId.get(categoryId);
    if (!category) return null;
    const schedule = describeCategorySchedule(category);
    const count = category._count.products;
    return (
      <div className="flex min-h-16 items-center gap-3 py-2 pr-2">
        <span className="bg-surface-secondary text-text-muted flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg">
          {category.imageAssetId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={tenantStoreAssetUrl(category.imageAssetId, 96)}
              alt=""
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <ImageIcon className="h-5 w-5" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          {canManageCatalog ? (
            <Link
              href={categoryHref(category.id)}
              className="text-text-primary hover:text-brand-700 focus-visible:ring-brand-500 block truncate rounded-sm font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              {category.name}
            </Link>
          ) : (
            <p className="text-text-primary truncate font-semibold">{category.name}</p>
          )}
          <p className="text-text-secondary mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span>{count === 1 ? '1 produto' : `${count} produtos`}</span>
            {schedule ? (
              <Badge variant="outline">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {schedule}
              </Badge>
            ) : null}
            {!canManageCatalog ? (
              <Badge variant={category.isActive ? 'success' : 'secondary'}>
                {category.isActive ? 'Visível' : 'Oculta'}
              </Badge>
            ) : null}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {canManageCatalog ? (
            <CategoryVisibilitySwitch
              categoryId={category.id}
              categoryName={category.name}
              isActive={category.isActive}
            />
          ) : null}
          {canReorderCatalog ? (
            <CatalogOrderControls
              id={category.id}
              kind="category"
              label={`categoria ${category.name}`}
              canMoveUp={index > 0}
              canMoveDown={index < total - 1}
            />
          ) : null}
          {canManageCatalog || canManageAvailability || canArchiveCatalog ? (
            <CategoryMenu
              categoryId={category.id}
              categoryName={category.name}
              products={productsByCategory[category.id] ?? []}
              canManageCatalog={canManageCatalog}
              canManageAvailability={canManageAvailability}
              canArchiveCatalog={canArchiveCatalog}
            />
          ) : null}
        </div>
      </div>
    );
  }

  if (!canReorderCatalog) {
    return (
      <ol className="divide-border divide-y" aria-label="Categorias do cardápio">
        {categories.map((category, index) => (
          <li key={category.id} className="pl-3">
            {renderRow(category.id, index, categories.length)}
          </li>
        ))}
      </ol>
    );
  }

  return (
    <CatalogSortableList
      kind="category"
      label="categorias"
      items={categories.map((category) => ({ id: category.id, name: category.name }))}
    >
      {(item, index) => renderRow(item.id, index, categories.length)}
    </CatalogSortableList>
  );
}
