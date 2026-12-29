import { panelTransition } from '@/features/stores/panel-hours';
import { describe, expect, it } from 'vitest';

import {
  customerAvailabilityDetail,
  evaluateEffectiveStoreAvailability,
  formatTransition,
  type StoreAvailabilityInput,
} from '@/features/stores/availability';

function availabilityInput(
  overrides: Partial<StoreAvailabilityInput> = {},
): StoreAvailabilityInput {
  return {
    tenantStatus: 'ACTIVE',
    storeStatus: 'OPEN',
    isActive: true,
    isReady: true,
    timeZone: 'America/Fortaleza',
    openingHours: [{ dayOfWeek: 'MONDAY', openTime: '18:00', closeTime: '23:00' }],
    scheduleExceptions: [],
    ...overrides,
  };
}

describe('disponibilidade efetiva da loja', () => {
  it('abre dentro do intervalo local da loja e informa o próximo fechamento', () => {
    const result = evaluateEffectiveStoreAvailability(
      availabilityInput(),
      new Date('2026-07-20T22:00:00.000Z'), // segunda, 19h em Fortaleza
    );

    expect(result).toMatchObject({ acceptingOrders: true, state: 'OPEN' });
    expect(result.nextTransitionAt?.toISOString()).toBe('2026-07-21T02:00:00.000Z');
  });

  it('considera o trecho após meia-noite do intervalo do dia anterior', () => {
    const result = evaluateEffectiveStoreAvailability(
      availabilityInput({
        openingHours: [{ dayOfWeek: 'MONDAY', openTime: '18:00', closeTime: '02:00' }],
      }),
      new Date('2026-07-21T04:00:00.000Z'), // terça, 01h em Fortaleza
    );

    expect(result).toMatchObject({ acceptingOrders: true, state: 'OPEN' });
    expect(result.nextTransitionAt?.toISOString()).toBe('2026-07-21T05:00:00.000Z');
  });

  it('faz uma exceção CLOSED prevalecer sobre o horário semanal', () => {
    const result = evaluateEffectiveStoreAvailability(
      availabilityInput({
        scheduleExceptions: [
          {
            date: '2026-07-20',
            type: 'CLOSED',
            openTime: null,
            closeTime: null,
          },
        ],
      }),
      new Date('2026-07-20T22:00:00.000Z'),
    );

    expect(result).toMatchObject({
      acceptingOrders: false,
      state: 'CLOSED_BY_SCHEDULE',
    });
  });

  it('fecha toda a data excepcional, inclusive o intervalo iniciado na véspera', () => {
    const result = evaluateEffectiveStoreAvailability(
      availabilityInput({
        openingHours: [{ dayOfWeek: 'MONDAY', openTime: '18:00', closeTime: '02:00' }],
        scheduleExceptions: [
          {
            date: '2026-07-21',
            type: 'CLOSED',
            openTime: null,
            closeTime: null,
          },
        ],
      }),
      new Date('2026-07-21T04:00:00.000Z'), // terça, 01h em Fortaleza
    );

    expect(result).toMatchObject({
      acceptingOrders: false,
      state: 'CLOSED_BY_SCHEDULE',
    });
  });

  it('usa horário especial inclusive quando atravessa a meia-noite', () => {
    const result = evaluateEffectiveStoreAvailability(
      availabilityInput({
        openingHours: [],
        scheduleExceptions: [
          {
            date: '2026-07-20',
            type: 'CUSTOM_HOURS',
            openTime: '20:00',
            closeTime: '01:00',
          },
        ],
      }),
      new Date('2026-07-21T03:30:00.000Z'), // terça, 00h30 em Fortaleza
    );

    expect(result).toMatchObject({ acceptingOrders: true, state: 'OPEN' });
  });

  it('prioriza suspensão, inatividade, pausa, fechamento manual e prontidão', () => {
    const now = new Date('2026-07-20T22:00:00.000Z');

    expect(
      evaluateEffectiveStoreAvailability(availabilityInput({ tenantStatus: 'SUSPENDED' }), now)
        .state,
    ).toBe('TENANT_SUSPENDED');
    expect(
      evaluateEffectiveStoreAvailability(availabilityInput({ isActive: false }), now).state,
    ).toBe('STORE_INACTIVE');
    expect(
      evaluateEffectiveStoreAvailability(availabilityInput({ storeStatus: 'PAUSED' }), now).state,
    ).toBe('PAUSED');
    expect(
      evaluateEffectiveStoreAvailability(availabilityInput({ storeStatus: 'CLOSED' }), now).state,
    ).toBe('MANUALLY_CLOSED');
    expect(
      evaluateEffectiveStoreAvailability(availabilityInput({ isReady: false }), now).state,
    ).toBe('NOT_READY');
  });

  it('não aceita fuso fora da lista aprovada', () => {
    const result = evaluateEffectiveStoreAvailability(
      availabilityInput({ timeZone: 'UTC' }),
      new Date('2026-07-20T22:00:00.000Z'),
    );

    expect(result).toMatchObject({ acceptingOrders: false, state: 'NOT_READY' });
  });
});

