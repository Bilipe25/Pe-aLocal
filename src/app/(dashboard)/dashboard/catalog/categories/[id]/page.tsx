import { notFound } from 'next/navigation';

import { CategoryMenu } from '@/features/catalog/components/category-actions';
import { CategoryEditor, type CategoryTab } from '@/features/catalog/components/category-editor';
import { CategoryImageUpload } from '@/features/catalog/components/category-image-upload';
import { CategoryProductsPanel } from '@/features/catalog/components/category-products-panel';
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
  const requestedTab = TABS[Array.isArray(aba) ? (aba[0] ?? '') : (aba ?? '')];

  return (
    <CategoryEditor
      key={category.id}
      category={category}
      productCount={products.length}
      initialTab={requestedTab ?? 'produtos'}
      menu={
        <CategoryMenu
          categoryId={category.id}
          categoryName={category.name}
          products={products}
          canManageCatalog
          canManageAvailability={canManageAvailability}
          canArchiveCatalog={canArchiveCatalog}
          onCategoryPage
          bordered
          triggerLabel="Ações da categoria: reajustar preços, esgotar todos, voltar a vender, duplicar, arquivar"
        />
      }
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
          canManageAvailability={canManageAvailability}
        />
      }
    />
  );
}
