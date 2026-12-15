import { PageHeader } from '@/components/shared/page-header';
import { CanonicalOfferForm } from '@/features/offers/components/canonical-offer-form';
import { getOfferEditorProducts } from '@/server/services/offer.service';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { isActiveStoreFeatureIncluded } from '@/server/services/store-feature-gate';

export const metadata = { title: 'Criar combo' };

export default async function NewComboPage({
  searchParams,
}: {
  searchParams: Promise<{ products?: string }>;
}) {
  if (!(await isActiveStoreFeatureIncluded('combosPromotions'))) {
    return <FeatureNotIncluded feature="combosPromotions" />;
  }
  const query = await searchParams;
  const data = await getOfferEditorProducts();
  const products = data.products.map((product) => ({
    id: product.id,
    name: product.name,
    basePrice: product.basePrice,
    isAvailable: product.isAvailable,
    isSoldOut: product.isSoldOut,
    categoryName: product.category.name,
  }));
  const allowedProductIds = new Set(products.map((product) => product.id));
  const initialProductIds = [...new Set((query.products ?? '').split(','))]
    .filter((productId) => allowedProductIds.has(productId))
    .slice(0, 10);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Criar combo"
        description="Componentes reais, preço especial e agenda local."
        backHref="/dashboard/offers/new"
      />
      <CanonicalOfferForm
        products={products}
        initialProductIds={initialProductIds}
        initialKind="COMBO_FIXED"
      />
    </div>
  );
}
