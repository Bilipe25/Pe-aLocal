import {
  addLocalDays,
  createOpeningIntervalResolver,
  storeLocalDateTime,
  type EffectiveStoreAvailability,
  type StoreAvailabilityInput,
} from './availability';

export const SCHEDULING_SLOT_MINUTE_OPTIONS = [15, 30, 60] as const;
export const SCHEDULING_MAX_DAYS_AHEAD_LIMIT = 14;
export const SCHEDULING_LEAD_MINUTES_LIMIT = 1440;
/**
 * Pedidos agendados ficam fora das colunas operacionais do painel (e dos alertas de SLA)
 * até faltar este intervalo para o horário escolhido pelo cliente.
 */
export const SCHEDULED_ORDER_RELEASE_LEAD_MINUTES = 60;

export interface StoreSchedulingSettings {
  enabled: boolean;
  allowWhileOpen: boolean;
  /** Antecedência mínima entre o momento do pedido e o início do horário. */
  leadMinutes: number;
  /** Quantos dias após hoje (no fuso da loja) o cliente pode escolher. 0 = só hoje. */
  maxDaysAhead: number;
  slotMinutes: number;
  /** Máximo de pedidos agendados por horário; null = sem limite. */
  maxOrdersPerSlot?: number | null;
}

export type SchedulingCalendarInput = Pick<
  StoreAvailabilityInput,
  'timeZone' | 'openingHours' | 'scheduleExceptions'
>;

export interface ScheduledOrderSlot {
  startsAt: Date;
  endsAt: Date;
  /** Data local (YYYY-MM-DD) do início do horário, no fuso da loja. */
  localDate: string;
}

export interface StoreSchedulingSettingsRow {
  schedulingEnabled: boolean;
  schedulingAllowWhileOpen: boolean;
  schedulingLeadMinutes: number;
  schedulingMaxDaysAhead: number;
  schedulingSlotMinutes: number;
  schedulingMaxOrdersPerSlot?: number | null;
}

export function schedulingSettingsFromRow(
  row: StoreSchedulingSettingsRow | null | undefined,
): StoreSchedulingSettings {
  return {
    enabled: row?.schedulingEnabled ?? false,
    allowWhileOpen: row?.schedulingAllowWhileOpen ?? false,
    leadMinutes: row?.schedulingLeadMinutes ?? 60,
    maxDaysAhead: row?.schedulingMaxDaysAhead ?? 2,
    slotMinutes: row?.schedulingSlotMinutes ?? 30,
    maxOrdersPerSlot: row?.schedulingMaxOrdersPerSlot ?? null,
  };
}

function isSupportedSlotSize(minutes: number) {
  return (SCHEDULING_SLOT_MINUTE_OPTIONS as readonly number[]).includes(minutes);
}

