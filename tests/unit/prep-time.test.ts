import { describe, expect, it } from 'vitest';

import {
  activeExtraPrep,
  currentPrepRange,
  extraPrepUntil,
  formatPrepRange,
  prepTimeStamp,
  promisedPrepMinutes,
  toPrepTime,
} from '@/domain/orders/prep-time';
import { withCurrentPrepTime } from '@/features/storefront/cart-fulfillment';
import { extraPrepLimits } from '@/features/stores/next-business-day';

// Sábado, 19h40 em Aracaju.
const now = new Date('2026-12-26T22:40:00.000Z');
const settings = {
  estimatedTimeMinMinutes: 30,
  estimatedTimeMaxMinutes: 40,
  extraPrepMinutes: 20,
  extraPrepUntil: new Date('2026-12-26T23:40:00.000Z'),
};
const prep = toPrepTime(settings);

describe('prazo com "Mais tempo"', () => {
  it('soma ao prazo normal e volta sozinho na hora marcada', () => {
    expect(formatPrepRange(currentPrepRange(prep, now))).toBe('50–60 min');
    expect(currentPrepRange(prep, new Date('2026-12-26T23:39:59.000Z'))).toEqual({
      min: 50,
      max: 60,
    });
    expect(currentPrepRange(prep, settings.extraPrepUntil)).toEqual({ min: 30, max: 40 });
    expect(activeExtraPrep(prep, settings.extraPrepUntil)).toBeNull();
  });

  it('soma também no prazo próprio da região, e ignora texto que não é prazo', () => {
    expect(currentPrepRange(prep, now, '15-25 min')).toEqual({ min: 35, max: 45 });
    expect(currentPrepRange(prep, now, 'a combinar')).toEqual({ min: 50, max: 60 });
  });

  it('o carimbo muda ao ligar, ao trocar e ao terminar', () => {
    const changed = toPrepTime({ ...settings, extraPrepMinutes: 30 });
    const stamps = [
      prepTimeStamp(prep, now),
      prepTimeStamp(changed, now),
      prepTimeStamp(prep, settings.extraPrepUntil),
    ];
    expect(new Set(stamps).size).toBe(3);
    expect(stamps[2]).toBe('');
  });

  it('a sacola recebe o prazo já somado na loja e nas regiões', () => {
    const options = {
      estimatedTime: '30–40 min',
      prepTime: prep,
      deliveryZones: [{ estimatedTime: '15-25 min' }, { estimatedTime: null }],
    } as unknown as Parameters<typeof withCurrentPrepTime>[0];
    const current = withCurrentPrepTime(options, now);
    expect(current.estimatedTime).toBe('50–60 min');
    expect(current.deliveryZones.map((zone) => zone.estimatedTime)).toEqual(['35–45 min', null]);
    const later = withCurrentPrepTime(options, settings.extraPrepUntil);
    expect(later.estimatedTime).toBe('30–40 min');
    expect(later.deliveryZones[0]!.estimatedTime).toBe('15-25 min');
  });

  it('o prometido no pedido vale mais que a configuração de agora', () => {
    const store = { settings };
    expect(promisedPrepMinutes({ promisedMinMinutes: 50, promisedMaxMinutes: 60, store })).toEqual({
      estimatedTimeMinMinutes: 50,
      estimatedTimeMaxMinutes: 60,
    });
    expect(promisedPrepMinutes({ store }).estimatedTimeMaxMinutes).toBe(40);
  });
});

describe('até quando o "Mais tempo" pode ir', () => {
  const schedule = (openTime: string, closeTime: string) => ({
    timeZone: 'America/Maceio',
    openingHours: (
      ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const
    ).map((dayOfWeek) => ({ dayOfWeek, openTime, closeTime })),
    scheduleExceptions: [],
  });
  const until = (openTime: string, closeTime: string, duration: 'HOUR_1' | 'HOUR_2' | 'CLOSE') =>
    extraPrepUntil(
      extraPrepLimits(schedule(openTime, closeTime), now)!,
      duration,
      now,
    ).toISOString();

  it('1 hora, 2 horas ou até fechar, nunca depois do fechamento', () => {
    expect(until('18:00', '23:00', 'HOUR_1')).toBe('2026-12-26T23:40:00.000Z');
    expect(until('18:00', '23:00', 'HOUR_2')).toBe('2026-12-27T00:40:00.000Z');
    expect(until('18:00', '23:00', 'CLOSE')).toBe('2026-12-27T02:00:00.000Z');
    expect(until('18:00', '20:10', 'HOUR_2')).toBe('2026-12-26T23:10:00.000Z');
  });

  it('loja que fecha às 2h segue o fechamento da madrugada', () => {
    expect(until('18:00', '02:00', 'CLOSE')).toBe('2026-12-27T05:00:00.000Z');
  });

  it('fora do horário não há o que estender', () => {
    expect(extraPrepLimits(schedule('08:00', '14:00'), now)).toBeNull();
  });

  it('loja 24 horas não corta 1 hora na virada do dia', () => {
    const late = new Date('2026-12-27T02:30:00.000Z');
    const limits = extraPrepLimits(schedule('00:00', '23:59'), late)!;
    expect(extraPrepUntil(limits, 'HOUR_1', late).toISOString()).toBe('2026-12-27T03:30:00.000Z');
  });
});
