/**
 * Os três estados que o lojista vê, montados com os dois campos do produto.
 *
 * - À venda: aparece no cardápio e pode ser pedido.
 * - Esgotado: continua no cardápio com o aviso, mas não dá para pedir.
 * - Pausado: some do cardápio. Vence o esgotado quando os dois estão ligados,
 *   porque o cliente não vê o produto de qualquer jeito.
 */
export type ProductAvailabilityState = 'on-sale' | 'sold-out' | 'paused';

export function getProductAvailabilityState(product: {
  isAvailable: boolean;
  isSoldOut: boolean;
}): ProductAvailabilityState {
  if (!product.isAvailable) return 'paused';
  return product.isSoldOut ? 'sold-out' : 'on-sale';
}

export function availabilityPatch(state: ProductAvailabilityState) {
  return {
    isAvailable: state !== 'paused',
    isSoldOut: state === 'sold-out',
  };
}

export const PRODUCT_AVAILABILITY_OPTIONS: Array<{
  value: ProductAvailabilityState;
  label: string;
  description: string;
}> = [
  {
    value: 'on-sale',
    label: 'À venda',
    description: 'Aparece no cardápio e pode ser pedido.',
  },
  {
    value: 'sold-out',
    label: 'Esgotado',
    description: 'Continua no cardápio com o aviso, mas não dá para pedir.',
  },
  {
    value: 'paused',
    label: 'Pausado',
    description: 'Some do cardápio até você voltar a mostrar.',
  },
];
