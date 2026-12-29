import {
  businessDate,
  businessDayStart,
  type StoreSchedule,
} from '@/features/stores/next-business-day';
import type { ReportSeriesGranularity, ReportsPeriodInput } from '@/types/reports';

const DAY_IN_MS = 86_400_000;

function localDateToUtc(localDate: string): Date {
  const [year, month, day] = localDate.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function addLocalDays(localDate: string, amount: number): string {
  const date = localDateToUtc(localDate);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function inclusiveLocalDays(startLocalDate: string, endLocalDate: string): number {
  return (
    Math.floor(
      (localDateToUtc(endLocalDate).getTime() - localDateToUtc(startLocalDate).getTime()) /
        DAY_IN_MS,
    ) + 1
  );
}

function formatLocalDate(localDate: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('pt-BR', { ...options, timeZone: 'UTC' })
    .format(localDateToUtc(localDate))
    .replace('.', '');
}

function formatPeriodLabel(startLocalDate: string, endLocalDate: string): string {
  if (startLocalDate === endLocalDate) {
    return formatLocalDate(startLocalDate, { day: '2-digit', month: 'short', year: 'numeric' });
  }
  const start = formatLocalDate(startLocalDate, { day: '2-digit', month: 'short' });
  const end = formatLocalDate(endLocalDate, { day: '2-digit', month: 'short', year: 'numeric' });
  return `${start}–${end}`;
}

const LAST_WEEKDAY = [
  'Domingo passado',
  'Segunda passada',
  'Terça passada',
  'Quarta passada',
  'Quinta passada',
  'Sexta passada',
  'Sábado passado',
] as const;

export interface ResolvedReportPeriod {
  preset: ReportsPeriodInput['preset'];
  label: string;
  comparisonLabel: string;
  startLocalDate: string;
  endLocalDate: string;
  todayLocalDate: string;
  previousStartLocalDate: string;
  previousEndLocalDate: string;
  durationDays: number;
  granularity: ReportSeriesGranularity;
  current: { start: Date; end: Date };
  previous: { start: Date; end: Date };
}

/**
 * O dia é o de funcionamento da loja, como no Fechamento: a madrugada fica com a noite
 * anterior. O período anterior volta semanas inteiras e para na mesma hora, então cada dia
 * é comparado com o mesmo dia da semana e nenhum dia pela metade enfrenta um dia inteiro.
 */
export function resolveReportPeriod(
  input: ReportsPeriodInput,
  schedule: StoreSchedule,
  now: Date = new Date(),
): ResolvedReportPeriod {
  const today = businessDate(schedule, now);
  let startLocalDate: string;
  let endLocalDate: string;

  if (input.preset === 'CUSTOM') {
    startLocalDate = input.startLocalDate;
    endLocalDate = input.endLocalDate;
  } else if (input.preset === 'YESTERDAY') {
    startLocalDate = addLocalDays(today, -1);
    endLocalDate = startLocalDate;
  } else if (input.preset === 'THIS_MONTH') {
    startLocalDate = `${today.slice(0, 8)}01`;
    endLocalDate = today;
  } else {
    const days = input.preset === 'TODAY' ? 1 : input.preset === 'LAST_7_DAYS' ? 7 : 30;
    startLocalDate = addLocalDays(today, -(days - 1));
    endLocalDate = today;
  }

  const durationDays = inclusiveLocalDays(startLocalDate, endLocalDate);
  if (durationDays < 1 || durationDays > 365) {
    throw new RangeError('O período de relatórios deve ter entre 1 e 365 dias.');
  }

  const shiftDays = Math.ceil(durationDays / 7) * 7;
  const dayStart = (date: string) => businessDayStart(schedule, date);
  const back = (date: string) => addLocalDays(date, -shiftDays);
  const start = dayStart(startLocalDate);
  const fullEnd = dayStart(addLocalDays(endLocalDate, 1));
  const previousStart = dayStart(back(startLocalDate));
  const inProgress = now < fullEnd;

  let end = fullEnd;
  let previousEnd = dayStart(addLocalDays(back(endLocalDate), 1));
  if (inProgress) {
    end = now > start ? now : start;
    const elapsedToday = now.getTime() - dayStart(today).getTime();
    const sameMoment = new Date(dayStart(back(today)).getTime() + elapsedToday);
    const dayAfter = dayStart(addLocalDays(back(today), 1));
    const matched = sameMoment < dayAfter ? sameMoment : dayAfter;
    previousEnd = now > start ? matched : previousStart;
  }

  const previousStartLocalDate = back(startLocalDate);
  const previousEndLocalDate = back(endLocalDate);
  const isToday = startLocalDate === today && endLocalDate === today;
  const previousLabel = isToday
    ? LAST_WEEKDAY[localDateToUtc(today).getUTCDay()]!
    : input.preset === 'YESTERDAY'
      ? `${formatLocalDate(previousStartLocalDate, { weekday: 'long' })} da semana anterior`
      : formatPeriodLabel(previousStartLocalDate, previousEndLocalDate);

  return {
    preset: input.preset,
    label:
      input.preset === 'TODAY'
        ? `Hoje, até ${new Intl.DateTimeFormat('pt-BR', { timeZone: schedule.timeZone, hour: '2-digit', minute: '2-digit' }).format(now)}`
        : input.preset === 'YESTERDAY'
          ? `Ontem, ${formatLocalDate(startLocalDate, { day: 'numeric', month: 'long' })}`
          : formatPeriodLabel(startLocalDate, endLocalDate),
    comparisonLabel: inProgress ? `${previousLabel}, até a mesma hora` : previousLabel,
    startLocalDate,
    endLocalDate,
    todayLocalDate: today,
    previousStartLocalDate,
    previousEndLocalDate,
    durationDays,
    granularity: durationDays === 1 ? 'HOUR' : durationDays <= 14 ? 'DAY' : 'WEEK',
    current: { start, end },
    previous: { start: previousStart, end: previousEnd },
  };
}
