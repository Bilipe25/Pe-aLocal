import type {
  OrderChangeSource,
  OrderModality,
  OrderOrigin,
  OrderPrintCopy,
  OrderPrintStatus,
  OrderStatus,
  PaymentMethodType,
  PaymentStatus,
} from '@prisma/client';

import type { CheckoutQuoteAdjustmentType } from '@/types/storefront';

export interface OrderQueueFilters {
  date?: string;
  status?: OrderStatus;
  statuses?: OrderStatus[];
  paymentStatus?: PaymentStatus;
  modality?: OrderModality;
  query?: string;
  cursor?: string;
  pageSize: number;
}

export type OrderBoardLaneKey = 'NEW' | 'PREPARATION' | 'READY_AND_DELIVERY' | 'FINISHED';

/** `TO_COLLECT`: "A receber", tudo o que ainda não entrou, em qualquer forma de pagamento. */
export type OrderBoardPaymentFilter = PaymentStatus | 'TO_COLLECT';

export interface OrderBoardFilters {
  localDate: string;
  statuses?: OrderStatus[];
  paymentStatus?: OrderBoardPaymentFilter;
  modality?: OrderModality;
  query?: string;
  onlyActive?: boolean;
  delayedOnly?: boolean;
}

export interface OrderOperationalSlaConfigDTO {
  enabled: boolean;
  enabledAt: string | null;
  warningMinutes: number;
  criticalMinutes: number;
}

export interface OrderBoardItemPreviewDTO {
  id: string;
  productName: string;
  quantity: number;
  notes: string | null;
  /** Adicionais escolhidos, sem o nome do grupo. */
  options?: string[];
}

export interface OrderQueueItemDTO {
  id: string;
  orderNumber: number;
  customerDisplayName: string;
  origin?: OrderOrigin | null;
  modality: OrderModality;
  diningTableLabel: string | null;
  paymentMethod: PaymentMethodType;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  total: number;
  /** Nota com que o cliente vai pagar em dinheiro, em centavos. */
  changeFor?: number | null;
  itemCount: number;
  createdAt: string;
  statusChangedAt: string;
  stageStartedAt: string;
  stageElapsedMinutes?: number;
  stageAlertThresholdMinutes?: number | null;
  stageLabel: string;
  stageAlerts: OrderOperationalAlertDTO[];
  nextActionLabel: string | null;
  version: number;
  hasCustomerNotes: boolean;
  hasOperationalAlert: boolean;
}

export interface OrderBoardItemDTO extends OrderQueueItemDTO {
  /** Troco a levar, em centavos, calculado no servidor; null quando não há. */
  change?: number | null;
  /** Primeiro nome de quem está levando. */
  courierName?: string | null;
  /** Observações do cliente no pedido e nos itens. */
  customerNotes?: string[];
  itemPreview: OrderBoardItemPreviewDTO[];
  promisedFulfillmentMinAt: string | null;
  promisedFulfillmentMaxAt: string | null;
  /** Início do horário agendado pelo cliente; null para pedido imediato. */
  scheduledFor?: string | null;
}

/** Pedidos agendados ainda fora das colunas operacionais (faltando mais de 1 h). */
export interface OrderBoardScheduledDTO {
  items: OrderBoardItemDTO[];
  total: number;
}

export interface OrderBoardLaneDTO {
  key: OrderBoardLaneKey;
  items: OrderBoardItemDTO[];
  total: number;
  nextCursor: string | null;
}

export interface OrderBoardSummaryDTO {
  newCount: number;
  preparingCount: number;
  readyCount: number;
  deliveryCount: number;
  delayedCount: number;
}

/** Quantos pedidos cada filtro rápido mostra, já somado aos outros filtros ligados. */
export interface OrderBoardFilterCountsDTO {
  all: number;
  delivery: number;
  pickup: number;
  toCollect: number;
}

/** Dia do Histórico, sem olhar o filtro de concluídos ou cancelados. */
export interface OrderHistorySummaryDTO {
  completed: number;
  cancelled: number;
  /** Vendas do dia, em centavos, como na Visão geral; null para quem não vê relatórios. */
  salesTotal: number | null;
}

