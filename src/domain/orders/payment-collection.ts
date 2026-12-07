/**
 * O que a equipe precisa cobrar do cliente na entrega ou retirada: valor e,
 * no dinheiro, o troco a levar. Só existe enquanto o pagamento está pendente.
 */
import type { PaymentMethod, PaymentStatus } from '@/types';
import { formatCurrency } from '@/lib/utils';

export interface PaymentCollection {
  method: 'CASH' | 'CARD_ON_DELIVERY';
  /** Valor a receber, em centavos. */
  amount: number;
  /** Nota com que o cliente vai pagar, em centavos (só dinheiro). */
  changeFor: number | null;
  /** Troco a levar, em centavos. */
  change: number;
}

export function getPaymentCollection(order: {
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  total: number;
  changeFor?: number | null;
}): PaymentCollection | null {
  if (order.paymentStatus !== 'PENDING') return null;
  if (order.paymentMethod === 'CARD_ON_DELIVERY') {
    return { method: 'CARD_ON_DELIVERY', amount: order.total, changeFor: null, change: 0 };
  }
  if (order.paymentMethod !== 'CASH') return null;
  const changeFor = order.changeFor && order.changeFor > order.total ? order.changeFor : null;
  return {
    method: 'CASH',
    amount: order.total,
    changeFor,
    change: changeFor ? changeFor - order.total : 0,
  };
}

/** Frase curta para o card: "Receber R$ 39,90 · levar troco de R$ 10,10". */
export function formatPaymentCollection(collection: PaymentCollection): string {
  if (collection.method === 'CARD_ON_DELIVERY') {
    return `Cobrar ${formatCurrency(collection.amount)} no cartão`;
  }
  return collection.change > 0
    ? `Receber ${formatCurrency(collection.amount)} · levar troco de ${formatCurrency(collection.change)}`
    : `Receber ${formatCurrency(collection.amount)} · sem troco`;
}

/** Texto da confirmação de conclusão. */
export function describePaymentCollectionOnCompletion(collection: PaymentCollection): string {
  if (collection.method === 'CARD_ON_DELIVERY') {
    return `Cobre ${formatCurrency(collection.amount)} no cartão. Ao concluir, o pagamento fica registrado como recebido.`;
  }
  const amount = formatCurrency(collection.amount);
  return collection.change > 0 && collection.changeFor
    ? `Receba ${amount} em dinheiro. O cliente paga com ${formatCurrency(collection.changeFor)}: troco de ${formatCurrency(collection.change)}. Ao concluir, o pagamento fica registrado como recebido.`
    : `Receba ${amount} em dinheiro, sem troco. Ao concluir, o pagamento fica registrado como recebido.`;
}
