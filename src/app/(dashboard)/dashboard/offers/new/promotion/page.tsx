import { PageHeader } from '@/components/shared/page-header';
import { CanonicalOfferForm } from '@/features/offers/components/canonical-offer-form';
import { getOfferEditorProducts } from '@/server/services/offer.service';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { isActiveStoreFeatureIncluded } from '@/server/services/store-feature-gate';

export const metadata = { title: 'Criar promoção' };

export default async function NewPromotionPage() {
  if (!(await isActiveStoreFeatureIncluded('combosPromotions'))) {
    return <FeatureNotIncluded feature="combosPromotions" />;
  }
  const data = await getOfferEditorProducts();
  const products = data.products.map((product) => ({
    id: product.id,
    name: product.name,
    basePrice: product.basePrice,
    isAvailable: product.isAvailable,
    isSoldOut: product.isSoldOut,
    categoryName: product.category.name,
  }));
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Criar promoção"
        description="Preço promocional do produto-base com agenda simples."
        backHref="/dashboard/offers/new"
      />
      <CanonicalOfferForm products={products} initialKind="PRODUCT_FIXED_PRICE" />
    </div>
  );
}
