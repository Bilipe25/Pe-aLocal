import type { PaymentCollection } from '@/domain/orders/payment-collection';

/** Entregador que pode levar um pedido. */
export interface CourierOptionDTO {
  id: string;
  name: string;
  openDeliveries: number;
}

export interface CourierOpenDeliveryDTO {
  id: string;
  orderNumber: number;
  version: number;
  storeName: string;
  customerName: string | null;
  customerPhone: string | null;
  address: string | null;
  complement: string | null;
  reference: string | null;
  notes: string | null;
  items: { id: string; productName: string; quantity: number }[];
  promisedUntil: string | null;
  timeZone: string;
  /** O que cobrar na porta; nulo quando já está pago. */
  collection: PaymentCollection | null;
  /** O pagamento depende da loja: ainda não dá para concluir. */
  awaitingStorePayment: boolean;
}

export interface CourierDoneDeliveryDTO {
  id: string;
  orderNumber: number;
  region: string | null;
  deliveredAt: string;
  timeZone: string;
  cashReceived: number;
}

export interface CourierDeliveriesDTO {
  open: CourierOpenDeliveryDTO[];
  done: CourierDoneDeliveryDTO[];
}
