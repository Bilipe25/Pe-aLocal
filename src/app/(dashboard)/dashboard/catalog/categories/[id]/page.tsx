import { notFound } from 'next/navigation';

import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import {
  AddProductToCategoryButton,
  CategoryMenu,
} from '@/features/catalog/components/category-actions';
import { CategoryForm, type CategoryTab } from '@/features/catalog/components/category-form';
import { CategoryImageUpload } from '@/features/catalog/components/category-image-upload';
import { CategoryProductsPanel } from '@/features/catalog/components/category-products-panel';
import { describeCategorySchedule } from '@/domain/catalog/category-schedule';
import { hasTenantPermission, Permission } from '@/server/permissions';
import * as categoryRepo from '@/server/repositories/category.repository';
import * as productRepo from '@/server/repositories/product.repository';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = { title: 'Categoria' };

const TABS: Record<string, CategoryTab> = {
  informacoes: 'informacoes',
  disponibilidade: 'disponibilidade',
  produtos: 'produtos',
};

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aba?: string | string[] }>;
}) {
  const { id } = await params;
  const { aba } = await searchParams;
  const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
  const category = await categoryRepo.findCategoryById(id, session.tenantId);

  if (!category || category.storeId !== store.id || category.archivedAt) {
    notFound();
  }

  const products = await productRepo.listProductsByCategory(category.id, session.tenantId);
  const canReorderCatalog = hasTenantPermission(session.tenantRole, Permission.REORDER_CATALOG);
  const canManageAvailability = hasTenantPermission(
    session.tenantRole,
    Permission.MANAGE_PRODUCT_AVAILABILITY,
  );
  const canArchiveCatalog = hasTenantPermission(
    session.tenantRole,
    Permission.ARCHIVE_CATALOG_ITEMS,
  );
  const schedule = describeCategorySchedule(category);
  const requestedTab = TABS[Array.isArray(aba) ? (aba[0] ?? '') : (aba ?? '')];

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={category.name}
        eyebrow={
          <span className="flex flex-wrap items-center gap-1.5">
            Categoria
            <Badge variant={category.isActive ? 'success' : 'secondary'}>
              {category.isActive ? 'Visível no cardápio' : 'Oculta do cardápio'}
            </Badge>
            {schedule ? <Badge variant="outline">{schedule}</Badge> : null}
          </span>
        }
        backHref="/dashboard/catalog/categories"
        actions={
          <div className="flex items-center gap-1">
            <AddProductToCategoryButton
              categoryId={category.id}
              categoryName={category.name}
              label="Adicionar produto"
            />
            <CategoryMenu
              categoryId={category.id}
              categoryName={category.name}
              products={products}
              canManageCatalog
              canManageAvailability={canManageAvailability}
              canArchiveCatalog={canArchiveCatalog}
              onCategoryPage
            />
          </div>
        }
      />
      <div className="border-border bg-surface rounded-xl border p-4 sm:p-6">
        <CategoryForm
          key={category.id}
          category={category}
          productCount={products.length}
          initialTab={requestedTab ?? (products.length === 0 ? 'produtos' : 'informacoes')}
          imageSlot={
            <CategoryImageUpload
              categoryId={category.id}
              categoryName={category.name}
              imageAssetId={category.imageAssetId}
            />
          }
          productsPanel={
            <CategoryProductsPanel
              categoryId={category.id}
              categoryName={category.name}
              products={products}
              canManageCatalog
              canReorderCatalog={canReorderCatalog}
            />
          }
        />
      </div>
    </div>
  );
}
