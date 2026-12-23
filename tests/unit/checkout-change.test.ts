import { describe, expect, it } from 'vitest';

import {
  changeForError,
  changeSuggestions,
  describeCashChange,
  formatEstimateRange,
  parseChangeForCents,
} from '@/lib/storefront/checkout-change';

const plain = (text: string | null) => text?.replace(/ /g, ' ') ?? null;

describe('changeSuggestions', () => {
  it.each([
    [5_290, [6_000, 10_000]],
    [4_790, [5_000, 10_000]],
    [5_000, [6_000, 10_000]],
    [1_250, [2_000, 5_000]],
    [650, [1_000, 2_000]],
    [9_500, [10_000, 15_000]],
    [21_300, [22_000, 25_000]],
  ])('total %i sugere notas acima dele: %j', (total, expected) => {
    expect(changeSuggestions(total)).toEqual(expected);
  });
});

describe('parseChangeForCents', () => {
  it.each([
    ['50', 5000],
    ['50,5', 5050],
    ['50,00', 5000],
    ['R$ 100,00', 10000],
    ['1.250,00', 125000],
    ['1.250', 125000],
    ['50.5', 5050],
  ])('%s → %i', (text, cents) => {
    expect(parseChangeForCents(text)).toBe(cents);
  });

  it.each(['', '   ', 'abc', '10,999', '-5'])('rejeita %j', (text) => {
    expect(parseChangeForCents(text)).toBeNull();
  });
});

describe('changeForError', () => {
  it('pede um valor quando vazio', () => {
    expect(changeForError('', 4000)).toMatch(/Sem troco/);
  });

  it('recusa valor menor que o total já no passo de pagamento', () => {
    expect(plain(changeForError('30', 4250))).toBe(
      'O valor precisa ser igual ou maior que o total de R$ 42,50.',
    );
  });

  it('aceita valor igual ou maior', () => {
    expect(changeForError('42,50', 4250)).toBeNull();
    expect(changeForError('100', 4250)).toBeNull();
  });

  it('sem total conhecido só confere o formato', () => {
    expect(changeForError('10', null)).toBeNull();
  });
});

describe('describeCashChange', () => {
  it('mostra o troco que a loja precisa levar', () => {
    expect(plain(describeCashChange('100', 6750, false))).toBe(
      'Troco para R$ 100,00 · troco de R$ 32,50',
    );
  });

  it('valor exato e sem troco', () => {
    expect(plain(describeCashChange('67,50', 6750, false))).toBe(
      'Troco para R$ 67,50 · valor exato',
    );
    expect(describeCashChange('', 6750, true)).toBe('Sem troco');
  });

  it('nada a mostrar sem valor', () => {
    expect(describeCashChange('', 6750, false)).toBeNull();
  });
});

describe('formatEstimateRange', () => {
  it('formata faixa e valor único', () => {
    expect(formatEstimateRange(30, 45)).toBe('30–45 min');
    expect(formatEstimateRange(20, 20)).toBe('20 min');
    expect(formatEstimateRange(undefined, 40)).toBe('40 min');
    expect(formatEstimateRange(undefined, undefined)).toBeNull();
  });
});
