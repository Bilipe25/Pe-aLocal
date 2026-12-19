import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { CatalogClientView } from '@/features/catalog/components/catalog-client-view';
import { CatalogStartOptions } from '@/features/catalog/components/catalog-tools';
import { hasTenantPermission, Permission } from '@/server/permissions';
import * as categoryRepo from '@/server/repositories/category.repository';
import * as productRepo from '@/server/repositories/product.repository';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import { analyzeCatalogReadiness } from '@/server/services/catalog-readiness.service';
import { isAiAvailable } from '@/server/services/ai-assistant.service';

export const metadata = { title: 'Produtos' };

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_CATALOG);
  const initialFilter = (await searchParams).filter === 'sold-out' ? 'sold-out' : 'all';
  const [categories, products, readinessIssues] = await Promise.all([
    categoryRepo.listCategories(session.tenantId, store.id),
    productRepo.listProducts(session.tenantId, store.id),
    analyzeCatalogReadiness(session.tenantId, store.id),
  ]);
  const canManageCatalog = hasTenantPermission(session.tenantRole, Permission.MANAGE_CATALOG);
  const canArchiveCatalog = hasTenantPermission(
    session.tenantRole,
    Permission.ARCHIVE_CATALOG_ITEMS,
  );
  const aiAvailable = canManageCatalog && isAiAvailable();
  const canReorderCatalog = hasTenantPermission(session.tenantRole, Permission.REORDER_CATALOG);
  const canManageAvailability = hasTenantPermission(
    session.tenantRole,
    Permission.MANAGE_PRODUCT_AVAILABILITY,
  );

  return (
    <div>
      {categories.length === 0 ? (
        <PageHeader
          title="Produtos"
          description={
            canManageCatalog
              ? 'Preços, fotos e disponibilidade de tudo que você vende, separado por categoria.'
              : 'Consulte o cardápio e atualize a disponibilidade dos produtos.'
          }
        />
      ) : null}
      {categories.length === 0 && canManageCatalog ? (
        <CatalogStartOptions aiAvailable={aiAvailable} />
      ) : categories.length === 0 ? (
        <EmptyState
          illustration="plate"
          title="Nenhuma categoria"
          description={
            canManageCatalog
              ? 'Crie sua primeira categoria para começar a montar o cardápio.'
              : 'O catálogo ainda não possui categorias. Fale com o responsável pela loja.'
          }
          actionLabel={canManageCatalog ? 'Criar categoria' : undefined}
          actionHref={canManageCatalog ? '/dashboard/catalog/categories/new' : undefined}
        />
      ) : (
        <CatalogClientView
          key={initialFilter}
          initialFilter={initialFilter}
          categories={categories}
          products={products}
          readinessIssues={readinessIssues}
          canManageCatalog={canManageCatalog}
          canReorderCatalog={canReorderCatalog}
          canManageAvailability={canManageAvailability}
          canArchiveCatalog={canArchiveCatalog}
          aiAvailable={aiAvailable}
        />
      )}
    </div>
  );
}
