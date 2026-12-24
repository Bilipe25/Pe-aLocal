import { APPROVED_STORE_TIME_ZONES } from '@/schemas/store';

export type EffectiveStoreAvailabilityState =
  | 'OPEN'
  | 'CLOSED_BY_SCHEDULE'
  | 'MANUALLY_CLOSED'
  | 'PAUSED'
  | 'TENANT_SUSPENDED'
  | 'ON_HOLD'
  | 'STORE_INACTIVE'
  | 'NOT_READY';

export interface EffectiveStoreAvailability {
  acceptingOrders: boolean;
  state: EffectiveStoreAvailabilityState;
  reason: string;
  nextTransitionAt: Date | null;
}

export interface StoreAvailabilityInput {
  tenantStatus: 'ACTIVE' | 'SUSPENDED' | 'PENDING';
  /**
   * Instante (ISO) a partir do qual a loja para de receber pedidos novos por
   * mensalidade atrasada. O nome é neutro porque chega ao navegador do cliente,
   * que só pode ver "Loja fechada no momento".
   */
  onHoldFrom?: string | null;
  storeStatus: 'OPEN' | 'CLOSED' | 'PAUSED';
  isActive: boolean;
  isReady: boolean;
  timeZone: string;
  openingHours: {
    dayOfWeek: string;
    openTime: string;
    closeTime: string;
  }[];
  scheduleExceptions: {
    date: Date | string;
    type: 'CLOSED' | 'CUSTOM_HOURS';
    openTime: string | null;
    closeTime: string | null;
  }[];
}

const DAY_OF_WEEK = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;
const APPROVED_TIME_ZONES = new Set<string>(APPROVED_STORE_TIME_ZONES);

interface LocalDateTime {
  date: string;
  time: string;
}

function dateKey(value: Date | string) {
  return typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function dayOfWeek(date: string) {
  return DAY_OF_WEEK[new Date(`${date}T00:00:00.000Z`).getUTCDay()];
}

function localDateTime(instant: Date, timeZone: string): LocalDateTime {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  };
}

function wallTimeAsUtc(date: string, time: string, timeZone: string) {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const desiredWallTime = Date.UTC(year, month - 1, day, hour, minute);
  let instant = new Date(desiredWallTime);

  // Intl não expõe diretamente a conversão de horário de parede para UTC.
  // Duas correções convergem para os fusos IANA brasileiros aprovados.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const local = localDateTime(instant, timeZone);
    const [localYear, localMonth, localDay] = local.date.split('-').map(Number);
    const [localHour, localMinute] = local.time.split(':').map(Number);
    const actualWallTime = Date.UTC(localYear, localMonth - 1, localDay, localHour, localMinute);
    const correction = desiredWallTime - actualWallTime;
    if (correction === 0) break;
    instant = new Date(instant.getTime() + correction);
  }

  return instant;
}

/**
 * "hoje às 18:00", "amanhã às 11:00" ou "quarta-feira às 18:00". Antes saía
 * "Abre segunda-feira 18:00" mesmo sendo segunda, o que parecia a semana seguinte.
 */
export function formatTransition(instant: Date, timeZone: string, now: Date = new Date()) {
  const time = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(instant);
  const instantDate = localDateTime(instant, timeZone).date;
  const today = localDateTime(now, timeZone).date;
  if (instantDate === today) return `hoje às ${time}`;
  if (instantDate === addDays(today, 1)) return `amanhã às ${time}`;
  const withinWeek = instantDate > today && instantDate < addDays(today, 7);
  const day = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    ...(withinWeek
      ? { weekday: 'long' as const }
      : { day: '2-digit' as const, month: '2-digit' as const }),
  }).format(instant);
  return `${day} às ${time}`;
}

function unavailable(
  state: Exclude<EffectiveStoreAvailabilityState, 'OPEN'>,
  reason: string,
  nextTransitionAt: Date | null = null,
): EffectiveStoreAvailability {
  return { acceptingOrders: false, state, reason, nextTransitionAt };
}

