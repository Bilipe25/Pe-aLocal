import { MAX_SERVICE_FEE_BASIS_POINTS } from '@/domain/table-bill';
import type { TablePaymentMethod } from '@/types/table-bill';

export const TABLE_PAYMENT_LABEL: Record<TablePaymentMethod, string> = {
  PIX: 'Pix',
  CARD_IN_PERSON: 'Cartão',
  CASH: 'Dinheiro',
};

export function paymentLabel(method: string | null) {
  return method && Object.hasOwn(TABLE_PAYMENT_LABEL, method)
    ? TABLE_PAYMENT_LABEL[method as TablePaymentMethod]
    : 'Pagamento';
}

/** 1050 → "10,5". */
export function formatFeePercent(basisPoints: number) {
  return (basisPoints / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

/** "10,5" → 1050; nulo quando não dá para usar. */
export function parseFeePercent(value: string): number | null {
  const text = value.trim().replace(',', '.');
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return null;
  const basisPoints = Math.round(Number(text) * 100);
  return basisPoints > 0 && basisPoints <= MAX_SERVICE_FEE_BASIS_POINTS ? basisPoints : null;
}
