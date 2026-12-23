import type {
  OrderCancellationReasonCode,
  OrderModality,
  OrderStatus,
  PaymentStatus,
} from '@prisma/client';

export interface CustomerOrderTrackingStateDTO {
  orderNumber: number;
  modality: OrderModality;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  version: number;
  statusChangedAt: string;
  updatedAt: string;
  estimate: {
    label: string;
    minAt: string;
    maxAt: string;
    /** Janela escolhida pelo cliente em um pedido agendado. */
    scheduled?: boolean;
    /** A janela já passou e o pedido segue aberto: a tela avisa o atraso. */
    late?: boolean;
  } | null;
  cancellationMessage: string | null;
  cancellationReasonCode?: OrderCancellationReasonCode | null;
  itemsSummary?: string | null;
  totalCents?: number | null;
  items?: Array<{
    productId?: string;
    productName: string;
    unitPrice: number;
    quantity: number;
  }> | null;
}

/** Pix automático de um pedido que ainda não foi pago. */
export interface CustomerOrderPixDTO {
  creationStatus: 'PENDING' | 'CREATED' | 'RETRYABLE_ERROR' | 'FAILED';
  qrCode: string | null;
  /** Quanto faltava, pelo relógio do servidor, no momento da resposta. */
  remainingSeconds: number | null;
}

/** Pedido na aba Pedidos: o acompanhamento e o que os cartões mostram. */
export interface CustomerOrderSummaryDTO extends CustomerOrderTrackingStateDTO {
  createdAt?: string;
  image?: { assetId: string | null; url: string | null } | null;
  forecast?: { minAt: string; maxAt: string; scheduled: boolean } | null;
  /** LATE: passou da previsão. STALE: parado há mais de 2 horas depois dela. Só exibição. */
  delay?: 'LATE' | 'STALE' | null;
  pix?: CustomerOrderPixDTO | null;
  /** Canal ao vivo do pedido em andamento. */
  channelName?: string | null;
}

export interface CustomerOrderTrackingSignalDTO {
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  version: number;
  timestamp: number;
}

export interface CustomerOrderEventDTO {
  status: OrderStatus;
  label: string;
  timestamp: string;
  completed: boolean;
  current: boolean;
}

export interface CustomerOrderItemDetailDTO {
  id: string;
  productId?: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  notes?: string | null;
  itemTotal: number;
  imageUrl?: string | null;
  imageAssetId?: string | null;
  options: Array<{
    optionName: string;
    optionPrice: number;
  }>;
}

export interface CustomerOrderDetailsDTO {
  orderNumber: number;
  status: OrderStatus;
  statusLabel: string;
  statusChangedAt: string;
  createdAt: string;
  modality: OrderModality;
  paymentMethod: string;
  paymentStatus: PaymentStatus;
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
  deliveryAddress?: string | null;
  events: CustomerOrderEventDTO[];
  items: CustomerOrderItemDetailDTO[];
}
