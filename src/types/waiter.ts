import type { WaiterTableState, ServingGroup } from '@/domain/waiter-table';
import type { getStaffCatalog } from '@/server/services/pos-order.service';
import type { TableBillDto } from '@/types/table-bill';

export interface WaiterItemDto {
  id: string;
  orderId: string;
  orderNumber: number;
  name: string;
  quantity: number;
  totalCents: number;
  details: string[];
  notes: string | null;
  group: ServingGroup;
  /** Quando foi enviado, ficou pronto ou foi servido. */
  since: string;
  sentBy: string | null;
}

export interface WaiterTableDto {
  tableId: string;
  label: string;
  state: WaiterTableState;
  sessionId: string | null;
  guestCount: number | null;
  openedAt: string | null;
  lastOrderAt: string | null;
  mine: boolean;
  waiterName: string | null;
  readyItemCount: number;
  /** Pediu a conta, mesmo que a mesa também tenha item pronto. */
  billRequested: boolean;
  /** Desde quando o cliente chama ou espera a conta. */
  requestedAt: string | null;
  mergedInto: { sessionId: string; label: string } | null;
}

export interface WaiterReadyDto {
  sessionId: string;
  tableLabel: string;
  mine: boolean;
  waiterName: string | null;
  /** Pedido que está pronto há mais tempo. */
  readyAt: string;
  items: WaiterItemDto[];
}

export interface WaiterSnapshotDto {
  storeId: string;
  storeName: string;
  generatedAt: string;
  tables: WaiterTableDto[];
  ready: WaiterReadyDto[];
}

export interface WaiterSessionDto {
  sessionId: string;
  version: number;
  tableId: string;
  tableLabel: string;
  openedAt: string;
  guestCount: number | null;
  mine: boolean;
  waiterName: string | null;
  items: WaiterItemDto[];
  /** Pedidos do QR que ninguém aceitou ainda. */
  newOrders: Array<{ id: string; orderNumber: number; version: number }>;
  needsPresenceCheck: boolean;
  requests: Array<{ id: string; type: 'ASSISTANCE' | 'BILL'; version: number; createdAt: string }>;
  bill: TableBillDto;
  canCancelItems: boolean;
  freeTables: Array<{ id: string; label: string }>;
  mergeTargets: Array<{ sessionId: string; label: string }>;
}

export type WaiterCatalog = Awaited<ReturnType<typeof getStaffCatalog>>;
export type WaiterProduct = WaiterCatalog['products'][number];

export interface WaiterMenuDto extends WaiterCatalog {
  topProductIds: string[];
}

export interface WaiterShiftDto {
  since: string;
  tables: Array<{
    sessionId: string;
    label: string;
    openedAt: string;
    closedAt: string | null;
    guestCount: number | null;
  }>;
  orders: Array<{
    id: string;
    orderNumber: number;
    tableLabel: string;
    createdAt: string;
    itemCount: number;
  }>;
  servedItemCount: number;
}
