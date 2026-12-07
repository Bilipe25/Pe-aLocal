import type { OrderOperationalAction } from '@/domain/orders/order-workflow';

interface OrderActionPresentation {
  label: string;
  /** Aviso mostrado quando o servidor confirma a ação. */
  successMessage: string;
  className: string;
}

export const ORDER_ACTION_PRESENTATION: Record<OrderOperationalAction, OrderActionPresentation> = {
  CONFIRM_ORDER: {
    label: 'Aceitar pedido',
    successMessage: 'Pedido aceito.',
    className: 'bg-brand-600 text-white hover:bg-brand-700',
  },
  START_PREPARATION: {
    label: 'Iniciar preparo',
    successMessage: 'Preparo iniciado.',
    className: 'bg-warning text-white hover:bg-warning/90',
  },
  MARK_ORDER_READY: {
    label: 'Marcar como pronto',
    successMessage: 'Pedido pronto.',
    className: 'bg-success text-white hover:bg-success/90',
  },
  DISPATCH_FOR_DELIVERY: {
    label: 'Despachar para entrega',
    successMessage: 'Pedido saiu para entrega.',
    className: 'bg-info text-white hover:bg-info/90',
  },
  COMPLETE_PICKUP: {
    label: 'Concluir pedido',
    successMessage: 'Pedido concluído.',
    className: 'bg-success text-white hover:bg-success/90',
  },
  COMPLETE_DINE_IN: {
    label: 'Entregue na mesa',
    successMessage: 'Pedido entregue na mesa.',
    className: 'bg-success text-white hover:bg-success/90',
  },
  COMPLETE_DELIVERY: {
    label: 'Concluir pedido',
    successMessage: 'Pedido concluído.',
    className: 'bg-success text-white hover:bg-success/90',
  },
  CONFIRM_PAYMENT: {
    label: 'Confirmar pagamento',
    successMessage: 'Pagamento confirmado.',
    className: 'bg-info text-white hover:bg-info/90',
  },
};
