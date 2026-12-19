'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpDown, Check, PackageOpen, Plus, Star } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { CatalogOrderControls } from '@/features/catalog/components/catalog-order-controls';
import { CatalogProductThumbnail } from '@/features/catalog/components/catalog-product-thumbnail';
import { CatalogSortableList } from '@/features/catalog/components/catalog-sortable-list';
import { newProductHref } from '@/features/catalog/components/category-actions';
import { ProductAvailabilitySwitch } from '@/features/catalog/components/product-availability-switch';
import {
  ProductQuickEditSheet,
  type QuickEditProduct,
} from '@/features/catalog/components/product-quick-edit';
import { getProductAvailabilityState } from '@/domain/catalog/product-availability';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn, formatCurrency } from '@/lib/utils';

export interface CategoryPanelProduct {
  id: string;
  name: string;
  imageUrl: string | null;
  imageAssetId: string | null;
  basePrice: number;
  isAvailable: boolean;
  isSoldOut: boolean;
  isFeatured?: boolean;
  _count?: { optionGroups: number };
}

const divider = 'border-t border-[rgb(28_25_21/0.07)]! dark:border-white/[0.07]!';

function optionGroupsLabel(count: number) {
  if (count === 0) return 'Sem adicionais';
  return count === 1 ? '1 grupo de adicionais' : `${count} grupos de adicionais`;
}

