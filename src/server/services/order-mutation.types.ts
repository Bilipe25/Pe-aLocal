import type { OrderStatus, PaymentStatus } from '@prisma/client';

export interface OrderMutationContext {
  tenantId: string;
  storeId: string;
  userId: string;
  userName: string;
  canConfirmPayment: boolean;
  canRefundPayment: boolean;
  /** Limita a mudança aos pedidos que estão no nome deste entregador. */
  onlyCourierId?: string;
  pendingId?: string;
  originalMethod?: import('@prisma/client').PaymentMethodType;
  cashHolder?: 'courier' | 'store';
  /** Forma com que o cliente pagou de fato, já conferida com as formas ativas da loja. */
  receiptMethod?: import('@prisma/client').PaymentMethodType;
  /** Pedido do garçom: só vale se entrar neste atendimento da mesa. */
  expectedDiningSessionId?: string;
}

export interface OrderMutationResult {
  orderId: string;
  storeId: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  version: number;
  paymentUpdated: boolean;
  outboxEventIds: string[];
  /** Entregador cuja lista mudou com esta operação. */
  courier?: { tenantId: string; userId: string };
}

export interface OrderStatusMutationResult extends OrderMutationResult {
  statusChangedAt: Date;
}
