import { PageHeader } from '@/components/shared/page-header';
import { CanonicalOfferForm } from '@/features/offers/components/canonical-offer-form';
import {
  getCanonicalOfferForActiveStore,
  getOfferEditorProducts,
} from '@/server/services/offer.service';
import { FeatureNotIncluded } from '@/components/dashboard/feature-not-included';
import { isActiveStoreFeatureIncluded } from '@/server/services/store-feature-gate';
export const metadata = { title: 'Editar oferta' };
export default async function EditOfferPage({ params }: { params: Promise<{ offerId: string }> }) {
  if (!(await isActiveStoreFeatureIncluded('combosPromotions'))) {
    return <FeatureNotIncluded feature="combosPromotions" />;
  }
  const [{ offer }, { products }] = await Promise.all([
    getCanonicalOfferForActiveStore((await params).offerId),
    getOfferEditorProducts(),
  ]);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Editar oferta"
        description="Revise as condições antes de salvar. Pedidos anteriores preservam seus valores."
        backHref="/dashboard/offers"
      />
      <CanonicalOfferForm
        products={products.map((p) => ({
          id: p.id,
          name: p.name,
          basePrice: p.basePrice,
          isAvailable: p.isAvailable,
          isSoldOut: p.isSoldOut,
          categoryName: p.category.name,
        }))}
        offer={{
          id: offer.id,
          version: offer.version,
          kind: offer.kind,
          name: offer.name,
          description: offer.description,
          imageAssetId: offer.imageAssetId,
          isActive: offer.isActive,
          modalities: offer.modalities,
          fixedPrice:
            offer.combo?.fixedPrice ??
            offer.productPrice?.fixedPrice ??
            offer.quantityPrice?.groupFixedPrice ??
            0,
          productId:
            offer.productPrice?.productId ??
            offer.quantityPrice?.productId ??
            offer.bogo?.productId ??
            null,
          requiredQuantity: offer.quantityPrice?.requiredQuantity,
          buyQuantity: offer.bogo?.buyQuantity,
          getQuantity: offer.bogo?.getQuantity,
          discountValue: offer.cartDiscount?.value,
          minSubtotal: offer.cartDiscount?.minSubtotal ?? offer.freeDelivery?.minSubtotal,
          maxApplicationsPerOrder: offer.maxApplicationsPerOrder,
          maxTotalUses: offer.maxTotalUses,
          maxUsesPerCustomer: offer.maxUsesPerCustomer,
          startsOn: offer.startsOn?.toISOString().slice(0, 10) ?? null,
          endsOnExclusive: offer.endsOnExclusive?.toISOString().slice(0, 10) ?? null,
          weekdays: offer.weekdays,
          startMinute: offer.startMinute,
          endMinuteExclusive: offer.endMinuteExclusive,
          groups: offer.combo?.groups.map((g) => ({
            name: g.name,
            quantity: g.quantity,
            choices: g.choices.map((c) => ({ productId: c.productId, priceDelta: c.priceDelta })),
          })),
        }}
      />
    </div>
  );
}
