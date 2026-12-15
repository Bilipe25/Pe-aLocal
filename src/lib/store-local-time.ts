import { storeLocalDateTime, storeWallTimeAsUtc } from '@/features/stores/availability';

/**
 * Campos `datetime-local` do painel trabalham no fuso da loja, não no do
 * navegador de quem está editando (ex.: dono viajando ou celular em outro fuso).
 */
export function isoToStoreLocalInput(value: string | null | undefined, timeZone: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const local = storeLocalDateTime(date, timeZone);
  return `${local.date}T${local.time}`;
}

export function storeLocalInputToIso(value: string | null | undefined, timeZone: string) {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/u.exec(value);
  if (!match) return null;
  return storeWallTimeAsUtc(match[1]!, match[2]!, timeZone).toISOString();
}
