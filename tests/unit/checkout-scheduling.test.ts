import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EffectiveStoreAvailability } from '@/features/stores/availability';
import { canonicalizeCheckoutForIdempotency } from '@/lib/orders/order-idempotency';
import {
  checkoutQuoteSchema,
  dineInCheckoutQuoteSchema,
  type CheckoutQuoteInput,
} from '@/schemas/checkout';
import { calculateCheckoutQuote } from '@/server/services/checkout-quote.service';

const mocks = vi.hoisted(() => ({
  getEffectiveStoreAvailabilityForTenant: vi.fn(),
  getStoreAvailabilityStateForTenant: vi.fn(),
}));

vi.mock('@/server/services/store-availability.service', () => ({
  getEffectiveStoreAvailabilityForTenant: mocks.getEffectiveStoreAvailabilityForTenant,
  getStoreAvailabilityStateForTenant: mocks.getStoreAvailabilityStateForTenant,
}));

// 2026-07-27 é segunda-feira; 12:00Z = 09:00 em Fortaleza, antes da abertura (18:00).
const now = new Date('2026-07-27T12:00:00.000Z');
const productId = '10000000-0000-4000-8000-000000000001';
const FIRST_SLOT = '2026-07-27T21:00:00.000Z'; // 18:00 local
const LATER_SLOT = '2026-07-27T22:30:00.000Z'; // 19:30 local

const closedBySchedule: EffectiveStoreAvailability = {
  acceptingOrders: false,
  state: 'CLOSED_BY_SCHEDULE',
  reason: 'Fechada agora pelo horário. Abre segunda-feira, 18:00.',
  nextTransitionAt: new Date(FIRST_SLOT),
};

function schedulingSettings(overrides: Record<string, unknown> = {}) {
  return {
    schedulingEnabled: true,
    schedulingAllowWhileOpen: false,
    schedulingLeadMinutes: 60,
    schedulingMaxDaysAhead: 2,
    schedulingSlotMinutes: 30,
    ...overrides,
  };
}

function mockStoreState(
  availability: EffectiveStoreAvailability,
  settings: Record<string, unknown> = schedulingSettings(),
) {
  mocks.getEffectiveStoreAvailabilityForTenant.mockResolvedValue(availability);
  mocks.getStoreAvailabilityStateForTenant.mockResolvedValue({
    availability,
    snapshot: {
      timeZone: 'America/Fortaleza',
      openingHours: [{ dayOfWeek: 'MONDAY', openTime: '18:00', closeTime: '23:00' }],
      scheduleExceptions: [],
      settings,
    },
  });
}

function input(overrides: Partial<CheckoutQuoteInput> = {}): CheckoutQuoteInput {
  return {
    modality: 'PICKUP',
    items: [
      {
        lineId: '20000000-0000-4000-8000-000000000001',
        productId,
        quantity: 2,
        notes: '',
        optionIds: [],
      },
    ],
    ...overrides,
  };
}

function createClient() {
  return {
    store: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'store-a',
        tenantId: 'tenant-a',
        slug: 'loja-a',
        timeZone: 'America/Fortaleza',
        entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: false },
        address: { city: 'Fortaleza', state: 'CE' },
        settings: {
          minOrderValue: 0,
          estimatedTimeMinMinutes: 30,
          estimatedTimeMaxMinutes: 50,
          deliveryEnabled: true,
          pickupEnabled: true,
        },
      }),
    },
    product: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: productId,
          name: 'X-Salada',
          basePrice: 2000,
          imageUrl: null,
          imageAssetId: null,
          allowNotes: true,
          isAvailable: true,
          isSoldOut: false,
          archivedAt: null,
          category: { isActive: true, archivedAt: null },
          optionGroups: [],
        },
      ]),
    },
    storeCombo: { findMany: vi.fn().mockResolvedValue([]) },
    storeProductPromotion: { findMany: vi.fn().mockResolvedValue([]) },
    storeOffer: { findMany: vi.fn().mockResolvedValue([]) },
    storeOfferUsage: { groupBy: vi.fn().mockResolvedValue([]) },
    deliveryZone: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    deliveryZonePostalRange: { count: vi.fn().mockResolvedValue(0) },
    coupon: { findFirst: vi.fn().mockResolvedValue(null) },
  };
}

async function quote(value: CheckoutQuoteInput, at = now) {
  return calculateCheckoutQuote('loja-a', value, { client: createClient() as never, now: at });
}