export interface OpeningInterval {
  /** Data local (YYYY-MM-DD) em que o expediente começa. */
  date: string;
  startsAt: Date;
  endsAt: Date;
}

/**
 * Resolve os expedientes da loja por data local, aplicando exceções de calendário.
 * Expedientes que cruzam a meia-noite terminam no dia seguinte.
 */
export function createOpeningIntervalResolver(
  input: Pick<StoreAvailabilityInput, 'timeZone' | 'openingHours' | 'scheduleExceptions'>,
) {
  const exceptions = new Map(input.scheduleExceptions.map((item) => [dateKey(item.date), item]));
  const hours = new Map(input.openingHours.map((item) => [item.dayOfWeek, item]));

  function intervalForDate(date: string) {
    const exception = exceptions.get(date);
    if (exception?.type === 'CLOSED') return null;
    if (exception?.type === 'CUSTOM_HOURS') {
      if (!exception.openTime || !exception.closeTime) return null;
      return { openTime: exception.openTime, closeTime: exception.closeTime };
    }
    const regular = hours.get(dayOfWeek(date));
    return regular ? { openTime: regular.openTime, closeTime: regular.closeTime } : null;
  }

  function intervalInstants(date: string): OpeningInterval | null {
    const interval = intervalForDate(date);
    if (!interval) return null;
    const crossesMidnight = interval.closeTime <= interval.openTime;
    return {
      date,
      startsAt: wallTimeAsUtc(date, interval.openTime, input.timeZone),
      endsAt: wallTimeAsUtc(
        crossesMidnight ? addDays(date, 1) : date,
        interval.closeTime,
        input.timeZone,
      ),
    };
  }

  return {
    hasException: (date: string) => exceptions.has(date),
    intervalInstants,
    /** Início (UTC) da data local informada, no fuso da loja. */
    startOfLocalDate: (date: string) => wallTimeAsUtc(date, '00:00', input.timeZone),
  };
}

export {
  addDays as addLocalDays,
  localDateTime as storeLocalDateTime,
  wallTimeAsUtc as storeWallTimeAsUtc,
};

export function evaluateEffectiveStoreAvailability(
  input: StoreAvailabilityInput,
  now = new Date(),
): EffectiveStoreAvailability {
  if (input.tenantStatus !== 'ACTIVE') {
    return unavailable(
      'TENANT_SUSPENDED',
      'Este estabelecimento está temporariamente indisponível.',
    );
  }
  if (input.onHoldFrom && now.getTime() >= Date.parse(input.onHoldFrom)) {
    return unavailable('ON_HOLD', 'Loja fechada no momento.');
  }
  if (!input.isActive) {
    return unavailable('STORE_INACTIVE', 'Este estabelecimento está temporariamente indisponível.');
  }
  if (input.storeStatus === 'PAUSED') {
    return unavailable('PAUSED', 'Os pedidos estão pausados temporariamente.');
  }
  if (input.storeStatus === 'CLOSED') {
    return unavailable('MANUALLY_CLOSED', 'A loja está fechada manualmente.');
  }
  if (!input.isReady || !APPROVED_TIME_ZONES.has(input.timeZone)) {
    return unavailable('NOT_READY', 'A loja ainda não está pronta para receber pedidos.');
  }

  const localNow = localDateTime(now, input.timeZone);
  const { hasException, intervalInstants } = createOpeningIntervalResolver(input);

  // Uma exceção da data atual substitui o calendário inteiro desse dia,
  // inclusive o trecho noturno iniciado na véspera.
  const currentIntervals = hasException(localNow.date)
    ? [localNow.date]
    : [addDays(localNow.date, -1), localNow.date];
  for (const date of currentIntervals) {
    const interval = intervalInstants(date);
    if (interval && now >= interval.startsAt && now < interval.endsAt) {
      return {
        acceptingOrders: true,
        state: 'OPEN',
        reason: `Aberta agora. Fecha ${formatTransition(interval.endsAt, input.timeZone, now)}.`,
        nextTransitionAt: interval.endsAt,
      };
    }
  }

  for (let offset = 0; offset <= 31; offset += 1) {
    const interval = intervalInstants(addDays(localNow.date, offset));
    if (interval && interval.startsAt > now) {
      return unavailable(
        'CLOSED_BY_SCHEDULE',
        `Fechada agora pelo horário. Abre ${formatTransition(interval.startsAt, input.timeZone, now)}.`,
        interval.startsAt,
      );
    }
  }

  return unavailable('CLOSED_BY_SCHEDULE', 'Fechada agora pelo horário de funcionamento.');
}

