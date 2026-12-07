import { describe, expect, it } from 'vitest';

import type {
  EffectiveStoreAvailabilityState,
  StoreAvailabilityInput,
} from '@/features/stores/availability';
import {
  canScheduleOrders,
  formatScheduledSlotLabel,
  isScheduledOrderAwaitingRelease,
  listScheduledOrderSlots,
  validateScheduledOrderSlot,
  type SchedulingCalendarInput,
  type StoreSchedulingSettings,
} from '@/features/stores/scheduling';

// 2026-07-20 é uma segunda-feira.
const MONDAY_MORNING_FORTALEZA = new Date('2026-07-20T13:00:00.000Z'); // 10h em Fortaleza

function calendar(overrides: Partial<SchedulingCalendarInput> = {}): SchedulingCalendarInput {
  return {
    timeZone: 'America/Fortaleza',
    openingHours: [{ dayOfWeek: 'MONDAY', openTime: '18:00', closeTime: '23:00' }],
    scheduleExceptions: [],
    ...overrides,
  };
}

function settings(overrides: Partial<StoreSchedulingSettings> = {}): StoreSchedulingSettings {
  return {
    enabled: true,
    allowWhileOpen: false,
    leadMinutes: 60,
    maxDaysAhead: 0,
    slotMinutes: 30,
    ...overrides,
  };
}

function starts(slots: { startsAt: Date }[]) {
  return slots.map((slot) => slot.startsAt.toISOString());
}