function clampInteger(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/**
 * Só lojas fechadas pelo horário de funcionamento aceitam agendamento.
 * Fechamento manual, pausa, loja inativa, tenant suspenso ou loja incompleta bloqueiam.
 */
export function canScheduleOrders(
  availability: Pick<EffectiveStoreAvailability, 'state'>,
  settings: Pick<StoreSchedulingSettings, 'enabled' | 'allowWhileOpen'>,
): boolean {
  if (!settings.enabled) return false;
  if (availability.state === 'CLOSED_BY_SCHEDULE') return true;
  return availability.state === 'OPEN' && settings.allowWhileOpen;
}

/**
 * Gera os horários agendáveis a partir do expediente da loja, no fuso da loja.
 * Cada horário cabe inteiro dentro de um expediente e começa alinhado à abertura.
 */
export function listScheduledOrderSlots(
  calendar: SchedulingCalendarInput,
  settings: StoreSchedulingSettings,
  now = new Date(),
): ScheduledOrderSlot[] {
  if (!settings.enabled || !isSupportedSlotSize(settings.slotMinutes)) return [];

  const slotMs = settings.slotMinutes * 60_000;
  const leadMinutes = clampInteger(settings.leadMinutes, 0, SCHEDULING_LEAD_MINUTES_LIMIT);
  const maxDaysAhead = clampInteger(settings.maxDaysAhead, 0, SCHEDULING_MAX_DAYS_AHEAD_LIMIT);
  const earliestStart = now.getTime() + leadMinutes * 60_000;
  const { hasException, intervalInstants, startOfLocalDate } =
    createOpeningIntervalResolver(calendar);

  const today = storeLocalDateTime(now, calendar.timeZone).date;
  const lastDate = addLocalDays(today, maxDaysAhead);
  const latestStartExclusive = startOfLocalDate(addLocalDays(lastDate, 1)).getTime();

  const slots = new Map<number, ScheduledOrderSlot>();
  // Começa na véspera para incluir o trecho após a meia-noite de um expediente noturno.
  for (let date = addLocalDays(today, -1); date <= lastDate; date = addLocalDays(date, 1)) {
    const interval = intervalInstants(date);
    if (!interval) continue;

    let endsAt = interval.endsAt.getTime();
    // Uma exceção no dia seguinte substitui o calendário inteiro daquele dia,
    // inclusive o trecho noturno iniciado na véspera.
    const nextDate = addLocalDays(date, 1);
    if (hasException(nextDate)) {
      endsAt = Math.min(endsAt, startOfLocalDate(nextDate).getTime());
    }

    for (let start = interval.startsAt.getTime(); start + slotMs <= endsAt; start += slotMs) {
      if (start < earliestStart) continue;
      if (start >= latestStartExclusive) break;
      if (slots.has(start)) continue;
      const startsAt = new Date(start);
      slots.set(start, {
        startsAt,
        endsAt: new Date(start + slotMs),
        localDate: storeLocalDateTime(startsAt, calendar.timeZone).date,
      });
    }
  }

  return [...slots.values()].sort(
    (left, right) => left.startsAt.getTime() - right.startsAt.getTime(),
  );
}

export type ScheduledSlotValidation =
  | { ok: true; slot: ScheduledOrderSlot }
  | {
      ok: false;
      reason: 'SCHEDULING_UNAVAILABLE' | 'SLOT_IN_PAST' | 'SLOT_UNAVAILABLE';
      message: string;
    };

export function validateScheduledOrderSlot(input: {
  calendar: SchedulingCalendarInput;
  availability: Pick<EffectiveStoreAvailability, 'state'>;
  settings: StoreSchedulingSettings;
  requestedStartsAt: Date;
  now?: Date;
}): ScheduledSlotValidation {
  const now = input.now ?? new Date();
  if (!canScheduleOrders(input.availability, input.settings)) {
    return {
      ok: false,
      reason: 'SCHEDULING_UNAVAILABLE',
      message: 'Esta loja não está aceitando pedidos agendados agora.',
    };
  }
  const requested = input.requestedStartsAt.getTime();
  if (!Number.isFinite(requested)) {
    return {
      ok: false,
      reason: 'SLOT_UNAVAILABLE',
      message: 'Escolha um dos horários disponíveis para agendar.',
    };
  }
  const leadMinutes = clampInteger(input.settings.leadMinutes, 0, SCHEDULING_LEAD_MINUTES_LIMIT);
  if (requested < now.getTime() + leadMinutes * 60_000) {
    return {
      ok: false,
      reason: 'SLOT_IN_PAST',
      message: 'Este horário não está mais disponível. Escolha outro horário.',
    };
  }
  const slot = listScheduledOrderSlots(input.calendar, input.settings, now).find(
    (candidate) => candidate.startsAt.getTime() === requested,
  );
  if (!slot) {
    return {
      ok: false,
      reason: 'SLOT_UNAVAILABLE',
      message: 'Escolha um dos horários disponíveis para agendar.',
    };
  }
  return { ok: true, slot };
}

/** Momento em que um pedido agendado volta às colunas operacionais do painel. */
export function scheduledOrderReleaseAt(scheduledFor: Date): Date {
  return new Date(scheduledFor.getTime() - SCHEDULED_ORDER_RELEASE_LEAD_MINUTES * 60_000);
}

export function isScheduledOrderAwaitingRelease(
  scheduledFor: Date | string | null | undefined,
  now = new Date(),
): boolean {
  if (!scheduledFor) return false;
  return scheduledOrderReleaseAt(new Date(scheduledFor)).getTime() > now.getTime();
}

function timeLabel(value: Date, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(value);
}

/** "Hoje", "Amanhã" ou "sáb., 07/12" para a data local do horário. */
export function formatScheduledDayLabel(localDate: string, timeZone: string, now = new Date()) {
  const today = storeLocalDateTime(now, timeZone).date;
  if (localDate === today) return 'Hoje';
  if (localDate === addLocalDays(today, 1)) return 'Amanhã';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  }).format(new Date(`${localDate}T12:00:00.000Z`));
}

/** "19:00–19:30" */
export function formatScheduledTimeRange(startsAt: Date, endsAt: Date, timeZone: string) {
  return `${timeLabel(startsAt, timeZone)}–${timeLabel(endsAt, timeZone)}`;
}

/** "Hoje, 19:00–19:30" / "sáb., 07/12, 19:00–19:30" */
export function formatScheduledSlotLabel(
  startsAt: Date | string,
  endsAt: Date | string | null,
  timeZone: string,
  now = new Date(),
) {
  const start = new Date(startsAt);
  const localDate = storeLocalDateTime(start, timeZone).date;
  const day = formatScheduledDayLabel(localDate, timeZone, now);
  const time = endsAt
    ? formatScheduledTimeRange(start, new Date(endsAt), timeZone)
    : timeLabel(start, timeZone);
  return `${day}, ${time}`;
}
