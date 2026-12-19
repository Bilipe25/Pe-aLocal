import type { OrderOperationalAction } from '@/domain/orders/order-workflow';

interface OrderActionPresentation {
  label: string;
  /** Rótulo curto para as colunas estreitas do computador. */
  compactLabel: string;

  /** Para avisos de erro: "Não deu para {errorVerb} #67." */
  errorVerb: string;
  /** Aviso mostrado quando o servidor confirma a ação. */
  successMessage: string;
  className: string;
}

export const ORDER_ACTION_PRESENTATION: Record<OrderOperationalAction, OrderActionPresentation> = {
  CONFIRM_ORDER: {
    label: 'Aceitar pedido',
    compactLabel: 'Aceitar pedido',
    errorVerb: 'aceitar o pedido',
    successMessage: 'Pedido aceito.',
    className: 'bg-brand-600 text-white hover:bg-brand-700',
  },
  START_PREPARATION: {
    label: 'Iniciar preparo',
    compactLabel: 'Iniciar preparo',
    errorVerb: 'iniciar o preparo do pedido',
    successMessage: 'Preparo iniciado.',
    className: 'bg-warning text-white hover:bg-warning/90',
  },
  MARK_ORDER_READY: {
    label: 'Marcar como pronto',
    compactLabel: 'Marcar pronto',
    errorVerb: 'marcar como pronto o pedido',
    successMessage: 'Pedido pronto.',
    className: 'bg-success text-white hover:bg-success/90',
  },
  DISPATCH_FOR_DELIVERY: {
    label: 'Despachar para entrega',
    compactLabel: 'Despachar',
    errorVerb: 'despachar o pedido',
    successMessage: 'Pedido saiu para entrega.',
    className: 'bg-info text-white hover:bg-info/90',
  },
  COMPLETE_PICKUP: {
    label: 'Concluir pedido',
    compactLabel: 'Concluir',
    errorVerb: 'concluir o pedido',
    successMessage: 'Pedido concluído.',
    className:
      'border border-border bg-surface text-text-primary hover:bg-surface-secondary shadow-none',
  },
  COMPLETE_DINE_IN: {
    label: 'Entregue na mesa',
    compactLabel: 'Entregue',
    errorVerb: 'marcar como entregue na mesa o pedido',
    successMessage: 'Pedido entregue na mesa.',
    className:
      'border border-border bg-surface text-text-primary hover:bg-surface-secondary shadow-none',
  },
  COMPLETE_DELIVERY: {
    label: 'Concluir pedido',
    compactLabel: 'Concluir',
    errorVerb: 'concluir o pedido',
    successMessage: 'Pedido concluído.',
    className:
      'border border-border bg-surface text-text-primary hover:bg-surface-secondary shadow-none',
  },
  CONFIRM_PAYMENT: {
    label: 'Confirmar pagamento',
    compactLabel: 'Confirmar pgto.',
    errorVerb: 'confirmar o pagamento do pedido',
    successMessage: 'Pagamento confirmado.',
    className: 'bg-info text-white hover:bg-info/90',
  },
};
