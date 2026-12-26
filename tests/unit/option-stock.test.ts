import { describe, expect, it } from 'vitest';

import {
  isBlockedByStock,
  isOptionOnSale,
  optionNameKey,
  withoutOutOfStock,
} from '@/domain/catalog/option-stock';
import { nextBusinessDayOpening } from '@/features/stores/next-business-day';

const DAYS = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;

function schedule(
  open: string,
  close: string,
  options: {
    closedOn?: (typeof DAYS)[number][];
    exceptions?: Parameters<typeof nextBusinessDayOpening>[0]['scheduleExceptions'];
    timeZone?: string;
  } = {},
) {
  return {
    timeZone: options.timeZone ?? 'America/Sao_Paulo',
    openingHours: DAYS.filter((day) => !options.closedOn?.includes(day)).map((dayOfWeek) => ({
      dayOfWeek,
      openTime: open,
      closeTime: close,
    })),
    scheduleExceptions: options.exceptions ?? [],
  };
}
const at = (value: string) => new Date(`${value}:00-03:00`);
const back = (input: Parameters<typeof nextBusinessDayOpening>[0], now: string) =>
  nextBusinessDayOpening(input, at(now)).toISOString();

// 04/01/2027 é uma segunda-feira.
describe('volta do adicional', () => {
  it('volta na abertura do dia seguinte', () => {
    expect(back(schedule('18:00', '23:00'), '2027-01-04T20:00')).toBe(
      at('2027-01-05T18:00').toISOString(),
    );
  });

  it('pausado antes de abrir, não volta na abertura do mesmo dia', () => {
    expect(back(schedule('18:00', '23:00'), '2027-01-04T10:00')).toBe(
      at('2027-01-05T18:00').toISOString(),
    );
  });

  it.each(['2027-01-04T23:30', '2027-01-05T00:30', '2027-01-05T01:59', '2027-01-05T03:00'])(
    'loja que fecha às 2h: pausado em %s, volta na terça às 18h',
    (now) => {
      expect(back(schedule('18:00', '02:00'), now)).toBe(at('2027-01-05T18:00').toISOString());
    },
  );

  it('não volta no meio de um expediente que passa das 5h', () => {
    expect(back(schedule('22:00', '06:00'), '2027-01-05T05:30')).toBe(
      at('2027-01-05T22:00').toISOString(),
    );
  });

  it('fechar e reabrir no mesmo dia não faz voltar', () => {
    const store = schedule('11:00', '23:00');
    const until = nextBusinessDayOpening(store, at('2027-01-04T13:00'));
    expect(isOptionOnSale({ unavailableUntil: until }, at('2027-01-04T18:00'))).toBe(false);
  });

  it('pula os dias em que a loja não abre', () => {
    expect(back(schedule('18:00', '23:00', { closedOn: ['TUESDAY'] }), '2027-01-04T20:00')).toBe(
      at('2027-01-06T18:00').toISOString(),
    );
  });

  it('respeita dia fechado e horário especial do calendário', () => {
    const exceptions = [
      { date: '2027-01-05', type: 'CLOSED' as const, openTime: null, closeTime: null },
      {
        date: '2027-01-06',
        type: 'CUSTOM_HOURS' as const,
        openTime: '12:00',
        closeTime: '15:00',
      },
    ];
    expect(back(schedule('18:00', '23:00', { exceptions }), '2027-01-04T20:00')).toBe(
      at('2027-01-06T12:00').toISOString(),
    );
  });

  it('sem horário cadastrado, volta às 5h do dia seguinte', () => {
    const none = { timeZone: 'America/Sao_Paulo', openingHours: [], scheduleExceptions: [] };
    expect(back(none, '2027-01-04T20:00')).toBe(at('2027-01-05T05:00').toISOString());
    expect(back(none, '2027-01-04T05:00')).toBe(at('2027-01-05T05:00').toISOString());
  });

  it('usa o fuso da loja', () => {
    const manaus = schedule('18:00', '23:00', { timeZone: 'America/Manaus' });
    expect(back(manaus, '2027-01-04T20:00')).toBe('2027-01-05T22:00:00.000Z');
  });
});

describe('adicional em falta', () => {
  const now = at('2027-01-04T20:00');
  const until = at('2027-01-05T18:00');
  const out = { id: 'out', unavailableUntil: until };
  const ok = { id: 'ok', unavailableUntil: null };
  const group = (
    isRequired: boolean,
    minSelections: number,
    options: (typeof out | typeof ok)[],
  ) => ({
    isRequired,
    minSelections,
    options,
  });

  it('volta sozinho no instante marcado, inclusive com data vinda do cache', () => {
    expect(isOptionOnSale(out, now)).toBe(false);
    expect(isOptionOnSale(out, until)).toBe(true);
    expect(isOptionOnSale({ unavailableUntil: until.toISOString() }, now)).toBe(false);
  });

  it('não religa o que está desligado no cadastro', () => {
    expect(isOptionOnSale({ isAvailable: false, unavailableUntil: null }, now)).toBe(false);
  });

  it('só bloqueia o produto quando falta opção em grupo obrigatório', () => {
    expect(isBlockedByStock([group(true, 1, [out])], now)).toBe(true);
    expect(isBlockedByStock([group(true, 0, [out])], now)).toBe(true);
    expect(isBlockedByStock([group(true, 2, [out, ok])], now)).toBe(true);
    expect(isBlockedByStock([group(true, 1, [out, ok])], now)).toBe(false);
    expect(isBlockedByStock([group(false, 0, [out])], now)).toBe(false);
    expect(isBlockedByStock([group(true, 1, [out])], until)).toBe(false);
  });

  it('some da lista, e o grupo opcional que ficou vazio some junto', () => {
    expect(withoutOutOfStock([group(false, 0, [out, ok])], now)).toMatchObject([{ options: [ok] }]);
    expect(withoutOutOfStock([group(false, 0, [out])], now)).toEqual([]);
    expect(withoutOutOfStock([group(true, 1, [out])], now)).toMatchObject([{ options: [] }]);
  });

  it('junta nomes iguais, nunca nomes parecidos', () => {
    expect(optionNameKey('  BACON ')).toBe(optionNameKey('bacon'));
    expect(optionNameKey('Bacon extra')).not.toBe(optionNameKey('Bacon'));
  });
});
