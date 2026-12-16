import { toast } from 'sonner';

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
  paymentMethod: string;
}) {
  const amount = (order.total / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
  const method = PAYMENT_METHOD_LABEL[order.paymentMethod] ?? 'o meio escolhido';
  return {
    title: `Confirmar ${amount} recebidos via ${method}?`,
    description: `Pedido #${order.orderNumber}. Confirme só depois de ver o valor na conta ou no caixa. O pedido será marcado como pago.`,
    confirmLabel: `Confirmar ${amount}`,
  };
}
