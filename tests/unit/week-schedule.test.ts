import { describe, expect, it } from 'vitest';

import { evaluateEffectiveStoreAvailability } from '@/features/stores/availability';
import { buildStoreWeek, storeStatusSummary } from '@/features/stores/week-schedule';

const timeZone = 'America/Sao_Paulo';
const base = {
  tenantStatus: 'ACTIVE' as const,
  storeStatus: 'OPEN' as const,
  isActive: true,
  isReady: true,
  timeZone,
  openingHours: [
    { dayOfWeek: 'FRIDAY', openTime: '18:00', closeTime: '02:00' },
    { dayOfWeek: 'SATURDAY', openTime: '11:00', closeTime: '00:00' },
    { dayOfWeek: 'MONDAY', openTime: '11:00', closeTime: '23:00' },
  ],
  scheduleExceptions: [] as {
    date: string;
    type: 'CLOSED' | 'CUSTOM_HOURS';
    openTime: string | null;
    closeTime: string | null;
  }[],
};
/** Horário de Brasília (UTC-3). Sábado = 19/12/2026. */
const at = (local: string) => new Date(`${local}:00-03:00`);
const status = (local: string, input: Partial<typeof base> = {}) =>
  storeStatusSummary(
    evaluateEffectiveStoreAvailability({ ...base, ...input }, at(local)),
    timeZone,
    at(local),
  );

describe('situação da loja', () => {
  it('sábado das 11:00 às 00:00 aparece aberta às 22:00', () => {
    expect(status('2026-12-19T22:00')).toEqual({
      tone: 'open',
      label: 'Aberta agora',
      detail: 'fecha à meia-noite',
    });
  });

  it('fecha exatamente à meia-noite', () => {
    expect(status('2026-12-19T23:59').tone).toBe('open');
    expect(status('2026-12-20T00:00')).toMatchObject({
      label: 'Fechada',
      detail: 'abre amanhã às 11:00',
    });
  });

  it('continua aberta depois da meia-noite no turno que vira o dia', () => {
    expect(status('2026-12-19T01:30')).toMatchObject({ tone: 'open', detail: 'fecha às 02:00' });
    expect(status('2026-12-19T02:00')).toMatchObject({ detail: 'abre hoje às 11:00' });
  });

  it('não promete horário quando a loja foi fechada ou pausada à mão', () => {
    expect(status('2026-12-19T22:00', { storeStatus: 'CLOSED' as never }).label).toBe('Fechada');
    expect(status('2026-12-19T22:00', { storeStatus: 'PAUSED' as never }).label).toBe(
      'Pedidos pausados',
    );
  });
});

describe('semana de horários', () => {
  it('vai de segunda a domingo e destaca o dia no fuso da loja', () => {
    // 01:30 de domingo em UTC ainda é sábado à noite na loja.
    const week = buildStoreWeek(base, new Date('2026-12-20T01:30:00Z'));
    expect(week.map((day) => day.name)).toEqual([
      'Segunda-feira',
      'Terça-feira',
      'Quarta-feira',
      'Quinta-feira',
      'Sexta-feira',
      'Sábado',
      'Domingo',
    ]);
    expect(week.filter((day) => day.isToday).map((day) => day.name)).toEqual(['Sábado']);
    expect(week[5].hours).toEqual({ open: '11:00', close: '00:00' });
    expect(week[1].hours).toBeNull();
  });

  it('usa o feriado e o horário especial no lugar do horário comum', () => {
    const week = buildStoreWeek(
      {
        ...base,
        scheduleExceptions: [
          { date: '2026-12-25', type: 'CLOSED', openTime: null, closeTime: null },
          { date: '2026-12-24', type: 'CUSTOM_HOURS', openTime: '10:00', closeTime: '16:00' },
        ],
      },
      at('2026-12-23T12:00'),
    );
    expect(week[4]).toMatchObject({ name: 'Sexta-feira', hours: null, specialDate: '25/12' });
    expect(week[3]).toMatchObject({
      hours: { open: '10:00', close: '16:00' },
      specialDate: '24/12',
    });
  });
});
