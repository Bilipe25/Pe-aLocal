import { describe, expect, it } from 'vitest';

import {
  applyAdjustments,
  averageTicket,
  cashCheck,
  dayDrawer,
  daySales,
  moneyForm,
  type DayLine,
  type MoneyForm,
} from '@/domain/store-day/summary';

let next = 0;
const id = () => `linha-${(next += 1)}`;
const order = (
  form: MoneyForm,
  amountCents: number,
  extra: { courierCents?: number; refunded?: boolean } = {},
): DayLine => ({
  source: 'ORDER',
  sourceId: id(),
  form,
  amountCents,
  courierCents: 0,
  refunded: false,
  ...extra,
});
const line = (
  source: 'CASH_REFUND' | 'COURIER_FLOAT' | 'COURIER_RETURN' | 'CASH_IN' | 'CASH_OUT',
  amountCents: number,
): DayLine => ({ source, sourceId: id(), amountCents });

/** Exemplo do pedido: Lucas e João ainda na rua. */
const beforeSettling: DayLine[] = [
  order('PIX', 812_00),
  order('CARD', 486_10),
  order('CASH', 258_00),
  order('CASH', 186_40, { courierCents: 186_40 }),
  order('CASH', 100_00, { courierCents: 100_00 }),
  line('COURIER_FLOAT', 100_00),
  line('COURIER_FLOAT', 50_00),
  line('CASH_OUT', 80_00),
];
const settled: DayLine[] = [
  ...beforeSettling,
  line('COURIER_RETURN', 286_40),
  line('COURIER_RETURN', 150_00),
];

describe('dia de exemplo', () => {
  it('soma o total vendido e as formas no centavo', () => {
    const sales = daySales(settled);
    expect(sales).toEqual({
      totalCents: 1_842_50,
      forms: { PIX: 812_00, CARD: 486_10, CASH: 544_40 },
    });
    expect(averageTicket(sales.totalCents, 47)).toBe(39_20);
  });

  it('antes dos acertos a gaveta tem R$ 228,00', () => {
    expect(dayDrawer(200_00, beforeSettling).expectedCents).toBe(228_00);
  });

  it('depois dos acertos a gaveta tem R$ 664,40', () => {
    expect(dayDrawer(200_00, settled)).toEqual({
      openingCents: 200_00,
      storeCashCents: 258_00,
      inCents: 0,
      outCents: 80_00,
      refundCents: 0,
      courierFloatCents: 150_00,
      courierReturnCents: 436_40,
      expectedCents: 664_40,
    });
  });

  it('contando R$ 660,00, faltam R$ 4,40', () => {
    expect(cashCheck(664_40, 660_00)).toEqual({ kind: 'MISSING', cents: 4_40 });
    expect(cashCheck(664_40, 664_40)).toEqual({ kind: 'EXACT', cents: 0 });
    expect(cashCheck(664_40, 670_00)).toEqual({ kind: 'EXTRA', cents: 5_60 });
  });
});

describe('formas de pagamento', () => {
  it('os dois cartões são uma forma só', () => {
    expect(moneyForm('CARD_ON_DELIVERY')).toBe('CARD');
    expect(moneyForm('CARD_IN_PERSON')).toBe('CARD');
    expect(moneyForm('PIX')).toBe('PIX');
    expect(moneyForm('CASH')).toBe('CASH');
  });

  it('conta dividida entra em cada forma', () => {
    const lines: DayLine[] = [
      { source: 'TABLE_PAYMENT', sourceId: id(), form: 'PIX', amountCents: 55_00 },
      { source: 'TABLE_PAYMENT', sourceId: id(), form: 'CASH', amountCents: 55_00 },
    ];
    expect(daySales(lines)).toEqual({
      totalCents: 110_00,
      forms: { PIX: 55_00, CARD: 0, CASH: 55_00 },
    });
    expect(dayDrawer(0, lines).expectedCents).toBe(55_00);
  });
});

