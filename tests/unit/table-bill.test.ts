import { describe, expect, it } from 'vitest';

import { buildTableBill, distributePaymentMethods } from '@/domain/table-bill';
import { splitDescription } from '@/features/table-bill/table-bill-panel';

const order = (total: number, paymentStatus: 'PENDING' | 'PAID' = 'PENDING') => ({
  id: `order-${total}`,
  status: 'DELIVERED' as const,
  paymentStatus,
  total,
});
const build = (input: Partial<Parameters<typeof buildTableBill>[0]> = {}) =>
  buildTableBill({
    orders: [order(10_000)],
    splitSettledCents: 0,
    serviceFeeBasisPoints: 0,
    payments: [],
    people: 1,
    ...input,
  });
const sum = (shares: ReturnType<typeof build>['shares']) =>
  shares.reduce((total, share) => total + share.amountCents, 0);

describe('conta da mesa por pessoa', () => {
  it('a soma das partes fecha no centavo, com e sem taxa, para qualquer divisão', () => {
    for (const total of [1, 99, 1_000, 10_001, 11_190, 123_457]) {
      for (const serviceFeeBasisPoints of [0, 1_000, 1_250]) {
        for (let people = 1; people <= 12; people += 1) {
          const bill = build({ orders: [order(total)], serviceFeeBasisPoints, people });
          expect(sum(bill.shares)).toBe(bill.totalCents);
          const amounts = bill.shares.map((share) => share.amountCents);
          expect(Math.max(...amounts) - Math.min(...amounts)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('quem já pagou não muda quando entra item novo; o resto é dividido de novo', () => {
    const payments = [
      {
        id: 'a',
        personNumber: 1,
        method: 'CASH',
        amountCents: 5_000,
        status: 'CONFIRMED' as const,
      },
    ];
    const bill = build({ orders: [order(10_000), order(701)], payments, people: 3 });
    expect(bill.shares[0]).toMatchObject({ status: 'PAID', amountCents: 5_000 });
    expect(
      bill.shares
        .slice(1)
        .map((share) => share.amountCents)
        .toSorted(),
    ).toEqual([2_850, 2_851]);
    expect(bill).toMatchObject({ remainingCents: 5_701, settled: false });
  });

  it('todos pagaram e entrou item: o que falta vira mais uma parte', () => {
    const payments = [
      {
        id: 'a',
        personNumber: 1,
        method: 'CASH',
        amountCents: 10_000,
        status: 'CONFIRMED' as const,
      },
    ];
    const bill = build({ orders: [order(10_000), order(700)], payments });
    expect(bill.shares).toHaveLength(2);
    expect(bill.shares[1]).toMatchObject({ status: 'OPEN', amountCents: 700 });
  });

  it('Pix aguardando não quita a conta', () => {
    const payments = [
      { id: 'a', personNumber: 1, method: 'PIX', amountCents: 10_000, status: 'PENDING' as const },
    ];
    expect(build({ payments })).toMatchObject({
      waitingCents: 10_000,
      receivedCents: 0,
      settled: false,
    });
  });

  it('não conta duas vezes o pedido que os pagamentos por pessoa quitaram', () => {
    const payments = [
      {
        id: 'a',
        personNumber: 1,
        method: 'CASH',
        amountCents: 11_000,
        status: 'CONFIRMED' as const,
      },
    ];
    expect(
      build({
        orders: [order(10_000, 'PAID')],
        splitSettledCents: 10_000,
        serviceFeeBasisPoints: 1_000,
        payments,
      }),
    ).toMatchObject({ receivedCents: 11_000, remainingCents: 0, settled: true });
  });

  it('mostra os centavos que sobram e distribui as formas de pagamento', () => {
    const waiting = {
      id: 'pix',
      personNumber: 1,
      method: 'PIX' as const,
      amountCents: 10_000,
      status: 'PENDING' as const,
    };
    expect(splitDescription(build({ payments: [waiting] }).shares)).toBe('Falta o caixa confirmar');
    expect(splitDescription(build({ people: 4 }).shares)).toMatch(/^R\$\s25,00 para cada$/);
    expect(splitDescription(build({ people: 3 }).shares)).toMatch(/33,3[34] e \d × R\$\s33,3[34]$/);
    const methods = distributePaymentMethods(
      [
        { id: 'maior', total: 6_000 },
        { id: 'menor', total: 4_000 },
      ],
      [
        { method: 'PIX', amountCents: 6_000 },
        { method: 'CASH', amountCents: 4_000 },
      ],
      'CASH',
    );
    expect(Object.fromEntries(methods)).toEqual({ maior: 'PIX', menor: 'CASH' });
  });
});
