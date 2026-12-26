import {
  addLocalDays,
  createOpeningIntervalResolver,
  storeLocalDateTime,
  storeWallTimeAsUtc,
  type StoreAvailabilityInput,
} from '@/features/stores/availability';

type StoreSchedule = Pick<
  StoreAvailabilityInput,
  'timeZone' | 'openingHours' | 'scheduleExceptions'
>;

/** Até esta hora, com a loja fechada, ainda é o dia anterior. Também é a volta sem horário. */
const DAY_TURNS_AT = '05:00';
/** Cobre férias longas cadastradas como dias fechados. */
const MAX_DAYS_AHEAD = 120;

/** Dia de funcionamento em curso: o expediente que cruza a meia-noite conta na véspera. */
function businessDate(schedule: StoreSchedule, now: Date) {
  const { intervalInstants, hasException } = createOpeningIntervalResolver(schedule);
  const local = storeLocalDateTime(now, schedule.timeZone);
  const yesterday = addLocalDays(local.date, -1);
  for (const date of hasException(local.date) ? [local.date] : [yesterday, local.date]) {
    const interval = intervalInstants(date);
    if (interval && now >= interval.startsAt && now < interval.endsAt) return date;
  }
  return local.time < DAY_TURNS_AT ? yesterday : local.date;
}

/**
 * Próxima abertura em outro dia de funcionamento. Quem fecha depois da meia-noite
 * não vê nada voltar no meio do expediente. Sem horário, vale 5h do dia seguinte.
 */
export function nextBusinessDayOpening(schedule: StoreSchedule, now = new Date()): Date {
  const { intervalInstants } = createOpeningIntervalResolver(schedule);
  const today = businessDate(schedule, now);
  for (let offset = 1; offset <= MAX_DAYS_AHEAD; offset += 1) {
    const interval = intervalInstants(addLocalDays(today, offset));
    if (interval && interval.startsAt > now) return interval.startsAt;
  }
  return storeWallTimeAsUtc(addLocalDays(today, 1), DAY_TURNS_AT, schedule.timeZone);
}