describe('geração de horários agendáveis', () => {
  it('gera horários alinhados à abertura, inteiros dentro do expediente e no fuso da loja', () => {
    const slots = listScheduledOrderSlots(calendar(), settings(), MONDAY_MORNING_FORTALEZA);

    expect(slots).toHaveLength(10);
    expect(slots[0]).toMatchObject({ localDate: '2026-07-20' });
    expect(slots[0].startsAt.toISOString()).toBe('2026-07-20T21:00:00.000Z');
    expect(slots[0].endsAt.toISOString()).toBe('2026-07-20T21:30:00.000Z');
    // 22:30–23:00 local é o último horário; 23:00 já é fechamento.
    expect(slots.at(-1)?.startsAt.toISOString()).toBe('2026-07-21T01:30:00.000Z');
    expect(slots.at(-1)?.endsAt.toISOString()).toBe('2026-07-21T02:00:00.000Z');
  });

  it('descarta o horário que não cabe inteiro antes do fechamento', () => {
    const slots = listScheduledOrderSlots(
      calendar({ openingHours: [{ dayOfWeek: 'MONDAY', openTime: '18:00', closeTime: '19:45' }] }),
      settings(),
      MONDAY_MORNING_FORTALEZA,
    );

    expect(starts(slots)).toEqual([
      '2026-07-20T21:00:00.000Z',
      '2026-07-20T21:30:00.000Z',
      '2026-07-20T22:00:00.000Z',
    ]);
  });

  it('respeita a antecedência mínima a partir de agora', () => {
    const slots = listScheduledOrderSlots(
      calendar(),
      settings({ leadMinutes: 60 }),
      new Date('2026-07-20T20:30:00.000Z'), // 17:30 local, loja ainda fechada
    );

    expect(slots[0].startsAt.toISOString()).toBe('2026-07-20T21:30:00.000Z'); // 18:30 local
  });

  it.each([
    ['America/Noronha', '2026-07-20T20:00:00.000Z'], // UTC-2
    ['America/Sao_Paulo', '2026-07-20T21:00:00.000Z'], // UTC-3
    ['America/Manaus', '2026-07-20T22:00:00.000Z'], // UTC-4
    ['America/Rio_Branco', '2026-07-20T23:00:00.000Z'], // UTC-5
  ])('converte a abertura local de %s para UTC', (timeZone, expectedFirstSlot) => {
    const slots = listScheduledOrderSlots(
      calendar({ timeZone }),
      settings({ leadMinutes: 0 }),
      new Date('2026-07-20T12:00:00.000Z'),
    );

    expect(slots[0].startsAt.toISOString()).toBe(expectedFirstSlot);
    expect(slots[0].localDate).toBe('2026-07-20');
  });

  it('mantém UTC-3 em São Paulo no antigo período de horário de verão', () => {
    // 2026-11-16 é segunda; o Brasil não adota horário de verão desde 2019.
    const slots = listScheduledOrderSlots(
      calendar({ timeZone: 'America/Sao_Paulo' }),
      settings({ leadMinutes: 0 }),
      new Date('2026-11-16T12:00:00.000Z'),
    );

    expect(slots[0].startsAt.toISOString()).toBe('2026-11-16T21:00:00.000Z');
  });

  describe('expediente que cruza a meia-noite', () => {
    const overnight = calendar({
      openingHours: [{ dayOfWeek: 'MONDAY', openTime: '22:00', closeTime: '02:00' }],
    });

    it('inclui os horários após a meia-noite quando o dia seguinte está no limite', () => {
      const slots = listScheduledOrderSlots(
        overnight,
        settings({ maxDaysAhead: 1 }),
        MONDAY_MORNING_FORTALEZA,
      );

      expect(starts(slots)).toEqual([
        '2026-07-21T01:00:00.000Z', // 22:00 segunda
        '2026-07-21T01:30:00.000Z',
        '2026-07-21T02:00:00.000Z',
        '2026-07-21T02:30:00.000Z',
        '2026-07-21T03:00:00.000Z', // 00:00 terça
        '2026-07-21T03:30:00.000Z',
        '2026-07-21T04:00:00.000Z',
        '2026-07-21T04:30:00.000Z', // 01:30–02:00 terça
      ]);
      expect(slots.at(-1)?.localDate).toBe('2026-07-21');
    });

    it('limita pela data local de início do horário', () => {
      const slots = listScheduledOrderSlots(
        overnight,
        settings({ maxDaysAhead: 0 }),
        MONDAY_MORNING_FORTALEZA,
      );

      expect(slots.every((slot) => slot.localDate === '2026-07-20')).toBe(true);
      expect(slots).toHaveLength(4);
    });

    it('oferece o restante do expediente iniciado na véspera quando a loja aceita agendar aberta', () => {
      const slots = listScheduledOrderSlots(
        overnight,
        settings({ leadMinutes: 30, allowWhileOpen: true }),
        new Date('2026-07-21T03:40:00.000Z'), // terça 00:40 local
      );

      expect(starts(slots)).toEqual(['2026-07-21T04:30:00.000Z']);
    });

    it('corta o trecho noturno quando o dia seguinte tem exceção de calendário', () => {
      const slots = listScheduledOrderSlots(
        calendar({
          openingHours: [{ dayOfWeek: 'MONDAY', openTime: '22:00', closeTime: '02:00' }],
          scheduleExceptions: [
            { date: '2026-07-21', type: 'CLOSED', openTime: null, closeTime: null },
          ],
        }),
        settings({ maxDaysAhead: 1 }),
        MONDAY_MORNING_FORTALEZA,
      );

      expect(slots.at(-1)?.endsAt.toISOString()).toBe('2026-07-21T03:00:00.000Z'); // 00:00 local
      expect(slots.every((slot) => slot.localDate === '2026-07-20')).toBe(true);
    });
  });

  it('aplica exceções de fechamento e horário especial em dias futuros', () => {
    const slots = listScheduledOrderSlots(
      calendar({
        openingHours: [
          { dayOfWeek: 'MONDAY', openTime: '18:00', closeTime: '19:00' },
          { dayOfWeek: 'TUESDAY', openTime: '18:00', closeTime: '19:00' },
          { dayOfWeek: 'WEDNESDAY', openTime: '18:00', closeTime: '19:00' },
        ],
        scheduleExceptions: [
          {
            date: new Date('2026-07-21T00:00:00.000Z'),
            type: 'CLOSED',
            openTime: null,
            closeTime: null,
          },
          { date: '2026-07-22', type: 'CUSTOM_HOURS', openTime: '11:00', closeTime: '12:00' },
        ],
      }),
      settings({ maxDaysAhead: 3, slotMinutes: 60 }),
      MONDAY_MORNING_FORTALEZA,
    );

    expect(slots.map((slot) => [slot.localDate, slot.startsAt.toISOString()])).toEqual([
      ['2026-07-20', '2026-07-20T21:00:00.000Z'],
      ['2026-07-22', '2026-07-22T14:00:00.000Z'],
    ]);
  });

  it('não gera horários quando o agendamento está desligado ou o tamanho é inválido', () => {
    expect(listScheduledOrderSlots(calendar(), settings({ enabled: false }))).toEqual([]);
    expect(
      listScheduledOrderSlots(calendar(), settings({ slotMinutes: 7 }), MONDAY_MORNING_FORTALEZA),
    ).toEqual([]);
  });

  it('formata o horário em pt-BR no fuso da loja', () => {
    expect(
      formatScheduledSlotLabel(
        '2026-07-20T21:00:00.000Z',
        '2026-07-20T21:30:00.000Z',
        'America/Fortaleza',
        MONDAY_MORNING_FORTALEZA,
      ),
    ).toBe('Hoje, 18:00–18:30');
    expect(
      formatScheduledSlotLabel(
        '2026-07-21T21:00:00.000Z',
        null,
        'America/Fortaleza',
        MONDAY_MORNING_FORTALEZA,
      ),
    ).toBe('Amanhã, 18:00');
  });
});

