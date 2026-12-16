import type { OrderOperationalAction } from '@/domain/orders/order-workflow';

interface OrderActionPresentation {
  label: string;
  /** Para avisos de erro: "Não deu para {errorVerb} #67." */
  errorVerb: string;
  /** Aviso mostrado quando o servidor confirma a ação. */
  successMessage: string;
  className: string;
}

export const ORDER_ACTION_PRESENTATION: Record<OrderOperationalAction, OrderActionPresentation> = {
  CONFIRM_ORDER: {
    label: 'Aceitar pedido',
    errorVerb: 'aceitar o pedido',
    successMessage: 'Pedido aceito.',
    className: 'bg-brand-600 text-white hover:bg-brand-700',
  },
  START_PREPARATION: {
    label: 'Iniciar preparo',
    errorVerb: 'iniciar o preparo do pedido',
    successMessage: 'Preparo iniciado.',
    className: 'bg-warning text-white hover:bg-warning/90',
  },
  MARK_ORDER_READY: {
    label: 'Marcar como pronto',
    errorVerb: 'marcar como pronto o pedido',
    successMessage: 'Pedido pronto.',
    className: 'bg-success text-white hover:bg-success/90',
  },
  DISPATCH_FOR_DELIVERY: {
    label: 'Despachar para entrega',
    errorVerb: 'despachar o pedido',
    successMessage: 'Pedido saiu para entrega.',
    className: 'bg-info text-white hover:bg-info/90',
  },
  COMPLETE_PICKUP: {
    label: 'Concluir pedido',
    errorVerb: 'concluir o pedido',
    successMessage: 'Pedido concluído.',
    className: 'bg-success text-white hover:bg-success/90',
  },
  COMPLETE_DINE_IN: {
    label: 'Entregue na mesa',
    errorVerb: 'marcar como entregue na mesa o pedido',
    successMessage: 'Pedido entregue na mesa.',
    className: 'bg-success text-white hover:bg-success/90',
  },
  COMPLETE_DELIVERY: {
    label: 'Concluir pedido',
    errorVerb: 'concluir o pedido',
    successMessage: 'Pedido concluído.',
    className: 'bg-success text-white hover:bg-success/90',
  },
  CONFIRM_PAYMENT: {
    label: 'Confirmar pagamento',
    errorVerb: 'confirmar o pagamento do pedido',
    successMessage: 'Pagamento confirmado.',
    className: 'bg-info text-white hover:bg-info/90',
  },
};
