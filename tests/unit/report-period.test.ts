import { describe, expect, it } from 'vitest';

import { resolveReportPeriod } from '@/domain/reports/report-period';
import type { StoreSchedule } from '@/features/stores/next-business-day';
import { reportsPeriodInputSchema } from '@/features/reports/schemas';

const schedule: StoreSchedule = {
  timeZone: 'America/Fortaleza',
  openingHours: (
    ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const
  ).map((dayOfWeek) => ({ dayOfWeek, openTime: '17:00', closeTime: '02:00' })),
  scheduleExceptions: [],
};
const iso = ({ start, end }: { start: Date; end: Date }) => [
  start.toISOString(),
  end.toISOString(),
];
/** Terça-feira, 19h34 em Fortaleza. */
const NOW = new Date('2026-08-18T22:34:00.000Z');

describe('períodos dos relatórios avançados', () => {
  it('compara Hoje com o mesmo dia da semana passada até a mesma hora', () => {
    const period = resolveReportPeriod({ preset: 'TODAY' }, schedule, NOW);

    expect(period.startLocalDate).toBe('2026-08-18');
    // O dia da loja vira às 5h, não à meia-noite.
    expect(iso(period.current)).toEqual(['2026-08-18T08:00:00.000Z', NOW.toISOString()]);
    expect(iso(period.previous)).toEqual(['2026-08-11T08:00:00.000Z', '2026-08-11T22:34:00.000Z']);
    expect(period.label).toBe('Hoje, até 19:34');
    expect(period.comparisonLabel).toBe('Terça passada, até a mesma hora');
    expect(period.granularity).toBe('HOUR');
  });

  it('de madrugada, com a loja aberta, Hoje ainda é a noite que começou ontem', () => {
    const night = new Date('2026-08-19T04:30:00.000Z');
    const period = resolveReportPeriod({ preset: 'TODAY' }, schedule, night);
    expect(period.startLocalDate).toBe('2026-08-18');
    expect(iso(period.current)).toEqual(['2026-08-18T08:00:00.000Z', night.toISOString()]);
    expect(iso(period.previous)).toEqual(['2026-08-11T08:00:00.000Z', '2026-08-12T04:30:00.000Z']);
  });

  it('7 e 30 dias voltam semanas inteiras: cada dia enfrenta o mesmo dia da semana', () => {
    const week = resolveReportPeriod({ preset: 'LAST_7_DAYS' }, schedule, NOW);
    expect([week.startLocalDate, week.endLocalDate]).toEqual(['2026-08-12', '2026-08-18']);
    expect([week.previousStartLocalDate, week.previousEndLocalDate]).toEqual([
      '2026-08-05',
      '2026-08-11',
    ]);
    expect(week.previous.end.toISOString()).toBe('2026-08-11T22:34:00.000Z');
    expect(week.comparisonLabel).toBe('05 de ago–11 de ago de 2026, até a mesma hora');

    const month = resolveReportPeriod({ preset: 'LAST_30_DAYS' }, schedule, NOW);
    expect([month.startLocalDate, month.previousStartLocalDate]).toEqual([
      '2026-07-20',
      '2026-06-15',
    ]);
    expect(month.previousEndLocalDate).toBe('2026-07-14');
    expect([month.durationDays, month.granularity]).toEqual([30, 'WEEK']);
  });

  it('Ontem é o dia inteiro da loja contra o mesmo dia da semana anterior', () => {
    const period = resolveReportPeriod({ preset: 'YESTERDAY' }, schedule, NOW);
    expect(iso(period.current)).toEqual(['2026-08-17T08:00:00.000Z', '2026-08-18T08:00:00.000Z']);
    expect(iso(period.previous)).toEqual(['2026-08-10T08:00:00.000Z', '2026-08-11T08:00:00.000Z']);
    expect(period.label).toBe('Ontem, 17 de agosto');
    expect(period.comparisonLabel).toBe('segunda-feira da semana anterior');
    expect(period.todayLocalDate).toBe('2026-08-18');
  });

  it('Este mês vai do dia 1 até agora; no dia 1 é só o dia de hoje', () => {
    const month = resolveReportPeriod({ preset: 'THIS_MONTH' }, schedule, NOW);
    expect([month.startLocalDate, month.endLocalDate]).toEqual(['2026-08-01', '2026-08-18']);
    // 18 dias voltam três semanas: sábado contra sábado, sem repetir nenhum dia.
    expect([month.previousStartLocalDate, month.previousEndLocalDate]).toEqual([
      '2026-07-11',
      '2026-07-28',
    ]);
    // Madrugada do dia 1: a loja ainda está no último dia do mês anterior.
    const night = new Date('2026-09-01T04:00:00.000Z');
    expect(resolveReportPeriod({ preset: 'THIS_MONTH' }, schedule, night).startLocalDate).toBe(
      '2026-08-01',
    );
    const first = new Date('2026-09-01T22:00:00.000Z');
    expect(resolveReportPeriod({ preset: 'THIS_MONTH' }, schedule, first).durationDays).toBe(1);
  });

  it('período fechado usa os dias inteiros; com hoje dentro, para na hora de agora', () => {
    const closed = resolveReportPeriod(
      { preset: 'CUSTOM', startLocalDate: '2026-08-08', endLocalDate: '2026-08-09' },
      schedule,
      NOW,
    );
    expect(iso(closed.current)).toEqual(['2026-08-08T08:00:00.000Z', '2026-08-10T08:00:00.000Z']);
    expect(iso(closed.previous)).toEqual(['2026-08-01T08:00:00.000Z', '2026-08-03T08:00:00.000Z']);
    expect(closed.comparisonLabel).not.toContain('mesma hora');

    const running = resolveReportPeriod(
      { preset: 'CUSTOM', startLocalDate: '2026-08-17', endLocalDate: '2026-08-31' },
      schedule,
      NOW,
    );
    expect(running.current.end).toEqual(NOW);
    // 15 dias voltam 21: o "hoje" anterior é outra terça-feira.
    expect(running.previous.end.toISOString()).toBe('2026-07-28T22:34:00.000Z');
  });

  it('período todo no futuro fica vazio, sem intervalo invertido', () => {
    const future = resolveReportPeriod(
      { preset: 'CUSTOM', startLocalDate: '2026-09-01', endLocalDate: '2026-09-02' },
      schedule,
      NOW,
    );
    expect(future.current.start).toEqual(future.current.end);
    expect(future.previous.start).toEqual(future.previous.end);
  });

  it('aceita no máximo 365 dias personalizados e rejeita datas invertidas', () => {
    expect(
      reportsPeriodInputSchema.safeParse({
        preset: 'CUSTOM',
        startLocalDate: '2025-08-19',
        endLocalDate: '2026-08-18',
      }).success,
    ).toBe(true);
    expect(
      reportsPeriodInputSchema.safeParse({
        preset: 'CUSTOM',
        startLocalDate: '2025-08-18',
        endLocalDate: '2026-08-18',
      }).success,
    ).toBe(false);
    expect(
      reportsPeriodInputSchema.safeParse({
        preset: 'CUSTOM',
        startLocalDate: '2026-08-19',
        endLocalDate: '2026-08-18',
      }).success,
    ).toBe(false);
  });
});
