import { PageHeader } from '@/components/shared/page-header';
import { ProductForm } from '@/features/catalog/components/product-form';
import { EmptyState } from '@/components/shared/empty-state';

import { Permission } from '@/server/permissions';
import * as categoryRepo from '@/server/repositories/category.repository';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = { title: 'Novo produto' };

export default async function NewProductPage({
  searchParams,
}: {
  searchParams: Promise<{ categoryId?: string | string[]; nome?: string | string[] }>;
}) {
  const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
  const categories = await categoryRepo.listCategories(session.tenantId, store.id);
  const { categoryId, nome } = await searchParams;
  // Vem da busca vazia do catálogo: "Criar produto “pizza”".
  const requestedName = (Array.isArray(nome) ? nome[0] : nome)?.trim().slice(0, 120) || undefined;
  const requestedCategory = categories.find(
    (category) => category.id === (Array.isArray(categoryId) ? categoryId[0] : categoryId),
  );

  const backHref = requestedCategory
    ? `/dashboard/catalog/categories/${requestedCategory.id}`
    : '/dashboard/catalog';

  if (categories.length === 0) {
    return (
      <div>
        <PageHeader title="Novo produto" backHref={backHref} />
        <EmptyState
          illustration="plate"
          title="Crie uma categoria primeiro"
          description="Todo produto precisa pertencer a uma categoria do cardápio."
          actionLabel="Criar categoria"
          actionHref="/dashboard/catalog/categories/new"
        />
      </div>
    );
  }

  return (
    <ProductForm
      categories={categories}
      defaultCategoryId={requestedCategory?.id}
      defaultName={requestedName}
      backHref={backHref}
    />
  );
}
