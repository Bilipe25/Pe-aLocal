import { validatePixKey, type PixKeyKind } from '@/lib/brazil';
import type { OrderModality, PaymentMethod } from '@/types';

export interface ReceiptSettings {
  acceptsPix: boolean;
  acceptsCash: boolean;
  acceptsCardInPerson: boolean;
  acceptsCardOnDelivery: boolean;
  pixKeyType: PixKeyKind | null;
  pixKey: string | null;
}

export type ReceiptMethodsByModality = Record<OrderModality, PaymentMethod[]>;

/** Formas com que a loja recebe hoje em cada tipo de pedido. Pix exige uma chave válida. */
export function activeReceiptMethods(
  settings: ReceiptSettings | null | undefined,
  modality: OrderModality,
): PaymentMethod[] {
  if (!settings) return [];
  const pix =
    settings.acceptsPix &&
    settings.pixKeyType !== null &&
    settings.pixKey !== null &&
    validatePixKey(settings.pixKeyType, settings.pixKey);
  const card = modality === 'DELIVERY' ? 'CARD_ON_DELIVERY' : 'CARD_IN_PERSON';
  const acceptsCard =
    modality === 'DELIVERY' ? settings.acceptsCardOnDelivery : settings.acceptsCardInPerson;
  return [
    ...(pix ? (['PIX'] as const) : []),
    ...(acceptsCard ? [card as PaymentMethod] : []),
    ...(settings.acceptsCash ? (['CASH'] as const) : []),
  ];
}

export function receiptMethodsByModality(
  settings: ReceiptSettings | null | undefined,
): ReceiptMethodsByModality {
  return {
    PICKUP: activeReceiptMethods(settings, 'PICKUP'),
    DELIVERY: activeReceiptMethods(settings, 'DELIVERY'),
    DINE_IN: activeReceiptMethods(settings, 'DINE_IN'),
  };
}

const isCard = (method: PaymentMethod) =>
  method === 'CARD_ON_DELIVERY' || method === 'CARD_IN_PERSON';

/**
 * O que oferecer ao receber: as formas ativas e a combinada no pedido, que vale
 * mesmo se a loja a desligou depois. Sempre dinheiro, Pix e cartão, nesta ordem.
 */
export function receiptOptions(
  active: readonly PaymentMethod[],
  agreed: PaymentMethod | null,
): PaymentMethod[] {
  const card = agreed && isCard(agreed) ? agreed : active.find(isCard);
  return [
    ...(['CASH', 'PIX'] as const).filter((method) => method === agreed || active.includes(method)),
    ...(card ? [card] : []),
  ];
}

export const RECEIPT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: 'Dinheiro',
  PIX: 'Pix',
  CARD_ON_DELIVERY: 'Cartão',
  CARD_IN_PERSON: 'Cartão',
};
