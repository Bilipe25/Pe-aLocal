import type { PaymentMethodType } from '@prisma/client';

/** As três formas mostradas no Fechamento. Os dois tipos de cartão são um só. */
export type MoneyForm = 'PIX' | 'CASH' | 'CARD';
export const MONEY_FORMS = ['PIX', 'CARD', 'CASH'] as const satisfies readonly MoneyForm[];

export function moneyForm(method: PaymentMethodType): MoneyForm {
  if (method === 'PIX' || method === 'CASH') return method;
  return 'CARD';
}

/**
 * Tudo que mexe no dia, uma linha por registro. `source` + `sourceId` identificam
 * a origem: ao fechar, a lista é congelada e nenhuma origem entra em dois dias.
 */
export type DayLine = { sourceId: string; amountCents: number } & (
  | {
      /** Pedido pago por inteiro. */
      source: 'ORDER';
      form: MoneyForm;
      /** Devolvido depois: sai do total, mas o dinheiro passou pela gaveta. */
      refunded: boolean;
      /** Parte em dinheiro que ficou com o entregador e só volta no acerto. */
      courierCents: number;
    }
  /** Parte paga por uma pessoa da mesa, já com a taxa de serviço. */
  | { source: 'TABLE_PAYMENT'; form: MoneyForm }
  /** Pedido quitado por conta dividida: só conta como pedido, o dinheiro é `TABLE_PAYMENT`. */
  | { source: 'TABLE_ORDER'; refunded: boolean }
  /** Devolução desse pedido. */
  | { source: 'TABLE_REFUND'; form: MoneyForm }
  /** Devolução que saiu da gaveta neste dia, de qualquer venda. */
  | { source: 'CASH_REFUND' }
  /** Troco levado pelo entregador ao abrir o turno. */
  | { source: 'COURIER_FLOAT' }
  /** Dinheiro entregue no acerto. Uma correção para menos vem negativa. */
  | { source: 'COURIER_RETURN' }
  | { source: 'CASH_IN' }
  | { source: 'CASH_OUT' }
);
export type DayLineSource = DayLine['source'];

export interface DaySales {
  totalCents: number;
  forms: Record<MoneyForm, number>;
}

export interface DayDrawer {
  openingCents: number;
  storeCashCents: number;
  inCents: number;
  outCents: number;
  refundCents: number;
  courierFloatCents: number;
  courierReturnCents: number;
  expectedCents: number;
}

/** Pix + cartão + dinheiro é o total por construção: não existe soma à parte. */
export function daySales(lines: readonly DayLine[]): DaySales {
  const forms: Record<MoneyForm, number> = { PIX: 0, CARD: 0, CASH: 0 };
  for (const line of lines) {
    if (line.source === 'ORDER' && !line.refunded) forms[line.form] += line.amountCents;
    if (line.source === 'TABLE_PAYMENT') forms[line.form] += line.amountCents;
    if (line.source === 'TABLE_REFUND') forms[line.form] -= line.amountCents;
  }
  return { totalCents: forms.PIX + forms.CARD + forms.CASH, forms };
}

/** Quanto deve ter na gaveta. O que está com o entregador não conta até o acerto. */
export function dayDrawer(openingCents: number, lines: readonly DayLine[]): DayDrawer {
  const drawer = {
    openingCents,
    storeCashCents: 0,
    inCents: 0,
    outCents: 0,
    refundCents: 0,
    courierFloatCents: 0,
    courierReturnCents: 0,
  };
  for (const line of lines) {
    switch (line.source) {
      case 'ORDER':
        if (line.form === 'CASH') drawer.storeCashCents += line.amountCents - line.courierCents;
        break;
      case 'TABLE_PAYMENT':
        if (line.form === 'CASH') drawer.storeCashCents += line.amountCents;
        break;
      case 'CASH_REFUND':
        drawer.refundCents += line.amountCents;
        break;
      case 'COURIER_FLOAT':
        drawer.courierFloatCents += line.amountCents;
        break;
      case 'COURIER_RETURN':
        drawer.courierReturnCents += line.amountCents;
        break;
      case 'CASH_IN':
        drawer.inCents += line.amountCents;
        break;
      case 'CASH_OUT':
        drawer.outCents += line.amountCents;
        break;
    }
  }
  return {
    ...drawer,
    expectedCents:
      drawer.openingCents +
      drawer.storeCashCents +
      drawer.inCents -
      drawer.outCents -
      drawer.refundCents -
      drawer.courierFloatCents +
      drawer.courierReturnCents,
  };
}

export type CashCheck = { kind: 'EXACT' | 'MISSING' | 'EXTRA'; cents: number };

/** Compara o que foi contado com o que deveria ter. */
export function cashCheck(expectedCents: number, countedCents: number): CashCheck {
  const difference = countedCents - expectedCents;
  if (difference === 0) return { kind: 'EXACT', cents: 0 };
  return { kind: difference < 0 ? 'MISSING' : 'EXTRA', cents: Math.abs(difference) };
}

export function averageTicket(totalCents: number, orderCount: number) {
  return orderCount > 0 ? Math.round(totalCents / orderCount) : 0;
}

export type AdjustmentTarget = MoneyForm | 'COUNTED';

/** Original e corrigido lado a lado. O fechamento gravado nunca muda. */
export function applyAdjustments(
  original: { sales: DaySales; expectedCents: number; countedCents: number },
  adjustments: readonly { target: AdjustmentTarget; amountCents: number }[],
) {
  const forms = { ...original.sales.forms };
  let { countedCents } = original;
  for (const { target, amountCents } of adjustments) {
    if (target === 'COUNTED') countedCents += amountCents;
    else forms[target] += amountCents;
  }
  return {
    sales: { totalCents: forms.PIX + forms.CARD + forms.CASH, forms },
    countedCents,
    check: cashCheck(original.expectedCents, countedCents),
  };
}