describe('devoluções', () => {
  it('em dinheiro sai do total e volta a gaveta ao que era', () => {
    const lines = [order('CASH', 40_00, { refunded: true }), line('CASH_REFUND', 40_00)];
    expect(daySales(lines).totalCents).toBe(0);
    expect(dayDrawer(100_00, lines).expectedCents).toBe(100_00);
  });

  it('de cartão devolvida em dinheiro tira da gaveta', () => {
    const lines = [order('CARD', 40_00, { refunded: true }), line('CASH_REFUND', 40_00)];
    expect(daySales(lines).totalCents).toBe(0);
    expect(dayDrawer(100_00, lines).expectedCents).toBe(60_00);
  });

  it('de venda feita em outro dia só mexe na gaveta de hoje', () => {
    const lines = [order('PIX', 30_00), line('CASH_REFUND', 20_00)];
    expect(daySales(lines).totalCents).toBe(30_00);
    expect(dayDrawer(50_00, lines).expectedCents).toBe(30_00);
  });

  it('de pedido de conta dividida desconta o pedido e mantém a soma das formas', () => {
    const lines: DayLine[] = [
      { source: 'TABLE_PAYMENT', sourceId: id(), form: 'PIX', amountCents: 60_00 },
      { source: 'TABLE_PAYMENT', sourceId: id(), form: 'CASH', amountCents: 60_00 },
      { source: 'TABLE_REFUND', sourceId: id(), form: 'CASH', amountCents: 25_00 },
      line('CASH_REFUND', 25_00),
    ];
    expect(daySales(lines)).toEqual({
      totalCents: 95_00,
      forms: { PIX: 60_00, CARD: 0, CASH: 35_00 },
    });
    expect(dayDrawer(0, lines).expectedCents).toBe(35_00);
  });
});

describe('entregadores e caixa', () => {
  it('quem entrega a menos não vira falta no caixa', () => {
    const lines = [
      order('CASH', 186_40, { courierCents: 186_40 }),
      line('COURIER_FLOAT', 100_00),
      line('COURIER_RETURN', 280_00),
    ];
    const { expectedCents } = dayDrawer(200_00, lines);
    expect(expectedCents).toBe(380_00);
    expect(cashCheck(expectedCents, 380_00).kind).toBe('EXACT');
  });

  it('pagar o entregador do caixa é retirada e não muda o total', () => {
    const paid = [...settled, line('CASH_OUT', 35_00)];
    expect(daySales(paid)).toEqual(daySales(settled));
    expect(dayDrawer(200_00, paid).expectedCents).toBe(629_40);
  });

  it('dia sem venda fecha com o troco da abertura', () => {
    expect(daySales([]).totalCents).toBe(0);
    expect(averageTicket(0, 0)).toBe(0);
    expect(dayDrawer(150_00, []).expectedCents).toBe(150_00);
  });

  it('entrada soma na gaveta sem virar venda', () => {
    const lines = [line('CASH_IN', 50_00)];
    expect(daySales(lines).totalCents).toBe(0);
    expect(dayDrawer(0, lines).expectedCents).toBe(50_00);
  });
});

describe('ajustes depois de fechado', () => {
  const original = {
    sales: daySales(settled),
    expectedCents: 664_40,
    countedCents: 660_00,
  };

  it('Pix confirmado depois soma no Pix, sem mexer na contagem', () => {
    const corrected = applyAdjustments(original, [{ target: 'PIX', amountCents: 32_00 }]);
    expect(corrected.sales.totalCents).toBe(1_874_50);
    expect(corrected.sales.forms.PIX).toBe(844_00);
    expect(corrected.check).toEqual({ kind: 'MISSING', cents: 4_40 });
    expect(original.sales.totalCents).toBe(1_842_50);
  });

  it('corrigir a contagem muda só a diferença', () => {
    const corrected = applyAdjustments(original, [{ target: 'COUNTED', amountCents: 4_40 }]);
    expect(corrected.sales).toEqual(original.sales);
    expect(corrected.check.kind).toBe('EXACT');
  });
});
