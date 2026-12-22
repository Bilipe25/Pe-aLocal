export const DINING_SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;
export const DINING_SERVICE_REQUEST_COOLDOWN_MS = 45_000;

export async function diningSessionTokenFingerprint(token: string) {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest).slice(0, 12), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export type DiningServiceRequestType = 'ASSISTANCE' | 'BILL';

export interface DiningSessionFinancialOrder {
  id: string;
  status:
    | 'PENDING'
    | 'AWAITING_PAYMENT'
    | 'CONFIRMED'
    | 'PREPARING'
    | 'READY'
    | 'OUT_FOR_DELIVERY'
    | 'DELIVERED'
    | 'CANCELLED';
  paymentStatus:
    'PENDING' | 'CUSTOMER_REPORTED_PAID' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
  total: number;
}

export interface DiningSessionFinancialSummary {
  orderCount: number;
  consideredOrderCount: number;
  cancelledOrderCount: number;
  totalConsideredCents: number;
  paidCents: number;
  pendingCents: number;
  refundedCents: number;
  paymentsRequiringAction: number;
}

/**
 * A conta é uma projeção dos Orders e do Payment oficial de cada Order.
 * Cancelados não entram; reembolso integral zera o valor considerado; qualquer
 * pagamento não PAID/REFUNDED permanece pendente para a operação.
 */
export function buildDiningSessionFinancialSummary(
  orders: readonly DiningSessionFinancialOrder[],
): DiningSessionFinancialSummary {
  return orders.reduce<DiningSessionFinancialSummary>(
    (summary, order) => {
      summary.orderCount += 1;
      if (order.status === 'CANCELLED') {
        summary.cancelledOrderCount += 1;
        if (order.paymentStatus === 'REFUNDED') {
          summary.refundedCents += order.total;
        } else if (!isDiningSessionPaymentResolved(order)) {
          summary.paymentsRequiringAction += 1;
        }
        return summary;
      }

      summary.consideredOrderCount += 1;
      if (order.paymentStatus === 'REFUNDED') {
        summary.refundedCents += order.total;
        return summary;
      }

      summary.totalConsideredCents += order.total;
      if (order.paymentStatus === 'PAID') {
        summary.paidCents += order.total;
      } else {
        summary.pendingCents += order.total;
        summary.paymentsRequiringAction += 1;
      }
      return summary;
    },
    {
      orderCount: 0,
      consideredOrderCount: 0,
      cancelledOrderCount: 0,
      totalConsideredCents: 0,
      paidCents: 0,
      pendingCents: 0,
      refundedCents: 0,
      paymentsRequiringAction: 0,
    },
  );
}

export function isDiningSessionOrderTerminal(order: DiningSessionFinancialOrder) {
  return order.status === 'DELIVERED' || order.status === 'CANCELLED';
}

export function isDiningSessionPaymentResolved(order: DiningSessionFinancialOrder) {
  if (order.status === 'CANCELLED') {
    // Pix vencido ou recusado cancela o pedido com pagamento FAILED: não há o que receber.
    return (
      order.paymentStatus === 'CANCELLED' ||
      order.paymentStatus === 'FAILED' ||
      order.paymentStatus === 'REFUNDED'
    );
  }
  return order.paymentStatus === 'PAID' || order.paymentStatus === 'REFUNDED';
}

/**
 * Pedido de conta não impede fechar a mesa: sem pagamento pendente ele já foi
 * atendido. Só o chamado de garçom precisa de alguém.
 */
export function countBlockingServiceRequests(
  openRequests: readonly { type?: DiningServiceRequestType }[],
) {
  return openRequests.filter((request) => request.type !== 'BILL').length;
}

export interface DiningSessionActivityOrder extends DiningSessionFinancialOrder {
  origin?: 'STOREFRONT' | 'DINE_IN_QR' | 'POS' | null;
  statusChangedAt: Date;
}

