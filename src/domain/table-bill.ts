import {
  buildDiningSessionFinancialSummary,
  splitDiningBill,
  type DiningSessionFinancialOrder,
} from '@/domain/dining-room';

export const MAX_TABLE_PEOPLE = 50;
/** 3000 = 30%. */
export const MAX_SERVICE_FEE_BASIS_POINTS = 3_000;

export interface TableBillPayment {
  id: string;
  personNumber: number;
  method: string;
  amountCents: number;
  /** PENDING = Pix que o caixa ainda não confirmou. */
  status: 'PENDING' | 'CONFIRMED';
}

export interface TableBillShare {
  personNumber: number;
  amountCents: number;
  status: 'OPEN' | 'WAITING' | 'PAID';
  paymentId: string | null;
  method: string | null;
}

export interface TableBill {
  consumptionCents: number;
  serviceFeeCents: number;
  totalCents: number;
  receivedCents: number;
  /** Pix mostrado ao cliente e ainda não confirmado pelo caixa. */
  waitingCents: number;
  remainingCents: number;
  people: number;
  shares: TableBillShare[];
  settled: boolean;
}

/** A taxa da mesa: a que foi congelada ao fechar a conta ou, antes disso, a da loja. */
export function effectiveServiceFee(input: {
  storeEnabled: boolean;
  storeBasisPoints: number;
  sessionBasisPoints: number | null;
  waived: boolean;
}) {
  if (input.waived) return 0;
  return input.sessionBasisPoints ?? (input.storeEnabled ? input.storeBasisPoints : 0);
}

export function serviceFeeFor(consumptionCents: number, basisPoints: number) {
  return Math.round((consumptionCents * basisPoints) / 10_000);
}

/**
 * Conta da mesa por pessoa. O que cada um já pagou não muda; só o que falta é
 * dividido entre quem ainda não pagou, e a soma fecha sempre no centavo.
 */
export function buildTableBill(input: {
  orders: readonly DiningSessionFinancialOrder[];
  /** Pedidos quitados pelos pagamentos por pessoa: já estão contados em `payments`. */
  splitSettledCents: number;
  serviceFeeBasisPoints: number;
  payments: readonly TableBillPayment[];
  people: number;
}): TableBill {
  const summary = buildDiningSessionFinancialSummary(input.orders);
  const consumptionCents = summary.totalConsideredCents;
  const serviceFeeCents = serviceFeeFor(consumptionCents, input.serviceFeeBasisPoints);
  const totalCents = consumptionCents + serviceFeeCents;
  const sum = (status: TableBillPayment['status']) =>
    input.payments
      .filter((payment) => payment.status === status)
      .reduce((total, payment) => total + payment.amountCents, 0);
  const waitingCents = sum('PENDING');
  const receivedCents = summary.paidCents - input.splitSettledCents + sum('CONFIRMED');
  const remainingCents = Math.max(0, totalCents - receivedCents - waitingCents);

  const byPerson = new Map(input.payments.map((payment) => [payment.personNumber, payment]));
  let people = Math.max(1, input.people, ...byPerson.keys());
  // Todos pagaram e entrou item novo: o que falta vira mais uma parte.
  if (remainingCents > 0 && byPerson.size >= people) people += 1;
  const open = people - byPerson.size;
  const amounts =
    open > 0
      ? splitDiningBill(remainingCents, open)
          .toReversed()
          .flatMap((share) => Array.from({ length: share.people }, () => share.amountCents))
      : [];
  const shares = Array.from({ length: people }, (_, index): TableBillShare => {
    const personNumber = index + 1;
    const payment = byPerson.get(personNumber);
    if (payment) {
      return {
        personNumber,
        amountCents: payment.amountCents,
        status: payment.status === 'CONFIRMED' ? 'PAID' : 'WAITING',
        paymentId: payment.id,
        method: payment.method,
      };
    }
    return {
      personNumber,
      amountCents: amounts.shift() ?? 0,
      status: 'OPEN',
      paymentId: null,
      method: null,
    };
  });
  return {
    consumptionCents,
    serviceFeeCents,
    totalCents,
    receivedCents,
    waitingCents,
    remainingCents,
    people,
    shares,
    settled: remainingCents === 0 && waitingCents === 0,
  };
}

/** Por qual forma cada pedido fica marcado quando a mesa pagou de vários jeitos. */
export function distributePaymentMethods<M extends string>(
  orders: readonly { id: string; total: number }[],
  received: readonly { method: M; amountCents: number }[],
  fallback: M,
): Map<string, M> {
  const pool = new Map<M, number>();
  for (const { method, amountCents } of received) {
    pool.set(method, (pool.get(method) ?? 0) + amountCents);
  }
  return new Map(
    orders
      .toSorted((left, right) => right.total - left.total)
      .map((order) => {
        const [method] = [...pool].reduce<[M, number]>(
          (best, current) => (current[1] > best[1] ? current : best),
          [fallback, 0],
        );
        if (pool.has(method)) pool.set(method, pool.get(method)! - order.total);
        return [order.id, method];
      }),
  );
}