describe('checkout com pedido agendado', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStoreState(closedBySchedule);
  });

  it('aceita um horário futuro válido com a loja fechada pelo horário', async () => {
    const result = await quote(input({ scheduledFor: FIRST_SLOT }));

    expect(result).toMatchObject({
      canCheckout: true,
      issues: [],
      scheduledFor: FIRST_SLOT,
      scheduledUntil: '2026-07-27T21:30:00.000Z',
      promisedFulfillmentMinAt: FIRST_SLOT,
      promisedFulfillmentMaxAt: '2026-07-27T21:30:00.000Z',
    });
  });

  it('aceita o horário enviado com outro fuso, desde que seja o mesmo instante', async () => {
    const result = await quote(input({ scheduledFor: '2026-07-27T18:00:00-03:00' }));

    expect(result).toMatchObject({ canCheckout: true, scheduledFor: FIRST_SLOT });
  });

  it('muda a impressão digital da cotação quando o horário muda', async () => {
    const first = await quote(input({ scheduledFor: FIRST_SLOT }));
    const later = await quote(input({ scheduledFor: LATER_SLOT }));

    expect(later?.canCheckout).toBe(true);
    expect(first?.quoteFingerprint).not.toBe(later?.quoteFingerprint);
  });

  it('rejeita horário que já passou ou está dentro da antecedência mínima', async () => {
    const result = await quote(
      input({ scheduledFor: FIRST_SLOT }),
      new Date('2026-07-27T20:30:00.000Z'), // 17:30 local, slot das 18:00 a 30 min
    );

    expect(result?.canCheckout).toBe(false);
    expect(result?.issues).toEqual([
      {
        code: 'SCHEDULE_UNAVAILABLE',
        message: 'Este horário não está mais disponível. Escolha outro horário.',
      },
    ]);
    expect(result?.scheduledFor).toBeUndefined();
  });

  it.each([
    ['desalinhado com a grade', '2026-07-27T21:10:00.000Z'],
    ['fora do expediente', '2026-07-27T15:00:00.000Z'],
    ['além do limite de dias', '2026-08-03T21:00:00.000Z'],
  ])('rejeita horário %s', async (_label, scheduledFor) => {
    const result = await quote(input({ scheduledFor }));

    expect(result?.canCheckout).toBe(false);
    expect(result?.issues).toEqual([
      {
        code: 'SCHEDULE_UNAVAILABLE',
        message: 'Escolha um dos horários disponíveis para agendar.',
      },
    ]);
  });

  it.each([
    ['MANUALLY_CLOSED', 'A loja está fechada manualmente.'],
    ['PAUSED', 'Os pedidos estão pausados temporariamente.'],
    ['TENANT_SUSPENDED', 'Este estabelecimento está temporariamente indisponível.'],
    ['STORE_INACTIVE', 'Este estabelecimento está temporariamente indisponível.'],
  ] as const)('bloqueia agendamento quando a loja está %s', async (state, reason) => {
    mockStoreState({ acceptingOrders: false, state, reason, nextTransitionAt: null });

    const result = await quote(input({ scheduledFor: FIRST_SLOT }));

    expect(result?.canCheckout).toBe(false);
    expect(result?.issues).toEqual([{ code: 'STORE_UNAVAILABLE', message: reason }]);
  });

  it('bloqueia quando a loja não habilitou pedidos agendados', async () => {
    mockStoreState(closedBySchedule, schedulingSettings({ schedulingEnabled: false }));

    const result = await quote(input({ scheduledFor: FIRST_SLOT }));

    expect(result?.issues).toEqual([
      { code: 'STORE_UNAVAILABLE', message: closedBySchedule.reason },
    ]);
  });

  it('recusa agendamento com a loja aberta quando a loja não permite', async () => {
    mockStoreState({
      acceptingOrders: true,
      state: 'OPEN',
      reason: 'Aberta agora.',
      nextTransitionAt: null,
    });

    const result = await quote(input({ scheduledFor: FIRST_SLOT }));

    expect(result?.issues).toEqual([
      {
        code: 'SCHEDULE_UNAVAILABLE',
        message: 'Esta loja não está aceitando pedidos agendados agora.',
      },
    ]);
  });

  it('mantém o bloqueio de loja fechada para pedido imediato, sem consultar horários', async () => {
    const result = await quote(input());

    expect(result?.issues).toEqual([
      { code: 'STORE_UNAVAILABLE', message: closedBySchedule.reason },
    ]);
    expect(result?.scheduledFor).toBeUndefined();
    expect(mocks.getStoreAvailabilityStateForTenant).not.toHaveBeenCalled();
  });

  it('ignora horário agendado no PDV', async () => {
    const result = await calculateCheckoutQuote('loja-a', input({ scheduledFor: FIRST_SLOT }), {
      client: createClient() as never,
      now,
      channel: 'POS',
    });

    expect(result?.scheduledFor).toBeUndefined();
    expect(mocks.getStoreAvailabilityStateForTenant).not.toHaveBeenCalled();
  });
});

describe('contrato do horário agendado', () => {
  it('exige data ISO com fuso', () => {
    expect(checkoutQuoteSchema.safeParse(input({ scheduledFor: FIRST_SLOT })).success).toBe(true);
    expect(checkoutQuoteSchema.safeParse(input({ scheduledFor: '2026-07-27 18:00' })).success).toBe(
      false,
    );
  });

  it('não aceita agendamento em pedido de mesa', () => {
    const { modality: _modality, ...dineIn } = input({ scheduledFor: FIRST_SLOT });
    void _modality;
    expect(dineInCheckoutQuoteSchema.safeParse(dineIn).success).toBe(false);
  });

  it('inclui o horário na idempotência só quando há agendamento', () => {
    const base = {
      ...input(),
      identityMode: 'VISITOR' as const,
      customerName: 'Cliente',
      customerPhone: '(85) 99999-9999',
      paymentMethod: 'PIX' as const,
      notes: '',
      expectedQuoteFingerprint: 'a'.repeat(64),
      idempotencyKey: '4da03571-bffd-45ef-8c44-20686c487838',
      saveCustomerData: false,
      addressLabel: 'HOME' as const,
      setAddressAsDefault: false,
    };
    const immediate = canonicalizeCheckoutForIdempotency(base as never);
    const scheduled = canonicalizeCheckoutForIdempotency({
      ...base,
      scheduledFor: '2026-07-27T18:00:00-03:00',
    } as never);

    expect(immediate).not.toContain('scheduledFor');
    expect(JSON.parse(scheduled)).toMatchObject({ scheduledFor: FIRST_SLOT });
  });
});
