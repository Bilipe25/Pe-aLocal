import type { OrderOperationalAction } from '@/domain/orders/order-workflow';

interface OrderActionPresentation {
  label: string;
  /** Usado quando o cartão está em coluna estreita, no tablet. */
  shortLabel?: string;
  /** Para avisos de erro: "Não deu para {errorVerb} #67." */
  errorVerb: string;
  /** Aviso mostrado quando o servidor confirma a ação. */
  successMessage: string;
  className: string;
}

/** Laranja só no aceite: é o que não pode passar despercebido. O resto avança a fila. */
const ACCEPT = 'bg-brand-600 text-white hover:bg-brand-700';
const ADVANCE = 'bg-garrafa-900 text-white hover:bg-garrafa-800';

export const ORDER_ACTION_PRESENTATION: Record<OrderOperationalAction, OrderActionPresentation> = {
  CONFIRM_ORDER: {
    label: 'Aceitar pedido',
    errorVerb: 'aceitar o pedido',
    successMessage: 'Pedido aceito.',
    className: ACCEPT,
  },
  START_PREPARATION: {
    label: 'Iniciar preparo',
    errorVerb: 'iniciar o preparo do pedido',
    successMessage: 'Preparo iniciado.',
    className: ADVANCE,
  },
  MARK_ORDER_READY: {
    label: 'Marcar pronto',
    errorVerb: 'marcar como pronto o pedido',
    successMessage: 'Pedido pronto.',
    className: ADVANCE,
  },
  DISPATCH_FOR_DELIVERY: {
    label: 'Saiu para entrega',
    shortLabel: 'Já saiu',
    errorVerb: 'despachar o pedido',
    successMessage: 'Pedido saiu para entrega.',
    className: ADVANCE,
  },
  COMPLETE_PICKUP: {
    label: 'Cliente retirou',
    errorVerb: 'concluir o pedido',
    successMessage: 'Pedido concluído.',
    className: ADVANCE,
  },
  COMPLETE_DINE_IN: {
    label: 'Marcar como servido',
    shortLabel: 'Servido',
    errorVerb: 'marcar como servido o pedido',
    successMessage: 'Pedido servido na mesa.',
    className: ADVANCE,
  },
  COMPLETE_DELIVERY: {
    label: 'Foi entregue',
    errorVerb: 'concluir o pedido',
    successMessage: 'Pedido concluído.',
    className: ADVANCE,
  },
  CONFIRM_PAYMENT: {
    label: 'Confirmar pagamento',
    shortLabel: 'Confirmar',
    errorVerb: 'confirmar o pagamento do pedido',
    successMessage: 'Pagamento confirmado.',
    className: ADVANCE,
  },
};
