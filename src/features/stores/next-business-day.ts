import type { ExtraPrepLimits } from '@/domain/orders/prep-time';
import {
  addLocalDays,
  createOpeningIntervalResolver,
  storeLocalDateTime,
  storeWallTimeAsUtc,
  type StoreAvailabilityInput,
} from '@/features/stores/availability';

export type StoreSchedule = Pick<
  StoreAvailabilityInput,
  'timeZone' | 'openingHours' | 'scheduleExceptions'
>;

/** Até esta hora, com a loja fechada, ainda é o dia anterior. Também é a volta sem horário. */
const DAY_TURNS_AT = '05:00';
/** Cobre férias longas cadastradas como dias fechados. */
const MAX_DAYS_AHEAD = 120;

/** Expediente em curso; o que cruza a meia-noite conta na véspera. */
function currentOpening(schedule: StoreSchedule, now: Date) {
  const { intervalInstants, hasException } = createOpeningIntervalResolver(schedule);
  const { date: today } = storeLocalDateTime(now, schedule.timeZone);
  for (const date of hasException(today) ? [today] : [addLocalDays(today, -1), today]) {
    const interval = intervalInstants(date);
    if (interval && now >= interval.startsAt && now < interval.endsAt) return interval;
  }
  return null;
}

/** Dia de funcionamento em curso. */
export function businessDate(schedule: StoreSchedule, now: Date) {
  const opening = currentOpening(schedule, now);
  if (opening) return opening.date;
  const local = storeLocalDateTime(now, schedule.timeZone);
  return local.time < DAY_TURNS_AT ? addLocalDays(local.date, -1) : local.date;
}

/**
 * Instante em que `businessDate` passa a responder esta data: a virada das 5h, ou
 * antes se a loja abre de madrugada, ou depois se a véspera ainda estava aberta.
 */
export function businessDayStart(schedule: StoreSchedule, date: string): Date {
  const { intervalInstants, hasException } = createOpeningIntervalResolver(schedule);
  const own = intervalInstants(date);
  let start = storeWallTimeAsUtc(date, DAY_TURNS_AT, schedule.timeZone);
  if (own && own.startsAt < start) start = own.startsAt;
  const previous = hasException(date) ? null : intervalInstants(addLocalDays(date, -1));
  return previous && previous.endsAt > start ? previous.endsAt : start;
}

/** Até onde o "Mais tempo" pode ir agora, ou `null` fora do expediente. */
export function extraPrepLimits(schedule: StoreSchedule, now = new Date()): ExtraPrepLimits | null {
  const opening = currentOpening(schedule, now);
  if (!opening) return null;
  // Loja 24 horas: a virada do dia não é fechamento, então 1 ou 2 horas passam por ela.
  const next = createOpeningIntervalResolver(schedule).intervalInstants(
    addLocalDays(opening.date, 1),
  );
  const keepsOpen = next && next.startsAt.getTime() - opening.endsAt.getTime() <= 60_000;
  return {
    closesAt: opening.endsAt.toISOString(),
    hoursLimit: (keepsOpen ? next.endsAt : opening.endsAt).toISOString(),
  };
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