/**
 * Complemento curto, voltado ao cliente, para acompanhar o selo de status.
 * Evita repetir "Fechada agora" e não usa termos internos como "fechada manualmente".
 */
export function customerAvailabilityDetail(availability: EffectiveStoreAvailability): string {
  switch (availability.state) {
    case 'OPEN':
    case 'CLOSED_BY_SCHEDULE': {
      // "Aberta agora. Fecha …" / "Fechada agora pelo horário. Abre …" → só a transição.
      const transition = availability.reason.replace(/^[^.]+[.]\s*/, '').trim();
      if (transition) return transition;
      return availability.state === 'OPEN' ? 'Recebendo pedidos.' : 'Confira os horários.';
    }
    case 'MANUALLY_CLOSED':
      return 'Não está recebendo pedidos agora.';
    case 'PAUSED':
      return 'Volte em alguns minutos.';
    default:
      return availability.reason;
  }
}

/**
 * Entradas públicas da disponibilidade, seguras para cache e para o navegador.
 * Permitem renderizar a vitrine estaticamente e avaliar aberto/fechado com o
 * relógio do cliente; o servidor continua sendo a autoridade no checkout.
 */
export interface PublicStoreAvailabilityInput extends Omit<
  StoreAvailabilityInput,
  'scheduleExceptions'
> {
  scheduleExceptions: {
    date: string;
    type: 'CLOSED' | 'CUSTOM_HOURS';
    openTime: string | null;
    closeTime: string | null;
  }[];
  /** Configuração pública de pedidos agendados (ver `@/features/stores/scheduling`). */
  scheduling?: {
    enabled: boolean;
    allowWhileOpen: boolean;
    leadMinutes: number;
    maxDaysAhead: number;
    slotMinutes: number;
  };
}

/** Janela de exceções enviada ao cliente: véspera (turno noturno) até ~um mês à frente. */
const PUBLIC_EXCEPTION_WINDOW_PAST_DAYS = 2;
const PUBLIC_EXCEPTION_WINDOW_FUTURE_DAYS = 35;

export function toPublicStoreAvailabilityInput(
  input: StoreAvailabilityInput,
  now = new Date(),
): PublicStoreAvailabilityInput {
  const today = now.toISOString().slice(0, 10);
  const from = addDays(today, -PUBLIC_EXCEPTION_WINDOW_PAST_DAYS);
  const until = addDays(today, PUBLIC_EXCEPTION_WINDOW_FUTURE_DAYS);
  return {
    tenantStatus: input.tenantStatus,
    // Pausa futura não sai do servidor: só interessa ao dono.
    ...(input.onHoldFrom && now.getTime() >= Date.parse(input.onHoldFrom)
      ? { onHoldFrom: input.onHoldFrom }
      : {}),
    storeStatus: input.storeStatus,
    isActive: input.isActive,
    isReady: input.isReady,
    timeZone: input.timeZone,
    openingHours: input.openingHours.map((hour) => ({
      dayOfWeek: hour.dayOfWeek,
      openTime: hour.openTime,
      closeTime: hour.closeTime,
    })),
    scheduleExceptions: input.scheduleExceptions.flatMap((exception) => {
      const date = dateKey(exception.date);
      if (date < from || date > until) return [];
      return [
        {
          date,
          type: exception.type,
          openTime: exception.openTime,
          closeTime: exception.closeTime,
        },
      ];
    }),
  };
}
