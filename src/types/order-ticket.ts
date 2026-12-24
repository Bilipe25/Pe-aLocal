import type { OrderModality, OrderStatus, PaymentMethodType, PaymentStatus } from '@prisma/client';

/** Só o que sai no papel da cozinha e do entregador. */
export interface OrderTicketDTO {
  /** Aviso de cancelado que vale só para os itens listados; o resto do pedido continua. */
  partialCancellation?: true;
  id: string;
  orderNumber: number;
  storeName: string;
  timeZone: string;
  status: OrderStatus;
  modality: OrderModality;
  tableLabel: string | null;
  createdAt: string;
  scheduledFor: string | null;
  notes: string | null;
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    notes: string | null;
    combo: { id: string; name: string } | null;
    options: Array<{ id: string; name: string; groupName: string | null }>;
  }>;
  /** Presente apenas em pedido de entrega. */
  delivery: {
    customerName: string | null;
    customerPhone: string | null;
    /** Endereço em uma linha, usado em pedidos antigos sem os campos separados. */
    fullAddress: string | null;
    street: string | null;
    number: string | null;
    complement: string | null;
    neighborhood: string | null;
    city: string | null;
    state: string | null;
    postalCode: string | null;
    reference: string | null;
    total: number;
    paymentMethod: PaymentMethodType;
    paymentStatus: PaymentStatus;
    /** Nota com que o cliente vai pagar em dinheiro, em centavos. */
    changeFor: number | null;
  } | null;
}