/** Pedidos abertos há mais de 24 h. */
export interface StaleOrdersDTO {
  /** Saíram para entrega e já estão pagos: falta só concluir. */
  ready: OrderBoardItemDTO[];
  readyTotal: number;
  pending: OrderBoardItemDTO[];
  pendingTotal: number;
}

export interface OrderBoardSnapshotDTO {
  summary: OrderBoardSummaryDTO;
  history?: OrderHistorySummaryDTO;
  filterCounts?: OrderBoardFilterCountsDTO;
  lanes: Record<OrderBoardLaneKey, OrderBoardLaneDTO>;
  operationalSla: OrderOperationalSlaConfigDTO;
  scheduled?: OrderBoardScheduledDTO;
  /**
   * Pedidos em aberto há mais de 24 h, fora das colunas. Sem busca vem só o total,
   * o mesmo da página de antigos; com busca vêm os encontrados.
   */
  stale?: OrderBoardScheduledDTO;
}

export interface OrderOperationalAlertDTO {
  code:
    | 'ACCEPTANCE_OVERDUE'
    | 'PREPARATION_OVERDUE'
    | 'READY_WAITING_PICKUP'
    | 'READY_WAITING_DISPATCH'
    | 'DELIVERY_OVERDUE'
    | 'PAYMENT_REVIEW_REQUIRED'
    | 'PAYMENT_OVERDUE';
  label: string;
  severity: 'warning' | 'critical';
}

export interface OrderQueuePageDTO {
  items: OrderQueueItemDTO[];
  nextCursor: string | null;
  activeOrderCount: number | null;
  hasAbnormalActiveVolume: boolean;
}

export interface OrderNotificationSignalDTO {
  eventId: string;
  orderId: string;
  orderNumber: number;
  isNew: boolean;
  createdAt: string;
}

export interface OrderNotificationSignalsDTO {
  items: OrderNotificationSignalDTO[];
  processedEventIds: string[];
  nextCursor: string;
  hasMore: boolean;
}

export interface OrderAllowedActionsDTO {
  accept: boolean;
  startPreparation: boolean;
  markReady: boolean;
  dispatch: boolean;
  /** Escolher ou trocar o entregador de um pedido que já saiu. */
  assignCourier?: boolean;
  complete: boolean;
  cancel: boolean;
  /** Pago pelo Pix automático: reembolsa no Mercado Pago e cancela. */
  refundOnlineAndCancel?: boolean;
  confirmPayment: boolean;
  markPaymentFailed: boolean;
  retryPayment: boolean;
  refundPayment: boolean;
  /** Loja com o Fechamento do dia: pergunta como o dinheiro voltou. */
  askRefundMethod?: boolean;
  undo: boolean;
  viewCustomerContact: boolean;
  viewPaymentDetails: boolean;
  viewHistory: boolean;
  addInternalNote: boolean;
}

export interface OrderInternalNoteDTO {
  id: string;
  body: string;
  authorName: string;
  createdAt: string;
}

export interface OrderInternalNotesPageDTO {
  items: OrderInternalNoteDTO[];
  nextCursor: string | null;
}

export interface PaymentHistoryItemDTO {
  id: string;
  action: string;
  previousStatus: PaymentStatus;
  nextStatus: PaymentStatus;
  actorName: string;
  source: OrderChangeSource;
  reasonCode: string | null;
  note: string | null;
  createdAt: string;
}

export interface OrderHistoryItemDTO {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorName: string;
  source: OrderChangeSource;
  reasonCode: string | null;
  note: string | null;
  isUndo: boolean;
  versionFrom: number | null;
  versionTo: number | null;
  createdAt: string;
}

export interface OrderHistoryPageDTO {
  items: OrderHistoryItemDTO[];
  nextCursor: string | null;
}