describe('customerAvailabilityDetail', () => {
  const base = { acceptingOrders: false, nextTransitionAt: null };

  it.each([
    ['OPEN', 'Aberta agora. Fecha hoje, 23:00.', 'Fecha hoje, 23:00.'],
    [
      'CLOSED_BY_SCHEDULE',
      'Fechada agora pelo horário. Abre amanhã, 11:00.',
      'Abre amanhã, 11:00.',
    ],
    ['CLOSED_BY_SCHEDULE', 'Fechada agora pelo horário de funcionamento.', 'Confira os horários.'],
    ['MANUALLY_CLOSED', 'A loja está fechada no momento.', 'Não está recebendo pedidos agora.'],
    ['PAUSED', 'Os pedidos estão pausados temporariamente.', 'Volte em alguns minutos.'],
  ] as const)('%s: "%s" vira um complemento curto', (state, reason, expected) => {
    expect(customerAvailabilityDetail({ ...base, state, reason })).toBe(expected);
    // O selo já diz "Fechada"/"Aberta agora"; o complemento não repete.
    expect(customerAvailabilityDetail({ ...base, state, reason })).not.toMatch(/agora pelo/);
  });
});

describe('rótulo de abertura e fechamento', () => {
  const timeZone = 'America/Fortaleza';
  // 2026-07-27 é segunda-feira; 12:00Z = 09:00 em Fortaleza.
  const mondayMorning = new Date('2026-07-27T12:00:00.000Z');

  it('diz "hoje" quando abre no mesmo dia, em vez do nome do dia', () => {
    expect(formatTransition(new Date('2026-07-27T21:00:00.000Z'), timeZone, mondayMorning)).toBe(
      'hoje às 18:00',
    );
  });

  it('diz "amanhã" para o dia seguinte e o nome do dia dentro da semana', () => {
    expect(formatTransition(new Date('2026-07-28T14:00:00.000Z'), timeZone, mondayMorning)).toBe(
      'amanhã às 11:00',
    );
    expect(formatTransition(new Date('2026-07-30T21:00:00.000Z'), timeZone, mondayMorning)).toBe(
      'quinta-feira às 18:00',
    );
  });

  it('usa a data quando passa de uma semana', () => {
    expect(formatTransition(new Date('2026-08-04T21:00:00.000Z'), timeZone, mondayMorning)).toBe(
      '04/08 às 18:00',
    );
  });
});

describe('horário no painel', () => {
  const timeZone = 'America/Fortaleza';
  const now = new Date('2026-07-27T23:00:00.000Z'); // 20h na loja

  it.each([
    ['2026-07-28T01:00:00.000Z', 'às 22:00'],
    ['2026-07-28T03:00:00.000Z', 'à meia-noite'],
    ['2026-07-28T05:00:00.000Z', 'amanhã às 02:00'],
    ['2026-07-30T21:00:00.000Z', 'quinta-feira às 18:00'],
  ])('%s vira "%s"', (instant, text) => {
    expect(panelTransition(new Date(instant), timeZone, now)).toBe(text);
  });
});
