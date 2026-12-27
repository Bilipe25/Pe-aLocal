/**
 * O que a equipe precisa cobrar do cliente na entrega ou retirada: valor e,
 * no dinheiro, o troco a levar. Só existe enquanto o pagamento está pendente.
 */
import type { OrderModality, PaymentMethod, PaymentStatus } from '@/types';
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
  if (order.paymentMethod === 'CARD_ON_DELIVERY' || order.paymentMethod === 'CARD_IN_PERSON') {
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

export interface PaymentLine {
  /** `review`: o cliente avisou que pagou e alguém precisa conferir. */
  tone: 'paid' | 'review' | 'problem' | 'neutral';
  text: string;
}

const PAID_LABEL: Record<PaymentMethod, string> = {
  PIX: 'Pago no Pix',
  CASH: 'Pago em dinheiro',
  CARD_ON_DELIVERY: 'Pago no cartão',
  CARD_IN_PERSON: 'Pago no cartão',
};

const COLLECT_AT: Record<OrderModality, string> = {
  DELIVERY: 'na entrega',
  PICKUP: 'no balcão',
  DINE_IN: 'na mesa',
};

/** A única linha de pagamento do cartão. `change` já vem calculado do servidor. */
export function getPaymentLine(order: {
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  modality: OrderModality;
  change?: number | null;
}): PaymentLine {
  switch (order.paymentStatus) {
    case 'PAID':
      return { tone: 'paid', text: PAID_LABEL[order.paymentMethod] };
    case 'CUSTOMER_REPORTED_PAID':
      return { tone: 'review', text: 'Pix para conferir' };
    case 'FAILED':
      return { tone: 'problem', text: 'Pagamento não identificado' };
    case 'CANCELLED':
      return { tone: 'neutral', text: 'Pagamento cancelado' };
    case 'REFUNDED':
      return { tone: 'neutral', text: 'Pagamento devolvido' };
    case 'PENDING':
      break;
  }
  if (order.paymentMethod === 'PIX') return { tone: 'neutral', text: 'Aguardando Pix' };
  if (order.paymentMethod !== 'CASH') {
    return { tone: 'neutral', text: `Cartão · receber ${COLLECT_AT[order.modality]}` };
  }
  if (order.change) {
    return { tone: 'neutral', text: `Dinheiro · troco de ${formatCurrency(order.change)}` };
  }
  // Na mesa ninguém informa troco no pedido: a conta é fechada depois.
  return {
    tone: 'neutral',
    text: order.modality === 'DINE_IN' ? 'Dinheiro · receber na mesa' : 'Dinheiro · sem troco',
  };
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
