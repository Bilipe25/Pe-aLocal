import { notFound } from 'next/navigation';
import { ProductForm } from '@/features/catalog/components/product-form';
import { ProductOptionGroupsEditor } from '@/features/catalog/components/product-option-groups-editor';
import { ProductImageUpload } from '@/features/catalog/components/product-image-upload';
import { tenantStoreAssetUrl } from '@/features/assets/urls';
import { Permission } from '@/server/permissions';
import * as categoryRepo from '@/server/repositories/category.repository';
import * as productRepo from '@/server/repositories/product.repository';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import { getDb } from '@/server/database/client';

export const metadata = { title: 'Editar produto' };

export default async function EditProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aba?: string | string[] }>;
}) {
  const { id } = await params;
  const { aba } = await searchParams;
  const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
  const [product, categories, otherProducts] = await Promise.all([
    productRepo.findProductById(id, session.tenantId),
    categoryRepo.listCategories(session.tenantId, store.id),
    // Grupos de outros produtos, para "copiar de outro produto".
    getDb().product.findMany({
      where: {
        tenantId: session.tenantId,
        storeId: store.id,
        archivedAt: null,
        id: { not: id },
        optionGroups: { some: { archivedAt: null } },
      },
      orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
      take: 200,
      select: {
        id: true,
        name: true,
        optionGroups: {
          where: { archivedAt: null },
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            title: true,
            kind: true,
            _count: { select: { options: { where: { archivedAt: null } } } },
          },
        },
      },
    }),
  ]);

  if (!product || product.storeId !== store.id) {
    notFound();
  }

  return (
    <ProductForm
      categories={categories}
      product={product}
      addonsCount={product.optionGroups.length}
      initialTab={(Array.isArray(aba) ? aba[0] : aba) === 'adicionais' ? 'adicionais' : 'dados'}
      imageSlot={
        <ProductImageUpload
          key="foto"
          productId={product.id}
          productName={product.name}
          currentImageUrl={
            product.imageAssetId ? tenantStoreAssetUrl(product.imageAssetId, 768) : product.imageUrl
          }
        />
      }
      addons={
        <ProductOptionGroupsEditor
          key="adicionais"
          productId={product.id}
          groups={product.optionGroups}
          copySources={otherProducts.map((other) => ({
            productId: other.id,
            productName: other.name,
            groups: other.optionGroups.map((group) => ({
              id: group.id,
              title: group.title,
              kind: group.kind,
              optionCount: group._count.options,
            })),
          }))}
        />
      }
    />
  );
}
