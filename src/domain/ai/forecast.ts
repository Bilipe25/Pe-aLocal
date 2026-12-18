import { addLocalDays } from '@/domain/reports/report-period';

// =============================================================================
// Previsões simples (calculadas aqui, não pela IA)
// =============================================================================
//
// A IA não faz conta: a previsão é a média do mesmo dia da semana nas últimas
// semanas. O texto deixa claro que é uma estimativa.

export interface DailyPoint {
  /** AAAA-MM-DD no fuso da loja. */
  localDate: string;
  orderCount: number;
  completedValueCents: number;
}

export interface WeekdayForecast {
  localDate: string;
  weekdayLabel: string;
  /** Quantos dias iguais entraram na média. */
  samples: number;
  averageOrders: number;
  averageValueCents: number;
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const WEEKDAYS_PLURAL = [
  'domingos',
  'segundas',
  'terças',
  'quartas',
  'quintas',
  'sextas',
  'sábados',
];

export function weekdayIndex(localDate: string) {
  const [year, month, day] = localDate.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day!, 12)).getUTCDay();
}

export function weekdayName(localDate: string, plural = false) {
  return (plural ? WEEKDAYS_PLURAL : WEEKDAYS)[weekdayIndex(localDate)]!;
}

/**
 * Média do mesmo dia da semana nas últimas `weeks` semanas, só com dias
 * anteriores a `today` e a partir do primeiro dia com pedido (loja nova não
 * puxa a média para baixo). Precisa de pelo menos 2 dias iguais.
 */
export function weekdayForecast(
  points: DailyPoint[],
  targetDate: string,
  today: string,
  weeks = 4,
): WeekdayForecast | null {
  const byDate = new Map(points.map((point) => [point.localDate, point]));
  const firstActive = points
    .filter((point) => point.orderCount > 0)
    .map((point) => point.localDate)
    .sort()[0];
  if (!firstActive) return null;

  const samples: DailyPoint[] = [];
  for (let week = 1; week <= weeks; week += 1) {
    const date = addLocalDays(targetDate, -7 * week);
    if (date >= today || date < firstActive) continue;
    samples.push(byDate.get(date) ?? { localDate: date, orderCount: 0, completedValueCents: 0 });
  }
  if (samples.length < 2) return null;
  const sum = (pick: (point: DailyPoint) => number) =>
    samples.reduce((total, point) => total + pick(point), 0);
  return {
    localDate: targetDate,
    weekdayLabel: weekdayName(targetDate),
    samples: samples.length,
    averageOrders: Math.round((sum((point) => point.orderCount) / samples.length) * 10) / 10,
    averageValueCents: Math.round(sum((point) => point.completedValueCents) / samples.length),
  };
}

/** Média por dia da semana (domingo a sábado) num intervalo de dias. */
export function weekdayAverages(points: DailyPoint[], startDate: string, endDate: string) {
  const totals = WEEKDAYS.map(() => ({ days: 0, orders: 0, valueCents: 0 }));
  const byDate = new Map(points.map((point) => [point.localDate, point]));
  for (let date = startDate; date <= endDate; date = addLocalDays(date, 1)) {
    const point = byDate.get(date);
    const slot = totals[weekdayIndex(date)]!;
    slot.days += 1;
    slot.orders += point?.orderCount ?? 0;
    slot.valueCents += point?.completedValueCents ?? 0;
  }
  return totals.map((slot, index) => ({
    weekday: WEEKDAYS[index]!,
    days: slot.days,
    averageOrders: slot.days ? Math.round((slot.orders / slot.days) * 10) / 10 : 0,
    averageValueCents: slot.days ? Math.round(slot.valueCents / slot.days) : 0,
  }));
}
