import { formatCurrency } from '@/lib/utils';

/**
 * Converte o "Troco para" digitado pelo cliente em centavos. Aceita "50",
 * "50,00", "R$ 50,00" e "1.250,00". Retorna null quando não dá para entender.
 */
export function parseChangeForCents(text: string | null | undefined): number | null {
  if (!text) return null;
  let normalized = text.replace(/R\$|\s| /gu, '');
  if (!normalized) return null;
  if (normalized.includes(',')) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/u.test(normalized)) {
    // "1.250" no Brasil é mil duzentos e cinquenta, não um e vinte e cinco.
    normalized = normalized.replace(/\./g, '');
  }
  if (!/^\d+(\.\d{1,2})?$/u.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return Number.isFinite(cents) ? cents : null;
}

/** As duas próximas notas acima do total: R$ 52,90 sugere 60 e 100; R$ 47,90, 50 e 100. */
export function changeSuggestions(totalCents: number): [number, number] {
  const above = (step: number) => (Math.floor(totalCents / step) + 1) * step;
  const candidates = [
    above(1_000),
    ...(totalCents < 2_000 ? [above(2_000)] : []),
    above(5_000),
    above(10_000),
    above(5_000) + 5_000,
  ];
  const [first, second] = [...new Set(candidates)].sort((a, b) => a - b);
  return [first!, second!];
}

/** Mensagem para o campo "Troco para", ou null quando o valor serve. */
export function changeForError(text: string | null | undefined, totalCents: number | null) {
  const cents = parseChangeForCents(text);
  if (cents === null || cents <= 0) return 'Informe o valor em dinheiro ou escolha “Sem troco”.';
  if (totalCents !== null && cents < totalCents) {
    return `O valor precisa ser igual ou maior que o total de ${formatCurrency(totalCents)}.`;
  }
  return null;
}

/** "Troco para R$ 100,00 · a loja leva R$ 32,50 de troco" para a revisão. */
export function describeCashChange(
  text: string | null | undefined,
  totalCents: number | null,
  withoutChange: boolean,
) {
  if (withoutChange) return 'Sem troco';
  const cents = parseChangeForCents(text);
  if (cents === null || cents <= 0) return null;
  const base = `Troco para ${formatCurrency(cents)}`;
  if (totalCents === null || cents < totalCents) return base;
  const change = cents - totalCents;
  return change === 0 ? `${base} · valor exato` : `${base} · troco de ${formatCurrency(change)}`;
}

export function formatEstimateRange(
  minMinutes: number | null | undefined,
  maxMinutes: number | null | undefined,
) {
  if (typeof minMinutes !== 'number' && typeof maxMinutes !== 'number') return null;
  const min = minMinutes ?? maxMinutes!;
  const max = maxMinutes ?? minMinutes!;
  return min === max ? `${min} min` : `${min}–${max} min`;
}
