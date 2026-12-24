import type { DiningSessionFinancialSummary } from '@/domain/dining-room';
import type { TableBillDto } from '@/types/table-bill';

export type DiningRoomAttentionState = 'FREE' | 'OPEN' | 'ASSISTANCE' | 'BILL';

export interface DiningRoomTableDto {
  tableId: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
  state: DiningRoomAttentionState;
  sessionId: string | null;
  sessionVersion: number | null;
  openedAt: string | null;
  lastOrderAt: string | null;
  /** Aberta há horas sem pedido nem chamado: provavelmente esqueceram de fechar. */
  isStale: boolean;
  orderCount: number;
  totalConsideredCents: number;
  pendingCents: number;
  /** Pix por pessoa que o caixa ainda precisa confirmar. */
  waitingPixCents: number;
  /** Mesa juntada: a conta está nesta outra mesa. */
  mergedIntoLabel: string | null;
  newOrderCount: number;
  preparingOrderCount: number;
  readyOrderCount: number;
  /** Desde quando a mesa espera a equipe (chamado, pedido novo ou pronto). */
  waitingSince: string | null;
  /** Primeiro pedido pelo QR: conferir se há alguém na mesa antes de aceitar. */
  needsPresenceCheck: boolean;
  openRequest: {
    id: string;
    type: 'ASSISTANCE' | 'BILL';
    version: number;
    createdAt: string;
  } | null;
}

export interface DiningRoomSnapshotDto {
  enabledForNewOrders: boolean;
  storeId: string;
  storeName: string;
  generatedAt: string;
  totals: {
    tables: number;
    open: number;
    assistance: number;
    bill: number;
  };
  tables: DiningRoomTableDto[];
}

export interface DiningBillItemDto {
  id: string;
  name: string;
  quantity: number;
  totalCents: number;
  details: string[];
  notes: string | null;
}

export interface DiningSessionDetailDto {
  sessionId: string;
  storeName: string;
  version: number;
  status: 'OPEN' | 'CLOSED';
  openedAt: string;
  closedAt: string | null;
  isStale: boolean;
  needsPresenceCheck: boolean;
  canLaunchOrder: boolean;
  table: { id: string; label: string; isActive: boolean };
  mergedIntoLabel: string | null;
  /** Conta com taxa e divisão; nula depois de fechada. */
  bill: TableBillDto | null;
  orders: Array<{
    id: string;
    orderNumber: number;
    status: string;
    paymentStatus: string;
    paymentMethod: string;
    total: number;
    originalTableLabel: string;
    createdAt: string;
    version: number;
    customerName: string | null;
    items: DiningBillItemDto[];
    /** Pix online: a confirmação vem do provedor, nunca da equipe. */
    onlinePayment: boolean;
    canReceive: boolean;
    nextAction: 'ACCEPT' | 'SERVE' | null;
  }>;
  financialSummary: DiningSessionFinancialSummary;
  closeEvaluation: {
    canClose: boolean;
    activeOrderCount: number;
    paymentsRequiringAction: number;
    openRequestCount: number;
    message: string | null;
  };
  requests: Array<{
    id: string;
    type: 'ASSISTANCE' | 'BILL';
    status: 'OPEN' | 'RESOLVED';
    version: number;
    createdAt: string;
    resolvedAt: string | null;
  }>;
  transferDestinations: Array<{ id: string; label: string }>;
}

export interface PublicDiningSessionDto {
  state: 'OPEN' | 'CLOSED' | 'INVALID';
  tableLabel?: string;
  storeName?: string;
  /** Só para a página vestir o tema da loja. */
  storeSlug?: string;
  continueOrderingHref?: string;
  publicOperationsEnabled?: boolean;
  assistanceRequested?: boolean;
  billRequested?: boolean;
  bill?: PublicDiningBillDto;
}

export interface PublicDiningBillDto {
  totalCents: number;
  paidCents: number;
  pendingCents: number;
  orders: Array<{
    id: string;
    orderNumber: number;
    status: string;
    paid: boolean;
    totalCents: number;
  }>;
}