/** Produtos da categoria, na ordem do cardápio, com o interruptor de venda. */
export function CategoryProductsPanel({
  categoryId,
  categoryName,
  products,
  canManageCatalog,
  canReorderCatalog,
  canManageAvailability = false,
}: {
  categoryId: string;
  categoryName: string;
  products: CategoryPanelProduct[];
  canManageCatalog: boolean;
  canReorderCatalog: boolean;
  canManageAvailability?: boolean;
}) {
  const isDesktop = useMediaQuery('(min-width: 80rem)');
  const [organizing, setOrganizing] = useState(false);
  const [quickEditId, setQuickEditId] = useState<string | null>(null);

  if (products.length === 0) {
    return (
      <div className="border-border bg-surface flex flex-col items-center gap-3 rounded-[0.875rem] border border-dashed px-6 py-12 text-center">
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
  const quickEditProduct = products.find((product) => product.id === quickEditId);
  const quickEditData: QuickEditProduct | null =
    quickEditProduct && !isDesktop
      ? {
          id: quickEditProduct.id,
          name: quickEditProduct.name,
          imageUrl: quickEditProduct.imageUrl,
          imageAssetId: quickEditProduct.imageAssetId,
          basePrice: quickEditProduct.basePrice,
          isAvailable: quickEditProduct.isAvailable,
          isSoldOut: quickEditProduct.isSoldOut,
          categoryName,
          optionGroupCount: quickEditProduct._count?.optionGroups ?? 0,
        }
      : null;
  // No computador a ordem é sempre arrastável; no celular, só em "Organizar".
  const sortable = canReorderCatalog && (isDesktop || organizing);

  function thumbnail(product: CategoryPanelProduct) {
    const state = getProductAvailabilityState(product);
    return (
      <span
        className={cn(
          'shrink-0 [&>*]:size-[3.25rem] xl:[&>*]:size-11',
          state === 'sold-out' && 'opacity-50',
          state === 'paused' && 'opacity-40',
        )}
      >
        <CatalogProductThumbnail
          name={product.name}
          imageUrl={product.imageUrl}
          imageAssetId={product.imageAssetId}
        />
      </span>
    );
  }

  function availability(product: CategoryPanelProduct) {
    if (!canManageAvailability) return null;
    return (
      <ProductAvailabilitySwitch
        productId={product.id}
        productName={product.name}
        isAvailable={product.isAvailable}
        isSoldOut={product.isSoldOut}
        onOpenPaused={isDesktop ? undefined : () => setQuickEditId(product.id)}
      />
    );
  }

  function info(product: CategoryPanelProduct, detail: boolean) {
    return (
      <span className="flex min-w-0 flex-col gap-[3px] xl:gap-0">
        <span className="text-text-primary flex min-w-0 items-center gap-1.5 text-[0.9375rem] font-semibold">
          <span className="min-w-0 break-words">{product.name}</span>
          {product.isFeatured ? (
            <Star
              className="size-3.5 shrink-0 fill-[#D97706] text-[#D97706]"
              role="img"
              aria-label="Destaque"
            />
          ) : null}
        </span>
        <span className="text-text-secondary text-[0.8125rem]">
          <b className="text-text-primary font-semibold xl:font-normal xl:text-text-secondary">
            {formatCurrency(product.basePrice)}
          </b>
          {detail && product._count ? ` · ${optionGroupsLabel(product._count.optionGroups)}` : ''}
        </span>
      </span>
    );
  }

  function renderSortableRow(productId: string, index: number) {
    const product = byId.get(productId);
    if (!product) return null;
    if (!isDesktop) {
      return (
        <div className="flex min-h-[4.25rem] items-center gap-1.5 py-2 pr-2.5">
          <span className="min-w-0 flex-1">{info(product, false)}</span>
          <CatalogOrderControls
            id={product.id}
            kind="product"
            label={`produto ${product.name}`}
            canMoveUp={index > 0}
            canMoveDown={index < products.length - 1}
            bordered
          />
        </div>
      );
    }
    return (
      <div className="flex min-h-[4.25rem] items-center gap-2.5 pr-2">
        {thumbnail(product)}
        {canManageCatalog ? (
          <Link
            href={`/dashboard/catalog/products/${product.id}/edit`}
            className="focus-visible:ring-brand-500 min-w-0 flex-1 rounded-md hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            {info(product, false)}
          </Link>
        ) : (
          <span className="min-w-0 flex-1">{info(product, false)}</span>
        )}
        {availability(product)}
      </div>
    );
  }

  function renderRow(product: CategoryPanelProduct, index: number) {
    const canOpen = canManageCatalog || canManageAvailability;
    const main = (
      <>
        {thumbnail(product)}
        {info(product, true)}
      </>
    );
    const mainClass =
      'flex min-h-[4.5rem] min-w-0 flex-1 items-center gap-3 py-2.5 pr-1 pl-3 text-left xl:min-h-[4.25rem] xl:gap-2.5 xl:pl-4';
    return (
      <li key={product.id} className={cn('flex items-center', index > 0 && divider)}>
        {isDesktop && canManageCatalog ? (
          <Link
            href={`/dashboard/catalog/products/${product.id}/edit`}
            className={cn(mainClass, 'hover:bg-surface-secondary focus-visible:ring-brand-500 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset')}
          >
            {main}
          </Link>
        ) : canOpen && !isDesktop ? (
          <button
            type="button"
            onClick={() => setQuickEditId(product.id)}
            aria-label={`Editar ${product.name}: preço e disponibilidade`}
            className={cn(mainClass, 'hover:bg-surface-secondary focus-visible:ring-brand-500 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset')}
          >
            {main}
          </button>
        ) : (
          <div className={mainClass}>{main}</div>
        )}
        {availability(product)}
      </li>
    );
  }

  return (
    <section
      aria-labelledby="category-products-heading"
      className="border-border bg-surface overflow-hidden rounded-[0.875rem] border"
    >
      <div className="flex min-h-[3.25rem] items-center gap-2 border-b border-[rgb(28_25_21/0.07)]! py-1 pr-1 pl-4 xl:min-h-[3.75rem] xl:py-2 xl:pr-2 xl:pl-5 dark:border-white/[0.07]!">
        <div className="min-w-0 flex-1">
          <h2
            id="category-products-heading"
            className="text-text-secondary xl:text-text-primary text-sm font-semibold xl:text-base"
          >
            <span className="hidden xl:inline">Produtos · </span>
            <span className="xl:hidden">Ordem no cardápio</span>
            <span className="hidden xl:inline">ordem no cardápio</span>
          </h2>
          {canReorderCatalog ? (
            <p className="text-text-secondary hidden text-[0.8125rem] xl:block">
              Arraste pela alça para mudar a ordem.
            </p>
          ) : null}
        </div>
        {canReorderCatalog && !isDesktop ? (
          <button
            type="button"
            onClick={() => setOrganizing((value) => !value)}
            className="text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex h-11 items-center gap-2 rounded-[0.625rem] px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
          >
            {organizing ? (
              <>
                <Check className="size-[1.125rem]" aria-hidden="true" /> Concluir
              </>
            ) : (
              <>
                <ArrowUpDown className="size-[1.125rem]" aria-hidden="true" /> Organizar
              </>
            )}
          </button>
        ) : null}
        {canManageCatalog && isDesktop ? (
          <Button asChild variant="outline" className="h-11">
            <Link href={newProductHref(categoryId)}>
              <Plus aria-hidden="true" /> Adicionar produto
            </Link>
          </Button>
        ) : null}
      </div>

      {sortable ? (
        <CatalogSortableList
          kind="product"
          label={`produtos de ${categoryName}`}
          items={products.map((product) => ({ id: product.id, name: product.name }))}
        >
          {(item, index) => renderSortableRow(item.id, index)}
        </CatalogSortableList>
      ) : (
        <ol>{products.map((product, index) => renderRow(product, index))}</ol>
      )}

      <ProductQuickEditSheet
        product={quickEditData}
        canEditPrice={canManageCatalog}
        canManageAvailability={canManageAvailability}
        canOpenProductPage={canManageCatalog}
        onClose={() => setQuickEditId(null)}
      />
    </section>
  );
}
