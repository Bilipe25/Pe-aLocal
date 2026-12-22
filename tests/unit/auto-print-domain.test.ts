import { describe, expect, it } from 'vitest';

import { autoPrintDueAt, autoPrintTiming, missingPrintCopies } from '@/domain/printing/auto-print';

const now = new Date('2026-12-22T20:00:00Z');
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const order = (values: Partial<Parameters<typeof autoPrintDueAt>[0]> = {}) => ({
  status: 'CONFIRMED' as const,
  acceptedAt: at(-1),
  preparingAt: null,
  scheduledFor: null,
  ...values,
});

describe('impressão automática', () => {
  it('imprime no aceite e nunca antes dele', () => {
    expect(autoPrintTiming(order(), at(-600), now)).toBe('NOW');
    expect(autoPrintTiming(order({ acceptedAt: null }), at(-600), now)).toBeNull();
  });

  it('ignora o que foi aceito antes de ligar e só avisa o que passou de 30 minutos', () => {
    expect(autoPrintTiming(order({ acceptedAt: at(-10) }), at(-5), now)).toBeNull();
    expect(autoPrintTiming(order({ acceptedAt: at(-30) }), at(-600), now)).toBe('NOW');
    expect(autoPrintTiming(order({ acceptedAt: at(-31) }), at(-600), now)).toBe('LATE');
  });

  it('segura o agendado até 1 hora antes, a não ser que o preparo comece', () => {
    const scheduled = order({ acceptedAt: at(-300), scheduledFor: at(90) });
    expect(autoPrintTiming(scheduled, at(-600), now)).toBeNull();
    expect(autoPrintTiming({ ...scheduled, scheduledFor: at(55) }, at(-600), now)).toBe('NOW');
    expect(autoPrintTiming({ ...scheduled, preparingAt: at(-2) }, at(-600), now)).toBe('NOW');
  });

  it('pede só as vias configuradas que faltam; entregador apenas em entrega', () => {
    const both = { kitchenCopy: true, courierCopy: true };
    expect(missingPrintCopies(both, 'DELIVERY', [])).toEqual(['KITCHEN', 'COURIER']);
    expect(missingPrintCopies(both, 'DELIVERY', ['KITCHEN'])).toEqual(['COURIER']);
    expect(missingPrintCopies(both, 'DINE_IN', [])).toEqual(['KITCHEN']);
    expect(missingPrintCopies({ ...both, kitchenCopy: false }, 'PICKUP', [])).toEqual([]);
  });
});