/** O que falta fazer na mesa e desde quando ela espera pela equipe. */
export function buildDiningTableProgress(input: {
  orders: readonly DiningSessionActivityOrder[];
  openRequests: readonly { createdAt: Date }[];
}) {
  const inStatus = (...statuses: DiningSessionFinancialOrder['status'][]) =>
    input.orders.filter((order) => statuses.includes(order.status));
  const newOrders = inStatus('PENDING');
  const readyOrders = inStatus('READY');
  const waitingSince = [
    ...input.openRequests.map((request) => request.createdAt),
    ...[...newOrders, ...readyOrders].map((order) => order.statusChangedAt),
  ].reduce<Date | null>((oldest, date) => (!oldest || date < oldest ? date : oldest), null);
  return {
    newOrderCount: newOrders.length,
    preparingOrderCount: inStatus('CONFIRMED', 'PREPARING').length,
    readyOrderCount: readyOrders.length,
    waitingSince,
    // O link do QR funciona fora da loja: a equipe confere se há alguém na mesa
    // antes de aceitar o primeiro pedido dela.
    needsPresenceCheck:
      newOrders.some((order) => order.origin !== 'POS') &&
      input.orders.every(
        (order) =>
          order.status === 'PENDING' ||
          order.status === 'CANCELLED' ||
          order.status === 'AWAITING_PAYMENT',
      ),
  };
}

/** Taxa de serviço usual em restaurantes. É opcional para o cliente. */
export const DINING_SERVICE_FEE_PERCENT = 10;

export function diningServiceFeeCents(totalCents: number) {
  return Math.round((totalCents * DINING_SERVICE_FEE_PERCENT) / 100);
}

/** Divide sem perder centavos: quem sobra na conta paga um centavo a mais. */
export function splitDiningBill(totalCents: number, people: number) {
  const base = Math.floor(totalCents / people);
  const extra = totalCents - base * people;
  return [
    { people: people - extra, amountCents: base },
    ...(extra > 0 ? [{ people: extra, amountCents: base + 1 }] : []),
  ];
}

export interface DiningSessionCloseEvaluation {
  canClose: boolean;
  activeOrderCount: number;
  paymentsRequiringAction: number;
  openRequestCount: number;
  message: string | null;
}

export function evaluateDiningSessionClose(input: {
  orders: readonly DiningSessionFinancialOrder[];
  openRequestCount: number;
}): DiningSessionCloseEvaluation {
  const activeOrderCount = input.orders.filter(
    (order) => !isDiningSessionOrderTerminal(order),
  ).length;
  const paymentsRequiringAction = input.orders.filter(
    (order) => !isDiningSessionPaymentResolved(order),
  ).length;

  let message: string | null = null;
  if (activeOrderCount > 0) {
    message = `Esta mesa ainda possui ${activeOrderCount} ${activeOrderCount === 1 ? 'pedido em andamento' : 'pedidos em andamento'}.`;
  } else if (paymentsRequiringAction > 0) {
    message = `Ainda existe ${paymentsRequiringAction} ${paymentsRequiringAction === 1 ? 'pagamento pendente' : 'pagamentos pendentes'}.`;
  } else if (input.openRequestCount > 0) {
    message = `Resolva ${input.openRequestCount} ${input.openRequestCount === 1 ? 'solicitação aberta' : 'solicitações abertas'} antes de fechar a mesa.`;
  }

  return {
    canClose: message === null,
    activeOrderCount,
    paymentsRequiringAction,
    openRequestCount: input.openRequestCount,
    message,
  };
}

/**
 * Um novo escaneamento só abre outro atendimento depois deste tempo sem
 * pedidos: quem chega à mesa enquanto o grupo ainda está lá entra na mesma conta.
 */
export const DINING_ROLLOVER_IDLE_MINUTES = 20;

export function canAutoRolloverDiningSession(input: {
  orders: readonly DiningSessionFinancialOrder[];
  openRequestCount: number;
  /** Último pedido ou abertura do atendimento. */
  lastActivityAt?: Date | null;
  now?: Date;
}) {
  if (input.lastActivityAt) {
    const idleMs = (input.now ?? new Date()).getTime() - input.lastActivityAt.getTime();
    if (idleMs < DINING_ROLLOVER_IDLE_MINUTES * 60_000) return false;
  }
  return input.orders.length > 0 && evaluateDiningSessionClose(input).canClose;
}

/**
 * Sem pedido nem chamado por este tempo, o atendimento foi esquecido aberto: o
 * próximo pedido abre outra conta e a equipe pode encerrar o antigo com motivo.
 */
export const DINING_STALE_IDLE_HOURS = 6;

export function getDiningSessionLastActivity(input: {
  openedAt: Date;
  orders: readonly { createdAt: Date }[];
  openRequests: readonly { createdAt: Date }[];
}) {
  return [...input.orders, ...input.openRequests].reduce<Date>(
    (latest, item) => (item.createdAt > latest ? item.createdAt : latest),
    input.openedAt,
  );
}

export function isDiningSessionStale(lastActivityAt: Date, now: Date) {
  return now.getTime() - lastActivityAt.getTime() >= DINING_STALE_IDLE_HOURS * 60 * 60_000;
}
