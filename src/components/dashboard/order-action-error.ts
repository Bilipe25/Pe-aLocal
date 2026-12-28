import { toast } from 'sonner';

import { getPaymentCollection } from '@/domain/orders/payment-collection';
import { formatCurrency } from '@/lib/utils';
import type { OrderModality, PaymentMethod, PaymentStatus } from '@/types';

/** Erros em que repetir a mesma ação tem chance real de dar certo. */
const RETRYABLE_CODES = new Set(['INTERNAL_ERROR', 'SERVICE_BUSY', 'NETWORK_ERROR']);

const GENERIC_REASON: Record<string, string> = {
  INTERNAL_ERROR: 'Algo falhou do nosso lado. O pedido não foi alterado.',
  SERVICE_BUSY: 'O sistema está com muito movimento. O pedido não foi alterado.',
  NETWORK_ERROR: 'Sem conexão com o servidor. Confira a internet; o pedido não foi alterado.',
};

/**
 * Aviso de erro de uma ação sobre um pedido, no meio do movimento: diz qual
 * pedido, o que não deu certo e, quando faz sentido, oferece "Tentar de novo".
 */
export function showOrderActionError({
  orderNumber,
  actionLabel,
  error,
  retry,
}: {
  orderNumber: number;
  /** Ação no infinitivo, terminando em "pedido": "marcar como pronto o pedido". */
  actionLabel: string;
  error: { code: string; message: string };
  retry?: () => void;
}) {
  const reason = GENERIC_REASON[error.code] ?? error.message;
  const canRetry = Boolean(retry) && RETRYABLE_CODES.has(error.code);
  toast.error(`Não deu para ${actionLabel} #${orderNumber}.`, {
    description: reason,
    duration: canRetry ? 12_000 : 8_000,
    ...(canRetry && retry ? { action: { label: 'Tentar de novo', onClick: retry } } : {}),
  });
}

export const NETWORK_ERROR = {
  code: 'NETWORK_ERROR',
  message: GENERIC_REASON.NETWORK_ERROR,
} as const;

const PAYMENT_METHOD_LABEL: Record<string, string> = {
  PIX: 'Pix',
  CASH: 'dinheiro',
  CARD_ON_DELIVERY: 'cartão',
  CARD_IN_PERSON: 'cartão',
};

/** "Confirmar R$ 54,90 recebidos via Pix?": evita confirmar o pedido errado. */
export function paymentConfirmationCopy(order: {
  orderNumber: number;
  total: number;
  /** Nula enquanto ninguém disse como a mesa pagou. */
  paymentMethod: string | null;
}) {
  const amount = formatCurrency(order.total);
  const method = order.paymentMethod ? PAYMENT_METHOD_LABEL[order.paymentMethod] : null;
  return {
    title: `Confirmar ${amount} recebidos${method ? ` via ${method}` : ''}?`,
    description: `Pedido #${order.orderNumber}. Confirme só depois de ver o valor na conta ou no caixa. O pedido será marcado como pago.`,
    confirmLabel: `Confirmar ${amount}`,
  };
}

/**
 * Pergunta feita ao concluir. Com dinheiro ou cartão a receber, vira "Recebeu
 * R$ 25,00?": o pagamento é registrado junto, uma vez só. Na mesa, servir não
 * recebe nada: a conta é fechada à parte.
 */
export function completionCopy(order: {
  orderNumber: number;
  modality: OrderModality;
  total: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  /** Troco calculado no servidor. */
  change?: number | null;
  courierName?: string | null;
}) {
  if (order.modality === 'DINE_IN') {
    return {
      title: `Pedido #${order.orderNumber} foi servido?`,
      description: 'Confirme depois de servir na mesa. Isto não registra o pagamento.',
      confirmLabel: 'Marcar como servido',
      cancelLabel: 'Ainda não',
    };
  }
  const pix = order.paymentMethod === 'PIX' && order.paymentStatus === 'PENDING';
  const collection = getPaymentCollection(order);
  if (!collection && !pix) {
    return {
      title: `Concluir o pedido #${order.orderNumber}?`,
      description: 'Confirme depois que o cliente receber o pedido.',
      confirmLabel: 'Concluir pedido',
      cancelLabel: 'Ainda não',
    };
  }
  const courier = order.modality === 'DELIVERY' ? order.courierName?.trim().split(/\s+/)[0] : null;
  const how = !collection
    ? 'no Pix. Confirme só depois de ver o valor na conta'
    : collection.method === 'CARD_ON_DELIVERY'
      ? 'no cartão'
      : order.change
        ? `em dinheiro. O cliente paga com ${formatCurrency(order.total + order.change)}: troco de ${formatCurrency(order.change)}`
        : 'em dinheiro, sem troco';
  return {
    title: `${courier ? `${courier} recebeu` : 'Recebeu'} ${formatCurrency(order.total)}?`,
    description: `Pedido #${order.orderNumber}, ${how}. Ao confirmar, o pedido é concluído e o pagamento fica registrado.`,
    confirmLabel: courier ? 'Sim, recebeu' : 'Sim, recebi',
    cancelLabel: 'Ainda não',
  };
}