export interface OrderDetailsDTO {
  id: string;
  orderNumber: number;
  origin?: OrderOrigin | null;
  createdBy?: { id: string; name: string } | null;
  /** Quem está levando ou levou o pedido. */
  courier?: { id: string; name: string } | null;
  customer: {
    name: string;
    phone: string | null;
    /** Anotação interna e marcadores da ficha (só para a equipe). */
    profile?: { note: string | null; tags: string[]; blocked: boolean } | null;
  };
  modality: OrderModality;
  diningTable: {
    label: string | null;
  };
  delivery: {
    address: string | null;
    zoneName: string | null;
    street: string | null;
    number: string | null;
    neighborhood: string | null;
    city: string | null;
    state: string | null;
    postalCode: string | null;
    /** Distância em linha reta quando a taxa foi por km. */
    distanceMeters?: number | null;
  };
  /** Avaliação deixada pelo cliente depois da entrega. */
  review?: { rating: number; comment: string | null; createdAt: string } | null;
  items: Array<{
    id: string;
    productName: string;
    unitPrice: number;
    quantity: number;
    notes: string | null;
    itemTotal: number;
    offerGroup: { id: string; name: string; position: number } | null;
    options: Array<{ id: string; name: string; price: number; groupName: string | null }>;
  }>;
  totals: {
    subtotal: number;
    discount: number;
    deliveryFee: number;
    total: number;
    adjustments: Array<{
      id: string;
      type: CheckoutQuoteAdjustmentType;
      label: string;
      amount: number;
    }>;
  };
  payment: {
    method: PaymentMethodType;
    status: PaymentStatus;
    changeFor: number | null;
    /** Troco a levar, em centavos, calculado no servidor enquanto há o que receber. */
    change: number | null;
    amount: number | null;
    paidAt: string | null;
    reportedAt: string | null;
    failedAt: string | null;
    failureReasonCode: string | null;
    cancelledAt: string | null;
    refundedAt: string | null;
    refundReasonCode: string | null;
    refundAmount: number | null;
    /** Id da order no Mercado Pago (Pix automático). */
    providerOrderId?: string | null;
  };
  status: OrderStatus;
  promisedFulfillmentMinAt: string | null;
  promisedFulfillmentMaxAt: string | null;
  scheduledFor?: string | null;
  acceptedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  customerNotes: string | null;
  cancellation: {
    reasonCode: string | null;
    note: string | null;
    cancelledAt: string | null;
  };
  recentHistory: OrderHistoryItemDTO[];
  recentPaymentHistory: PaymentHistoryItemDTO[];
  /** Vias já mandadas para a impressora. */
  prints?: Array<{
    copy: OrderPrintCopy;
    status: OrderPrintStatus;
    printCount: number;
    at: string;
  }>;
  version: number;
  createdAt: string;
  statusChangedAt: string;
  lastChangedBy: string | null;
  operational: {
    stageLabel: string;
    stageStartedAt: string;
    elapsedMinutes: number;
    alerts: OrderOperationalAlertDTO[];
    durations: {
      acceptanceMinutes: number | null;
      preparationMinutes: number | null;
      readyMinutes: number | null;
      deliveryMinutes: number | null;
      totalMinutes: number;
    };
  };
  operationalSla: OrderOperationalSlaConfigDTO;
  allowedActions: OrderAllowedActionsDTO;
}

export interface DailyOrderMetricsDTO {
  financialMetricsVisible: boolean;
  /** Pedidos que formam as vendas: sem cancelados, devolvidos e Pix online não pago. */
  orderCount: number;
  activeCount: number;
  completedCount: number;
  cancelledCount: number;
  grossSales: number | null;
  paidRevenue: number | null;
  pendingRevenue: number | null;
  averageTicket: number | null;
  pendingPaymentCount: number | null;
  averageAcceptanceMinutes: number | null;
  averagePreparationMinutes: number | null;
}

export interface ActiveOrderCountsDTO {
  total: number;
  pending: number;
  preparing: number;
  ready: number;
  /** Passaram do fim da previsão prometida. */
  late: number;
  /** Em aberto há mais de 24 h, fora das colunas da Central. */
  stale: number;
  /** Agendados que ainda não entraram no quadro. */
  scheduled: number;
}
