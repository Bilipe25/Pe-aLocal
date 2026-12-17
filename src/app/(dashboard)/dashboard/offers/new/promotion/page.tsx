import { PageHeader } from '@/components/shared/page-header';
import { CanonicalOfferForm } from '@/features/offers/components/canonical-offer-form';
import { getOfferEditorProducts } from '@/server/services/offer.service';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { isActiveStoreFeatureIncluded } from '@/server/services/store-feature-gate';

export const metadata = { title: 'Criar promoção' };

export default async function NewPromotionPage({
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
  // Vindo do assistente: o formulário já abre com o produto escolhido.
  const requested = query.products?.split(',')[0];
  const initialProductIds =
    requested && products.some((product) => product.id === requested) ? [requested] : [];
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Criar promoção"
        description="Preço promocional do produto-base com agenda simples."
        backHref="/dashboard/offers/new"
      />
      <CanonicalOfferForm
        products={products}
        initialKind="PRODUCT_FIXED_PRICE"
        initialProductIds={initialProductIds}
      />
    </div>
  );
}
