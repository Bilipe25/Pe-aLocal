import 'server-only';

import { reviewCatalog, type ReviewCategory } from '@/domain/ai/catalog-assist';
import { getDb } from '@/server/database/client';

/** Cardápio ativo da loja no formato da revisão (sem arquivados). */
export async function loadReviewCategories(
  tenantId: string,
  storeId: string,
): Promise<ReviewCategory[]> {
  const categories = await getDb().category.findMany({
    where: { tenantId, storeId, archivedAt: null },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      name: true,
      products: {
        where: { archivedAt: null },
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          name: true,
          description: true,
          basePrice: true,
          imageAssetId: true,
          imageUrl: true,
          // Pizza e produtos por tamanho podem ter preço base 0: o preço vem da opção.
          optionGroups: {
            where: {
              archivedAt: null,
              isActive: true,
              isRequired: true,
              options: { some: { archivedAt: null, price: { gt: 0 } } },
            },
            select: { id: true },
            take: 1,
          },
        },
      },
    },
  });
  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    products: category.products.map((product) => ({
      id: product.id,
      name: product.name,
      description: product.description,
      hasImage: Boolean(product.imageAssetId || product.imageUrl),
      priceCents: product.basePrice,
      hasPricedOptions: product.optionGroups.length > 0,
    })),
  }));
}

export async function getCatalogReview(tenantId: string, storeId: string) {
  return reviewCatalog(await loadReviewCategories(tenantId, storeId));
}
