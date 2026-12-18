'use client';

import Link from 'next/link';
import { ChevronRight, PackageOpen, Plus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CatalogOrderControls } from '@/features/catalog/components/catalog-order-controls';
import { CatalogProductThumbnail } from '@/features/catalog/components/catalog-product-thumbnail';
import { CatalogSortableList } from '@/features/catalog/components/catalog-sortable-list';
import { newProductHref } from '@/features/catalog/components/category-actions';
import { formatCurrency } from '@/lib/utils';

export interface CategoryPanelProduct {
  id: string;
  name: string;
  imageUrl: string | null;
  imageAssetId: string | null;
  basePrice: number;
  isAvailable: boolean;
  isSoldOut: boolean;
}

/** Aba Produtos da categoria: ordem dos produtos dentro dela. */
export function CategoryProductsPanel({
  categoryId,
  categoryName,
  products,
  canManageCatalog,
  canReorderCatalog,
}: {
  categoryId: string;
  categoryName: string;
  products: CategoryPanelProduct[];
  canManageCatalog: boolean;
  canReorderCatalog: boolean;
}) {
  if (products.length === 0) {
    return (
      <div className="border-border bg-surface flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center">
        <span className="bg-brand-50 text-brand-700 flex h-14 w-14 items-center justify-center rounded-full">
          <PackageOpen className="h-7 w-7" aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h2 className="text-text-primary text-lg font-semibold">
            {categoryName} ainda não tem produtos
          </h2>
          <p className="text-text-secondary max-w-sm text-sm">
            A categoria só aparece no cardápio quando tiver pelo menos um produto.
          </p>
        </div>
        {canManageCatalog ? (
          <Button asChild size="lg" className="mt-2">
            <Link href={newProductHref(categoryId)}>
              <Plus aria-hidden="true" /> Cadastrar o primeiro produto
            </Link>
          </Button>
        ) : null}
      </div>
    );
  }

  const byId = new Map(products.map((product) => [product.id, product]));

  function renderRow(productId: string, index: number) {
    const product = byId.get(productId);
    if (!product) return null;
    return (
      <div className="flex min-h-16 items-center gap-3 py-2 pr-2">
        <CatalogProductThumbnail
          name={product.name}
          imageUrl={product.imageUrl}
          imageAssetId={product.imageAssetId}
        />
        <div className="min-w-0 flex-1">
          <Link
            href={`/dashboard/catalog/products/${product.id}/edit`}
            className="text-text-primary hover:text-brand-700 focus-visible:ring-brand-500 block truncate rounded-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            {product.name}
          </Link>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-text-primary font-mono font-semibold">
              {formatCurrency(product.basePrice)}
            </span>
            {!product.isAvailable ? <Badge variant="secondary">Oculto</Badge> : null}
            {product.isSoldOut ? <Badge variant="warning">Esgotado</Badge> : null}
          </p>
        </div>
        {canReorderCatalog ? (
          <CatalogOrderControls
            id={product.id}
            kind="product"
            label={`produto ${product.name}`}
            canMoveUp={index > 0}
            canMoveDown={index < products.length - 1}
          />
        ) : null}
        <ChevronRight className="text-text-muted hidden h-4 w-4 sm:block" aria-hidden="true" />
      </div>
    );
  }

  return (
    <section
      aria-labelledby="category-products-heading"
      className="border-border bg-surface overflow-hidden rounded-xl border"
    >
      <div className="border-border flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <h2 id="category-products-heading" className="text-text-primary font-semibold">
            Ordem no cardápio
          </h2>
          {canReorderCatalog ? (
            <p className="text-text-secondary text-xs">Arraste pela alça ou use as setas.</p>
          ) : null}
        </div>
        {canManageCatalog ? (
          <Button asChild variant="outline" size="sm">
            <Link href={newProductHref(categoryId)}>
              <Plus aria-hidden="true" /> Adicionar produto
            </Link>
          </Button>
        ) : null}
      </div>
      {canReorderCatalog ? (
        <CatalogSortableList
          kind="product"
          label={`produtos de ${categoryName}`}
          items={products.map((product) => ({ id: product.id, name: product.name }))}
        >
          {(item, index) => renderRow(item.id, index)}
        </CatalogSortableList>
      ) : (
        <ol className="divide-border divide-y">
          {products.map((product, index) => (
            <li key={product.id} className="pl-3">
              {renderRow(product.id, index)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
