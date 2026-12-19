import { redirect } from 'next/navigation';

// Edição antiga de promoção. A promoção tem o mesmo ID na oferta nova, que é a usada
// no cardápio; editar por aqui sobrescreveria a versão nova.
export default async function LegacyPromotionEditPage({
  params,
}: {
  params: Promise<{ promotionId: string }>;
}) {
  const { promotionId } = await params;
  redirect(`/dashboard/offers/${encodeURIComponent(promotionId)}`);
}
