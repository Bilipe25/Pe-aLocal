import Link from 'next/link';
import { Plus } from 'lucide-react';

import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import { CategoryManagerList } from '@/features/catalog/components/category-manager-list';
import { hasTenantPermission, Permission } from '@/server/permissions';
import * as categoryRepo from '@/server/repositories/category.repository';
import * as productRepo from '@/server/repositories/product.repository';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = { title: 'Categorias' };

export default async function CategoriesPage() {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_CATALOG);
  const [categories, products] = await Promise.all([
    categoryRepo.listCategories(session.tenantId, store.id),
    productRepo.listProducts(session.tenantId, store.id),
  ]);
  const productsByCategory: Record<
    string,
    { name: string; basePrice: number; isSoldOut: boolean }[]
  > = {};
  for (const product of products) {
    (productsByCategory[product.category.id] ??= []).push({
      name: product.name,
      basePrice: product.basePrice,
      isSoldOut: product.isSoldOut,
    });
  }
  const canManageCatalog = hasTenantPermission(session.tenantRole, Permission.MANAGE_CATALOG);
  const canReorderCatalog = hasTenantPermission(session.tenantRole, Permission.REORDER_CATALOG);
  const canManageAvailability = hasTenantPermission(
    session.tenantRole,
    Permission.MANAGE_PRODUCT_AVAILABILITY,
  );
  const canArchiveCatalog = hasTenantPermission(
    session.tenantRole,
    Permission.ARCHIVE_CATALOG_ITEMS,
  );
  const hiddenCount = categories.filter((category) => !category.isActive).length;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Categorias"
        description="A ordem aqui é a ordem do cardápio. Arraste pela alça ou use as setas."
        actions={
          canManageCatalog ? (
            <Button asChild size="sm">
              <Link href="/dashboard/catalog/categories/new">
                <Plus className="h-4 w-4" /> Nova categoria
              </Link>
            </Button>
          ) : null
        }
      />

      {categories.length === 0 ? (
        <EmptyState
          illustration="plate"
          title="Nenhuma categoria ainda"
          description="Categorias organizam o cardápio: Lanches, Bebidas, Sobremesas…"
          actionLabel={canManageCatalog ? 'Criar a primeira categoria' : undefined}
          actionHref={canManageCatalog ? '/dashboard/catalog/categories/new' : undefined}
        />
      ) : (
        <section
          aria-labelledby="categories-list-heading"
          className="border-border bg-surface overflow-hidden rounded-xl border"
        >
          <div className="border-border flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-3">
            <h2 id="categories-list-heading" className="text-text-primary font-semibold">
              {categories.length === 1 ? '1 categoria' : `${categories.length} categorias`}
            </h2>
            {hiddenCount > 0 ? (
              <p className="text-text-secondary text-xs">
                {hiddenCount === 1 ? '1 oculta do cardápio' : `${hiddenCount} ocultas do cardápio`}
              </p>
            ) : null}
          </div>
          <CategoryManagerList
            categories={categories}
            productsByCategory={productsByCategory}
            canManageCatalog={canManageCatalog}
            canManageAvailability={canManageAvailability}
            canReorderCatalog={canReorderCatalog}
            canArchiveCatalog={canArchiveCatalog}
          />
        </section>
      )}
    </div>
  );
}
