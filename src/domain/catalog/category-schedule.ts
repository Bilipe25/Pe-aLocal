import { isOfferScheduleActive, type OfferDayOfWeek } from '@/domain/offers/schedule';

export type CategoryWeekday = OfferDayOfWeek;

export interface CategorySchedule {
  availableWeekdays?: readonly CategoryWeekday[] | null;
  availableStartMinute?: number | null;
  availableEndMinuteExclusive?: number | null;
}

export const CATEGORY_WEEKDAYS: readonly { value: CategoryWeekday; short: string }[] = [
  { value: 'MONDAY', short: 'Seg' },
  { value: 'TUESDAY', short: 'Ter' },
  { value: 'WEDNESDAY', short: 'Qua' },
  { value: 'THURSDAY', short: 'Qui' },
  { value: 'FRIDAY', short: 'Sex' },
  { value: 'SATURDAY', short: 'Sáb' },
  { value: 'SUNDAY', short: 'Dom' },
];

export function hasCategorySchedule(schedule: CategorySchedule): boolean {
  return (
    (schedule.availableWeekdays?.length ?? 0) > 0 ||
    (schedule.availableStartMinute != null && schedule.availableEndMinuteExclusive != null)
  );
}

/** A categoria aparece agora? Sem dias e sem horas definidos, vale sempre. */
export function isCategoryAvailableAt(
  schedule: CategorySchedule,
  timeZone: string,
  now = new Date(),
): boolean {
  if (!hasCategorySchedule(schedule)) return true;
  try {
    return isOfferScheduleActive(
      {
        weekdays: schedule.availableWeekdays ?? [],
        startMinute: schedule.availableStartMinute ?? null,
        endMinuteExclusive: schedule.availableEndMinuteExclusive ?? null,
      },
      timeZone,
      now,
    );
  } catch {
    // Horário inválido no banco não pode esconder o cardápio inteiro.
    return true;
  }
}

export function minuteToTime(minute: number | null | undefined): string {
  if (minute == null) return '';
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

export function timeToMinute(value: string | null | undefined): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value?.trim() ?? '');
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Ex.: "Seg, Ter · 06:00 às 11:00". */
export function describeCategorySchedule(schedule: CategorySchedule): string | null {
  if (!hasCategorySchedule(schedule)) return null;
  const days = schedule.availableWeekdays ?? [];
  const dayLabel =
    days.length === 0 || days.length === 7
      ? 'Todos os dias'
      : CATEGORY_WEEKDAYS.filter((day) => days.includes(day.value))
          .map((day) => day.short)
          .join(', ');
  const start = schedule.availableStartMinute;
  const end = schedule.availableEndMinuteExclusive;
  if (start == null || end == null) return dayLabel;
  return `${dayLabel} · ${minuteToTime(start)} às ${minuteToTime(end)}`;
}
