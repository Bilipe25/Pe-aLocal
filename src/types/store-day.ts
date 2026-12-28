import type {
  AdjustmentTarget,
  CashCheck,
  DayDrawer,
  DaySales,
  MoneyForm,
} from '@/domain/store-day/summary';

export interface CashMovementDto {
  id: string;
  direction: 'IN' | 'OUT';
  amountCents: number;
  reason: string;
  byName: string;
  at: string;
  /** Já desfeita, ou é ela mesma o desfazer de outra. */
  reversed: boolean;
  isReversal: boolean;
}

export interface DayCourierDto {
  shiftId: string;
  name: string;
  status: 'WORKING' | 'WAITING' | 'SETTLED';
  initialCents: number;
  cashCents: number;
  deliveries: number;
  earnedCents: number;
  paidFromDrawer: boolean;
  /** Só depois do acerto. */
  returnedCents: number | null;
  settledAt: string | null;
}

export interface DayPending {
  orders: number;
  /** Os primeiros números, para reconhecer o pedido sem abrir a lista. */
  orderNumbers: number[];
  /** O mais antigo de cada fila, para abrir direto onde se resolve. */
  orderId: string | null;
  pixOrderId: string | null;
  tables: number;
  pixCount: number;
  pixCents: number;
  couriers: number;
}

/** O dia como está agora ou, no resumo gravado, como estava ao fechar. */
export interface StoreDaySummary {
  date: string;
  timeZone: string;
  startsAt: string;
  openingCents: number | null;
  sales: DaySales;
  receipts: Record<MoneyForm, number>;
  orderCount: number;
  averageCents: number;
  drawer: DayDrawer;
  /** Dinheiro que ainda está com quem não acertou. */
  withCouriersCents: number;
  deliveryFeeCents: number;
  serviceFeeCents: number;
  discountCents: number;
  cancelled: { count: number; cents: number };
  refunded: { count: number; cents: number };
  /** Dinheiro de entregas que não passaram por um turno: conta como da loja. */
  untrackedDeliveryCents: number;
  cashReceivers: { name: string; cents: number }[];
  movements: CashMovementDto[];
  couriers: DayCourierDto[];
  pending: DayPending;
}

export interface StoreDayView {
  /** Quem vê não tem acesso às vendas: os totais vêm zerados do servidor. */
  salesHidden?: true;
  summary: StoreDaySummary;
  /** TODAY: em curso. NEXT: hoje já fechou e as vendas novas entram aqui. PAST: esquecido. */
  kind: 'TODAY' | 'NEXT' | 'PAST';
  suggestedOpeningCents: number | null;
  usesCouriers: boolean;
  usesTables: boolean;
  /** Muda quando qualquer número muda: o servidor recusa fechar com tela velha. */
  stamp: string;
  /** Dias com movimento que ninguém fechou, do mais novo ao mais antigo. */
  forgotten: string[];
}

export interface DayAdjustmentDto {
  id: string;
  target: AdjustmentTarget;
  amountCents: number;
  reason: string;
  byName: string | null;
  at: string;
  automatic: boolean;
}

export interface ClosedDayDto {
  salesHidden?: true;
  date: string;
  summary: StoreDaySummary;
  countedCents: number;
  check: CashCheck;
  note: string | null;
  closedByName: string;
  closedAt: string;
  adjustments: DayAdjustmentDto[];
  /** Nulo sem ajustes. */
  corrected: { sales: DaySales; countedCents: number; check: CashCheck } | null;
}

export interface DayListItemDto {
  date: string;
  status: 'OPEN' | 'FORGOTTEN' | 'CLOSED';
  totalCents: number | null;
  check: CashCheck | null;
  adjusted: boolean;
}

export interface CourierShiftDto {
  shiftId: string;
  date: string;
  name: string;
  timeZone: string;
  status: DayCourierDto['status'];
  startedAt: string;
  initialCents: number;
  cashCents: number;
  expectedCents: number;
  returnedCents: number | null;
  openStops: number;
  usesFee: boolean;
  earnedCents: number;
  paidFromDrawer: boolean;
  deliveries: {
    orderId: string;
    orderNumber: number | null;
    region: string | null;
    at: string;
    totalCents: number;
    method: string | null;
    cashCents: number;
  }[];
}

export type CloseDayResult =
  | { status: 'CLOSED'; date: string }
  | { status: 'ALREADY_CLOSED'; date: string; byName: string; at: string }
  /** Algo mudou enquanto a pessoa contava: nada foi gravado. */
  | { status: 'CHANGED'; view: StoreDayView };
