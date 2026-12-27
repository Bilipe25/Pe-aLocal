import { formatCurrency } from '@/lib/utils';
import type { PublicLoyaltyPromiseDto, PublicStorefrontOfferDto } from '@/types/storefront';

export type StorefrontBenefitKind = 'FREE_DELIVERY' | 'CART_DISCOUNT' | 'LOYALTY';

export interface StorefrontBenefit {
  key: string;
  kind: StorefrontBenefitKind;
  title: string;
  detail: string | null;
}

/** Quantas pílulas a faixa mostra; o resto fica na seção "Ofertas". */
export const MAX_STOREFRONT_BENEFITS = 3;

function minimumDetail(minSubtotal: number | undefined) {
  return minSubtotal && minSubtotal > 0 ? `acima de ${formatCurrency(minSubtotal)}` : null;
}

/**
 * Benefícios que valem para o pedido inteiro, na ordem em que o cliente mais
 * se importa: frete grátis, desconto no pedido, fidelidade. Ofertas de um
 * produto (combo, leve 3, preço promocional) continuam só na seção "Ofertas".
 */
export function buildStorefrontBenefits({
  offers,
  loyalty,
}: {
  offers: PublicStorefrontOfferDto[];
  loyalty?: PublicLoyaltyPromiseDto | null;
}): StorefrontBenefit[] {
  const automatic = offers.filter(
    (offer): offer is Extract<PublicStorefrontOfferDto, { kind: 'AUTOMATIC' }> =>
      offer.kind === 'AUTOMATIC',
  );
  // Só a entrega grátis mais fácil de alcançar: duas pílulas de frete confundem.
  const freeDelivery = automatic
    .filter((offer) => offer.technicalKind === 'FREE_DELIVERY')
    .sort((a, b) => (a.minSubtotal ?? 0) - (b.minSubtotal ?? 0))[0];
  const cartDiscounts = automatic.filter((offer) => offer.technicalKind === 'CART_FIXED_DISCOUNT');

  const benefits: StorefrontBenefit[] = [];
  if (freeDelivery) {
    benefits.push({
      key: `offer-${freeDelivery.id}`,
      kind: 'FREE_DELIVERY',
      title: 'Entrega grátis',
      detail: minimumDetail(freeDelivery.minSubtotal),
    });
  }
  for (const offer of cartDiscounts) {
    // "R$ 10,00 de desconto no pedido" não cabe na pílula: o "no pedido" desce.
    const title = offer.benefitLabel.replace(/ no pedido$/, '');
    const minimum = minimumDetail(offer.minSubtotal);
    benefits.push({
      key: `offer-${offer.id}`,
      kind: 'CART_DISCOUNT',
      title,
      detail:
        title === offer.benefitLabel ? minimum : minimum ? `no pedido ${minimum}` : 'no pedido',
    });
  }
  if (loyalty && loyalty.requiredOrders > 0) {
    benefits.push({
      key: 'loyalty',
      kind: 'LOYALTY',
      title: `Fidelidade: ${loyalty.rewardLabel}`,
      detail:
        loyalty.requiredOrders === 1
          ? 'no próximo pedido'
          : `a cada ${loyalty.requiredOrders} pedidos${
              loyalty.minimumEarningValue
                ? ` de ${formatCurrency(loyalty.minimumEarningValue)} ou mais`
                : ''
            }`,
    });
  }
  return benefits.slice(0, MAX_STOREFRONT_BENEFITS);
}

/** Aviso de quais pedidos valem ponto; `null` quando todos valem. */
export function loyaltyEarningNote(minimumEarningValue: number | null | undefined) {
  return minimumEarningValue && minimumEarningValue > 0
    ? `Só ganham ponto pedidos a partir de ${formatCurrency(minimumEarningValue)} em itens.`
    : null;
}

/** Diz por que o prêmio de produto virou desconto. */
export function replacedPrizeNote(productName: string) {
  return `No lugar de ${productName}, que saiu do cardápio.`;
}

/** "Seus 2 pedidos estão guardados", para a fidelidade pausada. */
export function savedOrdersNote(progress: number) {
  return progress === 1 ? 'Seu pedido está guardado.' : `Seus ${progress} pedidos estão guardados.`;
}

/** Texto do prêmio da fidelidade, igual ao da aba "Loja". */
export function loyaltyRewardLabel(program: {
  rewardType: 'FIXED_DISCOUNT' | 'PERCENT_DISCOUNT' | 'FREE_PRODUCT';
  rewardValue: number | null;
  percentageBasisPoints: number | null;
  freeProductNameSnapshot: string | null;
}) {
  if (program.rewardType === 'FIXED_DISCOUNT')
    return `${formatCurrency(program.rewardValue ?? 0)} de desconto`;
  if (program.rewardType === 'PERCENT_DISCOUNT')
    return `${(program.percentageBasisPoints ?? 0) / 100}% de desconto`;
  return `${program.freeProductNameSnapshot ?? 'produto'} grátis`;
}
