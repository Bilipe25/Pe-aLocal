import Link from 'next/link';
import { Plus } from 'lucide-react';

import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import { CategoryManagerList } from '@/features/catalog/components/category-manager-list';
import { hasTenantPermission, Permission } from '@/server/permissions';
import * as categoryRepo from '@/server/repositories/category.repository';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = { title: 'Categorias' };

export default async function CategoriesPage() {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_CATALOG);
  const categories = await categoryRepo.listCategories(session.tenantId, store.id);
  const canManageCatalog = hasTenantPermission(session.tenantRole, Permission.MANAGE_CATALOG);
  const canReorderCatalog = hasTenantPermission(session.tenantRole, Permission.REORDER_CATALOG);

  if (categories.length === 0) {
    return (
      <div className="max-w-4xl">
        <PageHeader
          title="Categorias"
          description="A ordem aqui é a ordem do cardápio."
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
        <EmptyState
          illustration="plate"
          title="Nenhuma categoria ainda"
          description="Categorias organizam o cardápio: Lanches, Bebidas, Sobremesas…"
          actionLabel={canManageCatalog ? 'Criar a primeira categoria' : undefined}
          actionHref={canManageCatalog ? '/dashboard/catalog/categories/new' : undefined}
        />
      </div>
    );
  }

  return (
    <CategoryManagerList
      categories={categories}
      canManageCatalog={canManageCatalog}
      canReorderCatalog={canReorderCatalog}
    />
  );
}
