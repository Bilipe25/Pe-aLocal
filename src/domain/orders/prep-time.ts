/**
 * Prazo de preparo e entrega: o único cálculo, usado no servidor e no navegador.
 * O "Mais tempo" soma minutos até uma hora marcada; a volta ao normal é só a
 * comparação com o relógio, sem rotina agendada.
 */
export const EXTRA_PREP_MINUTES = [10, 20, 30] as const;
export const EXTRA_PREP_DURATIONS = ['HOUR_1', 'HOUR_2', 'CLOSE'] as const;
export type ExtraPrepDuration = (typeof EXTRA_PREP_DURATIONS)[number];

export interface PrepTime {
  min: number;
  max: number;
  extraMinutes: number | null;
  /** Instante (ISO) em que volta ao normal. */
  extraUntil: string | null;
}

export interface PrepRange {
  min: number;
  max: number;
}

interface PrepTimeSettings {
  estimatedTimeMinMinutes?: number | null;
  estimatedTimeMaxMinutes?: number | null;
  extraPrepMinutes?: number | null;
  /** Vira texto quando passa pelo cache. */
  extraPrepUntil?: Date | string | null;
}

const DEFAULT_MIN = 30;
const DEFAULT_MAX = 50;
const MAX_MINUTES = 1440;
const zoneTimePattern =
  /^\s*([1-9]\d{0,3})(?:\s*[-\u2013]\s*([1-9]\d{0,3}))?\s*(?:min(?:uto)?s?)?\s*$/i;

function isSafeMinute(value: number) {
  return Number.isSafeInteger(value) && value >= 1 && value <= MAX_MINUTES;
}

export function toPrepTime(settings: PrepTimeSettings | null | undefined): PrepTime {
  const until = settings?.extraPrepUntil;
  return {
    min: settings?.estimatedTimeMinMinutes ?? DEFAULT_MIN,
    max: settings?.estimatedTimeMaxMinutes ?? DEFAULT_MAX,
    extraMinutes: settings?.extraPrepMinutes ?? null,
    extraUntil: until ? new Date(until).toISOString() : null,
  };
}

/** O tempo extra em vigor agora, ou `null`. */
export function activeExtraPrep(prep: PrepTime, now: Date | number) {
  if (!prep.extraMinutes || !prep.extraUntil) return null;
  if (Date.parse(prep.extraUntil) <= Number(now)) return null;
  return { minutes: prep.extraMinutes, until: prep.extraUntil };
}

/** Prazo cadastrado na região ("25-40 min"), ou o da loja quando não dá para ler. */
function baseRange(prep: PrepTime, zoneTime?: string | null): PrepRange {
  const match = zoneTime ? zoneTimePattern.exec(zoneTime) : null;
  if (match) {
    const min = Number(match[1]);
    const max = Number(match[2] ?? match[1]);
    if (isSafeMinute(min) && isSafeMinute(max) && max >= min) return { min, max };
  }
  const min = isSafeMinute(prep.min) ? prep.min : DEFAULT_MIN;
  const max = isSafeMinute(prep.max) && prep.max >= min ? prep.max : Math.max(min, DEFAULT_MAX);
  return { min, max };
}

/** Prazo que o cliente vê agora, já com o tempo extra. */
export function currentPrepRange(
  prep: PrepTime,
  now: Date | number,
  zoneTime?: string | null,
): PrepRange {
  const base = baseRange(prep, zoneTime);
  const extra = activeExtraPrep(prep, now)?.minutes ?? 0;
  return { min: base.min + extra, max: base.max + extra };
}

export function formatPrepRange({ min, max }: PrepRange) {
  return min === max ? `${min} min` : `${min}–${max} min`;
}

/** Muda quando o tempo extra liga, muda ou acaba, para o cardápio aberto se atualizar. */
export function prepTimeStamp(prep: PrepTime, now: Date | number) {
  const extra = activeExtraPrep(prep, now);
  return extra ? `+${extra.minutes}@${Date.parse(extra.until).toString(36)}` : '';
}

export interface ExtraPrepLimits {
  /** Fim do expediente em curso. */
  closesAt: string;
  /** Até onde 1 ou 2 horas podem ir; passa de `closesAt` só em loja que não fecha. */
  hoursLimit: string;
}

export function extraPrepUntil(
  limits: ExtraPrepLimits,
  duration: ExtraPrepDuration,
  now: Date | number,
) {
  if (duration === 'CLOSE') return new Date(limits.closesAt);
  const hours = duration === 'HOUR_1' ? 1 : 2;
  return new Date(Math.min(Number(now) + hours * 3_600_000, Date.parse(limits.hoursLimit)));
}

/**
 * Minutos prometidos quando o pedido foi feito. Só pedidos antigos, sem essa
 * gravação, caem na configuração atual da loja.
 */
export function promisedPrepMinutes(order: {
  promisedMinMinutes?: number | null;
  promisedMaxMinutes?: number | null;
  store: {
    settings: { estimatedTimeMinMinutes: number; estimatedTimeMaxMinutes: number } | null;
  };
}) {
  return {
    estimatedTimeMinMinutes:
      order.promisedMinMinutes ?? order.store.settings?.estimatedTimeMinMinutes ?? DEFAULT_MIN,
    estimatedTimeMaxMinutes:
      order.promisedMaxMinutes ?? order.store.settings?.estimatedTimeMaxMinutes ?? DEFAULT_MAX,
  };
}
