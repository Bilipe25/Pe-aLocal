import {
  addLocalDays,
  customerAvailabilityDetail,
  formatTransition,
  storeLocalDateTime,
  type EffectiveStoreAvailability,
  type PublicStoreAvailabilityInput,
} from '@/features/stores/availability';

const DAY_NAMES = [
  ['SUNDAY', 'Domingo'],
  ['MONDAY', 'Segunda-feira'],
  ['TUESDAY', 'Terça-feira'],
  ['WEDNESDAY', 'Quarta-feira'],
  ['THURSDAY', 'Quinta-feira'],
  ['FRIDAY', 'Sexta-feira'],
  ['SATURDAY', 'Sábado'],
] as const;

export interface StoreWeekDay {
  /** Data local da loja (YYYY-MM-DD). */
  date: string;
  name: string;
  /** `null` quando a loja não abre nesse dia. */
  hours: { open: string; close: string } | null;
  isToday: boolean;
  /** Feriado ou horário especial, com a data curta ("25/12"). */
  specialDate: string | null;
}

/**
 * Horário dos próximos sete dias no fuso da loja, de segunda a domingo.
 * Datas com exceção (feriado, horário especial) substituem o horário comum.
 */
export function buildStoreWeek(
  input: Pick<PublicStoreAvailabilityInput, 'timeZone' | 'openingHours' | 'scheduleExceptions'>,
  now = new Date(),
): StoreWeekDay[] {
  const today = storeLocalDateTime(now, input.timeZone).date;
  const regular = new Map(input.openingHours.map((hour) => [hour.dayOfWeek, hour]));
  const exceptions = new Map(input.scheduleExceptions.map((item) => [item.date, item]));

  return Array.from({ length: 7 }, (_, offset) => {
    const date = addLocalDays(today, offset);
    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    const [key, name] = DAY_NAMES[weekday];
    const exception = exceptions.get(date);
    const source = exception
      ? exception.type === 'CUSTOM_HOURS'
        ? exception
        : null
      : (regular.get(key) ?? null);
    const day: StoreWeekDay = {
      date,
      name,
      hours:
        source?.openTime && source.closeTime
          ? { open: source.openTime, close: source.closeTime }
          : null,
      isToday: offset === 0,
      specialDate: exception ? `${date.slice(8, 10)}/${date.slice(5, 7)}` : null,
    };
    // Segunda = 0 … domingo = 6.
    return { day, position: (weekday + 6) % 7 };
  })
    .sort((a, b) => a.position - b.position)
    .map(({ day }) => day);
}

export interface StoreStatusSummary {
  tone: 'open' | 'closed' | 'paused';
  label: string;
  /** "fecha às 23:55", "abre amanhã às 11:00"… */
  detail: string | null;
}

/** Situação da loja em duas partes curtas: "Aberta agora" · "fecha à meia-noite". */
export function storeStatusSummary(
  availability: EffectiveStoreAvailability,
  timeZone: string,
  now = new Date(),
): StoreStatusSummary {
  if (availability.state === 'OPEN') {
    const closesAt = availability.nextTransitionAt;
    // Um turno nunca passa de 24 horas: a hora basta, sem "hoje" ou "amanhã".
    const time = closesAt ? storeLocalDateTime(closesAt, timeZone).time : null;
    return {
      tone: 'open',
      label: 'Aberta agora',
      detail: !time ? null : time === '00:00' ? 'fecha à meia-noite' : `fecha às ${time}`,
    };
  }
  if (availability.state === 'CLOSED_BY_SCHEDULE') {
    return {
      tone: 'closed',
      label: 'Fechada',
      detail: availability.nextTransitionAt
        ? `abre ${formatTransition(availability.nextTransitionAt, timeZone, now)}`
        : null,
    };
  }
  if (availability.state === 'PAUSED') {
    return { tone: 'paused', label: 'Pedidos pausados', detail: 'volte em alguns minutos' };
  }
  if (availability.state === 'MANUALLY_CLOSED') {
    return { tone: 'closed', label: 'Fechada', detail: 'sem receber pedidos agora' };
  }
  return {
    tone: 'closed',
    label: 'Indisponível',
    detail: customerAvailabilityDetail(availability),
  };
}
