import { describe, expect, it } from 'vitest';

import { getOrderTimeLine, isOrderLate, isOrderStale } from '@/domain/orders/order-lateness';

const now = Date.parse('2026-12-27T12:00:00.000Z');
const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();

type Order = Parameters<typeof getOrderTimeLine>[0];
function order(overrides: Partial<Order> = {}): Order {
  return {
    status: 'PREPARING',
    modality: 'DELIVERY',
    createdAt: at(-20),
    statusChangedAt: at(-10),
    stageStartedAt: at(-10),
    promisedFulfillmentMaxAt: at(25),
    ...overrides,
  };
}
const text = (overrides: Partial<Order>) => getOrderTimeLine(order(overrides), now, 'UTC').text;

describe('regra única de atraso', () => {
  it('atrasa só depois do fim da previsão, em qualquer etapa aberta', () => {
    for (const status of [
      'PENDING',
      'CONFIRMED',
      'PREPARING',
      'READY',
      'OUT_FOR_DELIVERY',
    ] as const) {
      expect(isOrderLate(order({ status, promisedFulfillmentMaxAt: at(-1) }), now)).toBe(true);
      expect(isOrderLate(order({ status, promisedFulfillmentMaxAt: at(0) }), now)).toBe(false);
      // Muito tempo na etapa, mas dentro do prometido: não é atraso.
      expect(isOrderLate(order({ status, stageStartedAt: at(-90) }), now)).toBe(false);
    }
  });

  it('sem previsão gravada, ou já encerrado, nunca atrasa', () => {
    expect(isOrderLate(order({ promisedFulfillmentMaxAt: null }), now)).toBe(false);
    for (const status of ['DELIVERED', 'CANCELLED'] as const)
      expect(isOrderLate(order({ status, promisedFulfillmentMaxAt: at(-60) }), now)).toBe(false);
  });

  it('antigo conta da criação ou do horário marcado, não da última mexida', () => {
    const day = 24 * 60;
    expect(isOrderStale(order({ createdAt: at(-day - 1), statusChangedAt: at(-1) }), now)).toBe(
      true,
    );
    expect(isOrderStale(order({ createdAt: at(-day + 1) }), now)).toBe(false);
    expect(isOrderStale(order({ createdAt: at(-3 * day), scheduledFor: at(30) }), now)).toBe(false);
    expect(isOrderStale(order({ createdAt: at(-3 * day), scheduledFor: at(-day - 1) }), now)).toBe(
      true,
    );
    expect(isOrderStale(order({ status: 'DELIVERED', createdAt: at(-3 * day) }), now)).toBe(false);
  });
});

describe('linha de tempo do cartão', () => {
  it('novo mostra a espera; demorar para aceitar destaca sem virar atraso', () => {
    const waiting = (minutes: number) =>
      getOrderTimeLine(order({ status: 'PENDING', stageStartedAt: at(-minutes) }), now, 'UTC');
    expect(waiting(2)).toEqual({ tone: 'neutral', text: 'Esperando há 2 min' });
    expect(waiting(4)).toEqual({ tone: 'waiting', text: 'Esperando há 4 min' });
    expect(waiting(0).text).toBe('Esperando há menos de 1 min');
  });

  it('no prazo diz até quando, conforme a modalidade', () => {
    expect(text({})).toBe('Entregar até 12:25');
    expect(text({ modality: 'PICKUP' })).toBe('Retirar até 12:25');
    expect(text({ modality: 'DINE_IN' })).toBe('Servir até 12:25');
    expect(text({ promisedFulfillmentMaxAt: at(24 * 60) })).toBe('Entregar até 28/12, 12:00');
  });

  it('atrasado diz quanto e até quando era, também no pedido sem aceite', () => {
    const late = { promisedFulfillmentMaxAt: at(-6) };
    expect(text(late)).toBe('Atrasado 6 min · era até 11:54');
    expect(text({ ...late, status: 'PENDING' })).toBe('Atrasado 6 min · era até 11:54');
    expect(text({ promisedFulfillmentMaxAt: new Date(now - 20_000).toISOString() })).toBe(
      'Atrasado 1 min · era até 11:59',
    );
  });

  it('na rua mostra quem leva', () => {
    const riding = { status: 'OUT_FOR_DELIVERY', courierName: 'Lucas' } as const;
    expect(text(riding)).toBe('Com Lucas · até 12:25');
    expect(text({ ...riding, courierName: null })).toBe('Entregar até 12:25');
    expect(text({ ...riding, promisedFulfillmentMaxAt: at(-6) })).toMatch(/^Atrasado 6 min/);
  });

  it('sem previsão, antigo, agendado e encerrado', () => {
    expect(text({ promisedFulfillmentMaxAt: null })).toBe('Há 20 min');
    expect(
      text({ createdAt: at(-10 * 24 * 60), promisedFulfillmentMaxAt: at(-10 * 24 * 60) }),
    ).toBe('Aberto há 10 dias');
    // Agendado ainda fora do quadro: o relógio da espera não começou.
    expect(
      text({
        status: 'PENDING',
        stageStartedAt: at(60),
        scheduledFor: at(120),
        promisedFulfillmentMaxAt: at(140),
      }),
    ).toBe('Entregar até 14:20');
    expect(text({ status: 'DELIVERED' })).toBe('Concluído às 11:50');
    expect(text({ status: 'CANCELLED' })).toBe('Cancelado às 11:50');
  });
});