describe('quem pode agendar', () => {
  it.each<[EffectiveStoreAvailabilityState, boolean, boolean]>([
    ['CLOSED_BY_SCHEDULE', false, true],
    ['OPEN', false, false],
    ['OPEN', true, true],
    ['MANUALLY_CLOSED', true, false],
    ['PAUSED', true, false],
    ['TENANT_SUSPENDED', true, false],
    ['STORE_INACTIVE', true, false],
    ['NOT_READY', true, false],
  ])('estado %s (aberta: %s) → %s', (state, allowWhileOpen, expected) => {
    expect(canScheduleOrders({ state }, { enabled: true, allowWhileOpen })).toBe(expected);
  });

  it('nunca agenda com o recurso desligado', () => {
    expect(
      canScheduleOrders({ state: 'CLOSED_BY_SCHEDULE' }, { enabled: false, allowWhileOpen: true }),
    ).toBe(false);
  });
});

describe('validação do horário escolhido', () => {
  const closed = { state: 'CLOSED_BY_SCHEDULE' } as const;

  it('aceita um horário futuro oferecido pela loja', () => {
    const result = validateScheduledOrderSlot({
      calendar: calendar(),
      availability: closed,
      settings: settings(),
      requestedStartsAt: new Date('2026-07-20T22:30:00.000Z'),
      now: MONDAY_MORNING_FORTALEZA,
    });

    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.slot.endsAt.toISOString()).toBe('2026-07-20T23:00:00.000Z');
  });

  it('rejeita horário no passado ou dentro da antecedência mínima', () => {
    const result = validateScheduledOrderSlot({
      calendar: calendar(),
      availability: closed,
      settings: settings(),
      requestedStartsAt: new Date('2026-07-20T21:00:00.000Z'),
      now: new Date('2026-07-20T20:30:00.000Z'),
    });

    expect(result).toMatchObject({ ok: false, reason: 'SLOT_IN_PAST' });
  });

  it('rejeita horário fora da grade, fora do expediente ou além do limite de dias', () => {
    for (const requested of [
      '2026-07-20T21:10:00.000Z', // desalinhado
      '2026-07-20T15:00:00.000Z', // loja fechada (12h local)
      '2026-07-27T21:00:00.000Z', // próxima segunda, além de maxDaysAhead
    ]) {
      const result = validateScheduledOrderSlot({
        calendar: calendar(),
        availability: closed,
        settings: settings({ maxDaysAhead: 2 }),
        requestedStartsAt: new Date(requested),
        now: MONDAY_MORNING_FORTALEZA,
      });
      expect(result).toMatchObject({ ok: false, reason: 'SLOT_UNAVAILABLE' });
    }
  });

  it('rejeita data inválida', () => {
    const result = validateScheduledOrderSlot({
      calendar: calendar(),
      availability: closed,
      settings: settings(),
      requestedStartsAt: new Date('não é data'),
      now: MONDAY_MORNING_FORTALEZA,
    });
    expect(result).toMatchObject({ ok: false, reason: 'SLOT_UNAVAILABLE' });
  });

  it.each(['MANUALLY_CLOSED', 'PAUSED', 'TENANT_SUSPENDED', 'STORE_INACTIVE'] as const)(
    'bloqueia agendamento quando a loja está %s',
    (state) => {
      const result = validateScheduledOrderSlot({
        calendar: calendar(),
        availability: { state },
        settings: settings({ allowWhileOpen: true }),
        requestedStartsAt: new Date('2026-07-20T22:30:00.000Z'),
        now: MONDAY_MORNING_FORTALEZA,
      });
      expect(result).toMatchObject({ ok: false, reason: 'SCHEDULING_UNAVAILABLE' });
    },
  );
});

describe('liberação de pedidos agendados no painel', () => {
  it('mantém o pedido na fila de agendados até uma hora antes do horário', () => {
    const scheduledFor = new Date('2026-07-20T21:00:00.000Z');
    expect(
      isScheduledOrderAwaitingRelease(scheduledFor, new Date('2026-07-20T19:59:00.000Z')),
    ).toBe(true);
    expect(
      isScheduledOrderAwaitingRelease(scheduledFor, new Date('2026-07-20T20:00:00.000Z')),
    ).toBe(false);
    expect(isScheduledOrderAwaitingRelease(null)).toBe(false);
  });
});

// Garante que o tipo de entrada do calendário continua compatível com a disponibilidade.
const _compat: SchedulingCalendarInput = {} as StoreAvailabilityInput;
void _compat;
