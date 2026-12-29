import { describe, expect, it } from 'vitest';

import {
  businessDate,
  businessDayStart,
  type StoreSchedule,
} from '@/features/stores/next-business-day';

const everyDay = (openTime: string, closeTime: string): StoreSchedule => ({
  timeZone: 'America/Fortaleza',
  openingHours: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'].map(
    (dayOfWeek) => ({
      dayOfWeek,
      openTime,
      closeTime,
    }),
  ),
  scheduleExceptions: [],
});
const local = (value: string) => new Date(`${value}:00.000-03:00`);

describe('dia de funcionamento', () => {
  it('loja que fecha às 2h: a venda da 1h é do dia anterior', () => {
    const night = everyDay('18:00', '02:00');
    expect(businessDate(night, local('2026-12-27T01:00'))).toBe('2026-12-26');
    expect(businessDate(night, local('2026-12-27T03:00'))).toBe('2026-12-26');
    expect(businessDate(night, local('2026-12-27T05:00'))).toBe('2026-12-27');
    expect(businessDayStart(night, '2026-12-27')).toEqual(local('2026-12-27T05:00'));
  });

  it('sem horário cadastrado vira às 5h', () => {
    const none = { ...everyDay('10:00', '20:00'), openingHours: [] };
    expect(businessDayStart(none, '2026-12-27')).toEqual(local('2026-12-27T05:00'));
  });

  // O início calculado e a data em curso precisam contar a mesma história.
  it.each([
    ['dia comum', everyDay('10:00', '22:00')],
    ['fecha às 2h', everyDay('18:00', '02:00')],
    ['fecha às 6h', everyDay('20:00', '06:00')],
    ['abre às 4h', everyDay('04:00', '13:00')],
    ['24 horas', everyDay('00:00', '00:00')],
    [
      'exceção no meio',
      {
        ...everyDay('18:00', '06:00'),
        scheduleExceptions: [
          { date: '2026-12-27', type: 'CLOSED' as const, openTime: null, closeTime: null },
        ],
      },
    ],
  ])('a data muda exatamente no início do dia: %s', (_, schedule) => {
    for (const date of ['2026-12-26', '2026-12-27', '2026-12-28']) {
      const start = businessDayStart(schedule, date);
      expect(businessDate(schedule, start)).toBe(date);
      expect(businessDate(schedule, new Date(start.getTime() - 1000)) < date).toBe(true);
    }
  });
});
