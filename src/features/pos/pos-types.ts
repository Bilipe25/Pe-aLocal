import type { CustomerStaffProfile } from '@/components/shared/customer-staff-notes';
import type { getPosManualDiscountReport } from '@/server/services/pos-operations.service';
import type { getPosWorkspace } from '@/server/services/pos-order.service';

export type Workspace = Awaited<ReturnType<typeof getPosWorkspace>>;
export type PosManualDiscountReport = Awaited<ReturnType<typeof getPosManualDiscountReport>>;
export type Product = Workspace['products'][number];
export type Offer = Workspace['offers'][number];

export interface PosDraftSummary {
  id: string;
  version: number;
  modality: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  customerName: string;
  itemCount: number;
  expiresAt: Date;
  updatedAt: Date;
  createdByName: string;
  terminal: { id: string; name: string; isActive: boolean } | null;
}

export interface PosCustomerLookup {
  id: string;
  name: string;
  phone: string;
  completedOrders: number;
  totalSpent: number;
  lastOrderAt: Date | string | null;
  classification: 'NEW' | 'RECURRING' | 'LAPSED' | null;
  mostOrderedProductName: string | null;
  mostOrderedCount: number;
  profile?: CustomerStaffProfile;
  v2Enabled: boolean;
  usualOrder: { orderId: string; occurrences: number; summary: string } | null;
  addresses: Array<{
    id: string;
    label: 'HOME' | 'WORK' | 'OTHER';
    street: string;
    number: string;
    complement: string | null;
    neighborhood: string;
    city: string;
    state: string;
    zipCode: string | null;
    reference: string | null;
    deliveryZoneId: string | null;
  }>;
}

export const EMPTY_POS_ADDRESS = {
  customerAddressId: undefined as string | undefined,
  deliveryZoneId: '',
  postalCode: '',
  street: '',
  number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
  reference: '',
  label: 'OTHER' as 'HOME' | 'WORK' | 'OTHER',
};

export type PosAddress = typeof EMPTY_POS_ADDRESS;
export type PosModality = 'PICKUP' | 'DELIVERY' | 'DINE_IN';
export type PosPaymentMethod = 'PIX' | 'CASH' | 'CARD_ON_DELIVERY' | 'CARD_IN_PERSON';

/** Como o pedido vai ser pago, escolhido na hora de enviar. */
export interface PosPayment {
  method: PosPaymentMethod;
  paidNow: boolean;
  /** Dinheiro que o cliente entrega, em centavos. Vazio quando não há troco. */
  changeFor?: number;
}
