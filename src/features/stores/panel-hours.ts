import {
  formatTransition,
  storeLocalDateTime,
  type EffectiveStoreAvailability,
} from '@/features/stores/availability';

/**
 * Horário como o lojista fala: "à meia-noite", "às 22:00", "amanhã às 02:00".
 * Só no painel: o cardápio do cliente continua com `formatTransition`.
 */
export function panelTransition(instant: Date, timeZone: string, now = new Date()) {
  const text = formatTransition(instant, timeZone, now);
  // 00:00 já é o dia seguinte no relógio, mas ninguém chama de "amanhã".
  if (text === 'amanhã às 00:00') return 'à meia-noite';
  return storeLocalDateTime(instant, timeZone).date === storeLocalDateTime(now, timeZone).date
    ? text.replace(/^hoje /, '')
    : text;
}

/** O motivo do status com o horário do jeito do painel. */
export function panelAvailabilityReason(
  availability: Pick<EffectiveStoreAvailability, 'state' | 'reason' | 'nextTransitionAt'>,
  timeZone: string,
  now = new Date(),
) {
  if (!availability.nextTransitionAt) return availability.reason;
  const when = panelTransition(new Date(availability.nextTransitionAt), timeZone, now);
  if (availability.state === 'OPEN') return `Aberta agora. Fecha ${when}.`;
  if (availability.state === 'CLOSED_BY_SCHEDULE') {
    return `Fechada agora pelo horário. Abre ${when}.`;
  }
  return availability.reason;
}
