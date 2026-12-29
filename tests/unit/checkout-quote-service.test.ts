import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CheckoutQuoteInput } from '@/schemas/checkout';
import { calculateCheckoutQuote } from '@/server/services/checkout-quote.service';

const mocks = vi.hoisted(() => ({
  getEffectiveStoreAvailabilityForTenant: vi.fn(),
}));

vi.mock('@/server/services/store-availability.service', () => ({
  getEffectiveStoreAvailabilityForTenant: mocks.getEffectiveStoreAvailabilityForTenant,
}));

const now = new Date('2026-07-27T12:00:00.000Z');
const productId = '10000000-0000-4000-8000-000000000001';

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

function firstProductItem(value = input()) {
  const item = value.items[0];
  if (!item || item.kind === 'COMBO') throw new Error('Produto de teste ausente.');
  return item;
}

function createClient() {
  const store = {
    findUnique: vi.fn().mockResolvedValue({
      id: 'store-a',
      tenantId: 'tenant-a',
      slug: 'loja-a',
      timeZone: 'America/Fortaleza',
      entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: false },
      address: { city: 'São Paulo', state: 'SP' },
      settings: {
        minOrderValue: 0,
        estimatedTimeMinMinutes: 30,
        estimatedTimeMaxMinutes: 50,
        deliveryEnabled: true,
        pickupEnabled: true,
      },
    }),
  };
  const product = {
    findMany: vi.fn().mockResolvedValue([
      {
        id: productId,
        name: 'X-Salada',
        basePrice: 2000,
        imageUrl: 'https://example.test/produto.jpg',
        imageAssetId: null,
        allowNotes: true,
        isAvailable: true,
        isSoldOut: false,
        archivedAt: null,
        category: { isActive: true, archivedAt: null },
        optionGroups: [],
      },
    ]),
  };
  const deliveryZone = {
    findMany: vi.fn().mockResolvedValue([]),
    findFirst: vi.fn().mockResolvedValue(null),
  };
  const deliveryZonePostalRange = { count: vi.fn().mockResolvedValue(0) };
  const coupon = { findFirst: vi.fn().mockResolvedValue(null) };
  const storeCombo = { findMany: vi.fn().mockResolvedValue([]) };
  const storeProductPromotion = { findMany: vi.fn().mockResolvedValue([]) };
  const storeOffer = { findMany: vi.fn().mockResolvedValue([]) };
  const storeOfferUsage = { groupBy: vi.fn().mockResolvedValue([]) };
  return {
    store,
    product,
    storeCombo,
    storeProductPromotion,
    storeOffer,
    storeOfferUsage,
    deliveryZone,
    deliveryZonePostalRange,
    coupon,
  };
}

describe('cotação autoritativa do checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getEffectiveStoreAvailabilityForTenant.mockResolvedValue({
      acceptingOrders: true,
      state: 'OPEN',
      reason: 'Aberta agora.',
      nextTransitionAt: null,
    });
  });

  it('retira a oferta pessoal sem bloquear o produto avulso e recalcula quando a identidade é verificada', async () => {
    const client = createClient();
    client.store.findUnique.mockResolvedValue({
      ...(await client.store.findUnique()),
      entitlement: {
        dineInQrEnabled: false,
        combosPromotionsEnabled: true,
        consumerIdentityEnabled: true,
      },
    } as never);
    const offer = {
      id: 'personal',
      name: 'Só uma vez',
      kind: 'PRODUCT_FIXED_PRICE',
      version: 1,
      isActive: true,
      archivedAt: null,
      modalities: [],
      maxApplicationsPerOrder: 1,
      maxUsesPerCustomer: 1,
      productPrice: { productId, fixedPrice: 1000 },
      quantityPrice: null,
      bogo: null,
      cartDiscount: null,
      freeDelivery: null,
      startsOn: null,
      endsOnExclusive: null,
      weekdays: [],
      startMinute: null,
      endMinuteExclusive: null,
    };
    client.storeOffer.findMany.mockResolvedValue([offer]);
    const guest = await calculateCheckoutQuote('loja-a', input(), { client: client as never, now });
    expect(guest).toMatchObject({
      canCheckout: true,
      total: 4000,
      automaticDiscount: 0,
      offerNotices: [{ code: 'IDENTITY_REQUIRED', offerId: 'personal' }],
    });
    const verified = await calculateCheckoutQuote('loja-a', input(), {
      client: client as never,
      now,
      verifiedOfferIdentityId: 'verified-a',
    });
    expect(verified).toMatchObject({
      canCheckout: true,
      total: 3000,
      automaticDiscount: 1000,
      offerNotices: [],
    });
    expect(guest?.quoteFingerprint).not.toBe(verified?.quoteFingerprint);
    expect(JSON.stringify(verified)).not.toContain('verified-a');
    client.storeOfferUsage.groupBy.mockResolvedValue([
      { offerId: 'personal', consumerIdentityId: 'verified-a', _count: { _all: 1 } },
    ]);
    const used = await calculateCheckoutQuote('loja-a', input(), {
      client: client as never,
      now,
      verifiedOfferIdentityId: 'verified-a',
    });
    expect(used).toMatchObject({
      canCheckout: true,
      total: 4000,
      offerNotices: [{ code: 'LIMIT_REACHED' }],
    });
  });

  it('cobra a pizza meio a meio pela média e reparte o valor entre os sabores', async () => {
    const client = createClient();
    const [product] = await client.product.findMany();
    client.product.findMany.mockResolvedValue([
      {
        ...product,
        basePrice: 0,
        optionGroups: [
          {
            id: 'sabores',
            title: 'Sabores',
            sortOrder: 1,
            isRequired: true,
            isMultiple: true,
            minSelections: 2,
            maxSelections: 2,
            pricingMode: 'AVERAGE',
            isActive: true,
            archivedAt: null,
            options: [
              {
                id: '30000000-0000-4000-8000-000000000001',
                name: 'Margherita',
                price: 4290,
                sortOrder: 1,
                isAvailable: true,
                archivedAt: null,
              },
              {
                id: '30000000-0000-4000-8000-000000000002',
                name: 'Calabresa',
                price: 4890,
                sortOrder: 2,
                isAvailable: true,
                archivedAt: null,
              },
            ],
          },
        ],
      },
    ]);
    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({
        items: [
          {
            ...firstProductItem(),
            quantity: 1,
            optionIds: [
              '30000000-0000-4000-8000-000000000001',
              '30000000-0000-4000-8000-000000000002',
            ],
          },
        ],
      }),
      { client: client as never, now },
    );
    expect(quote?.lines[0]?.unitPrice).toBe(4590);
    expect(quote?.lines[0]?.options.map((option) => option.price)).toEqual([2295, 2295]);
    expect(quote?.subtotal).toBe(4590);
  });

  it('bloqueia o fechamento sem região na loja que cobra por região', async () => {
    const client = createClient();
    const quote = await calculateCheckoutQuote('loja-a', input({ modality: 'DELIVERY' }), {
      client: client as never,
      now,
    });
    expect(quote?.issues.map((issue) => issue.code)).toContain('DELIVERY_ZONE_REQUIRED');
    expect(quote?.canCheckout).toBe(false);
  });

  it('cobra a taxa fixa da loja sem exigir região', async () => {
    const client = createClient();
    const store = await client.store.findUnique();
    client.store.findUnique.mockResolvedValue({
      ...store,
      settings: { ...store.settings, deliveryFeeMode: 'FIXED', deliveryFixedFee: 800 },
    } as never);
    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({ modality: 'DELIVERY', deliveryPostalCode: '01310100' }),
      { client: client as never, now },
    );
    expect(quote?.deliveryFee).toBe(800);
    expect(quote?.deliveryFeeMode).toBe('FIXED');
    expect(quote?.deliveryZoneId).toBeNull();
    expect(quote?.issues).toEqual([]);
    expect(client.deliveryZone.findMany).not.toHaveBeenCalled();
  });

  it('cobra por km a partir do ponto da loja e recusa CEP fora do raio', async () => {
    const client = createClient();
    const store = await client.store.findUnique();
    client.store.findUnique.mockResolvedValue({
      ...store,
      address: {
        ...store.address,
        zipCode: '01001000',
        latitude: -23.55052,
        longitude: -46.633308,
      },
      settings: {
        ...store.settings,
        deliveryFeeMode: 'DISTANCE',
        deliveryBaseFee: 300,
        deliveryFeePerKm: 150,
        deliveryMaxDistanceMeters: 5_000,
      },
    } as never);
    const geocodePostalCode = vi.fn(async (postalCode: string) =>
      postalCode === '01310100'
        ? { latitude: -23.561414, longitude: -46.655881 }
        : { latitude: -23.65, longitude: -46.7 },
    );
    const near = await calculateCheckoutQuote(
      'loja-a',
      input({ modality: 'DELIVERY', deliveryPostalCode: '01310100' }),
      { client: client as never, now, geocodePostalCode },
    );
    expect(near?.issues).toEqual([]);
    expect(near?.deliveryDistanceMeters).toBeGreaterThan(2_500);
    expect(near?.deliveryZoneName).toMatch(/km$/);
    // 2,6–2,9 km cobrados: 3,00 de saída + 1,50/km.
    expect(near?.deliveryFee).toBeGreaterThanOrEqual(300 + 390);
    expect(near?.deliveryFee).toBeLessThanOrEqual(300 + 435);
    // A loja tem coordenadas: só o CEP do cliente é consultado.
    expect(geocodePostalCode).toHaveBeenCalledTimes(1);

    const far = await calculateCheckoutQuote(
      'loja-a',
      input({ modality: 'DELIVERY', deliveryPostalCode: '04800000' }),
      { client: client as never, now, geocodePostalCode },
    );
    expect(far?.issues.map((issue) => issue.code)).toContain('OUTSIDE_DELIVERY_AREA');
  });

  it('é determinística para o mesmo estado e muda quando o preço muda', async () => {
    const client = createClient();

    const first = await calculateCheckoutQuote('loja-a', input(), {
      client: client as never,
      now,
    });
    const retry = await calculateCheckoutQuote('loja-a', input(), {
      client: client as never,
      now,
    });
    expect(retry?.quoteFingerprint).toBe(first?.quoteFingerprint);
    expect(first).toMatchObject({
      subtotal: 4000,
      discount: 0,
      deliveryFee: 0,
      total: 4000,
      canCheckout: true,
      promisedFulfillmentMinAt: '2026-07-27T12:30:00.000Z',
      promisedFulfillmentMaxAt: '2026-07-27T12:50:00.000Z',
    });

    client.product.findMany.mockResolvedValueOnce([
      {
        ...(await client.product.findMany.mock.results[0].value)[0],
        basePrice: 2500,
      },
    ]);
    const changed = await calculateCheckoutQuote('loja-a', input(), {
      client: client as never,
      now,
    });

    expect(changed?.total).toBe(5000);
    expect(changed?.quoteFingerprint).not.toBe(first?.quoteFingerprint);
  });

  it('mantém pricing idêntico no PDV e só flexibiliza o fechamento público', async () => {
    const client = createClient();
    mocks.getEffectiveStoreAvailabilityForTenant.mockResolvedValue({
      acceptingOrders: false,
      state: 'CLOSED_BY_SCHEDULE',
      reason: 'Fechada agora pelo horário.',
      nextTransitionAt: null,
    });

    const storefront = await calculateCheckoutQuote('loja-a', input(), {
      client: client as never,
      now,
    });
    const pos = await calculateCheckoutQuote('loja-a', input(), {
      client: client as never,
      now,
      channel: 'POS',
    });

    expect(storefront?.canCheckout).toBe(false);
    expect(pos).toMatchObject({
      canCheckout: true,
      subtotal: 4000,
      discount: 0,
      deliveryFee: 0,
      total: 4000,
    });
  });

  it.each([3000, 4010])('aplica promoção antes do mínimo de cupom %i', async (minimum) => {
    const client = createClient();
    client.store.findUnique.mockResolvedValueOnce({
      ...(await client.store.findUnique()),
      entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: true },
    });
    client.storeProductPromotion.findMany.mockResolvedValueOnce([
      {
        id: '50000000-0000-4000-8000-000000000001',
        productId,
        promotionalPrice: 1500,
        version: 4,
        startsOn: null,
        endsOnExclusive: null,
        weekdays: [],
        startMinute: null,
        endMinuteExclusive: null,
      },
    ]);
    client.coupon.findFirst.mockResolvedValueOnce({
      id: '60000000-0000-4000-8000-000000000001',
      code: 'MENOS10',
      type: 'PERCENTAGE',
      value: 10,
      minOrderValue: minimum,
      maxDiscount: null,
      maxUsages: null,
      usageCount: 0,
      isActive: true,
      startsAt: null,
      expiresAt: null,
      _count: { reservations: 0 },
    });

    const quote = await calculateCheckoutQuote('loja-a', input({ couponCode: 'MENOS10' }), {
      client: client as never,
      now,
    });

    if (minimum === 4010) {
      expect(quote?.issues).toContainEqual(
        expect.objectContaining({ code: 'COUPON_INVALID', couponMissing: 1010 }),
      );
      expect(quote?.couponDiscount).toBe(0);
      return;
    }
    expect(quote).toMatchObject({
      subtotal: 4000,
      automaticDiscount: 1000,
      couponDiscount: 300,
      discount: 1300,
      total: 2700,
      coupon: { code: 'MENOS10', discount: 300 },
    });
    expect((quote?.adjustments ?? []).map((adjustment) => adjustment.type)).toEqual([
      'PRODUCT_PROMOTION',
      'COUPON',
    ]);
  });

  it('ignora promoções duplicadas do mesmo produto sem travar a venda', async () => {
    const client = createClient();
    client.store.findUnique.mockResolvedValueOnce({
      ...(await client.store.findUnique()),
      entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: true },
    });
    const promotion = {
      productId,
      promotionalPrice: 1500,
      version: 1,
      startsOn: null,
      endsOnExclusive: null,
      weekdays: [],
      startMinute: null,
      endMinuteExclusive: null,
    };
    client.storeProductPromotion.findMany.mockResolvedValueOnce([
      { ...promotion, id: '50000000-0000-4000-8000-000000000001' },
      { ...promotion, id: '50000000-0000-4000-8000-000000000002' },
    ]);

    const quote = await calculateCheckoutQuote('loja-a', input(), {
      client: client as never,
      now,
    });

    // Conflito não trava a venda: nenhuma das promoções duplicadas é aplicada.
    expect(quote?.canCheckout).toBe(true);
    expect(quote?.automaticDiscount).toBe(0);
    expect(quote?.issues).toEqual([]);
  });

  it('aplica promoção por quantidade e desconto de carrinho na ordem canônica V2', async () => {
    const client = createClient();
    client.store.findUnique.mockResolvedValueOnce({
      ...(await client.store.findUnique()),
      entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: true },
    });
    const schedule = {
      startsOn: null,
      endsOnExclusive: null,
      weekdays: [],
      startMinute: null,
      endMinuteExclusive: null,
    };
    client.storeOffer.findMany.mockResolvedValueOnce([
      {
        id: '81000000-0000-4000-8000-000000000001',
        kind: 'QUANTITY_FIXED_PRICE',
        name: 'Leve 3 por R$ 45',
        version: 1,
        maxApplicationsPerOrder: 5,
        productPrice: null,
        quantityPrice: { productId, requiredQuantity: 3, groupFixedPrice: 4500 },
        bogo: null,
        cartDiscount: null,
        freeDelivery: null,
        ...schedule,
      },
      {
        id: '81000000-0000-4000-8000-000000000002',
        kind: 'CART_FIXED_DISCOUNT',
        name: 'R$ 5 no carrinho',
        version: 1,
        maxApplicationsPerOrder: 1,
        productPrice: null,
        quantityPrice: null,
        bogo: null,
        cartDiscount: { discountType: 'FIXED', value: 500, minSubtotal: 8000, maxDiscount: null },
        freeDelivery: null,
        ...schedule,
      },
    ]);

    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({ items: [{ ...firstProductItem(), quantity: 5 }] }),
      { client: client as never, now },
    );

    expect(quote).toMatchObject({
      subtotal: 10_000,
      automaticDiscount: 2_000,
      discount: 2_000,
      total: 8_000,
      canCheckout: true,
    });
    expect(quote?.adjustments.map((adjustment) => adjustment.type)).toEqual([
      'QUANTITY_PROMOTION',
      'CART_DISCOUNT',
    ]);
  });

  it.each([
    {
      kind: 'PRODUCT_FIXED_PRICE',
      productPrice: { productId, fixedPrice: 1667 },
      quantityPrice: null,
      bogo: null,
      discount: 333,
    },
    {
      kind: 'QUANTITY_FIXED_PRICE',
      productPrice: null,
      quantityPrice: { productId, requiredQuantity: 3, groupFixedPrice: 4999 },
      bogo: null,
      discount: 1001,
    },
    {
      kind: 'BOGO',
      productPrice: null,
      quantityPrice: null,
      bogo: { productId, buyQuantity: 2, getQuantity: 1 },
      discount: 2000,
    },
  ])('agrega linhas e aplica limite global em $kind', async (rule) => {
    const client = createClient();
    client.store.findUnique.mockResolvedValue({
      ...(await client.store.findUnique()),
      entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: true },
    });
    client.storeOffer.findMany.mockResolvedValue([
      {
        ...rule,
        id: '81000000-0000-4000-8000-000000000001',
        name: 'Oferta limitada',
        version: 1,
        isActive: true,
        archivedAt: null,
        modalities: ['PICKUP'],
        maxApplicationsPerOrder: 1,
        cartDiscount: null,
        freeDelivery: null,
        startsOn: null,
        endsOnExclusive: null,
        weekdays: [],
        startMinute: null,
        endMinuteExclusive: null,
      },
    ]);
    const items = [
      { ...firstProductItem(), quantity: 2, notes: 'Sem cebola' },
      {
        ...firstProductItem(),
        lineId: '20000000-0000-4000-8000-000000000002',
        quantity: 5,
        notes: 'Bem passado',
      },
    ];
    const quote = await calculateCheckoutQuote('loja-a', input({ items }), {
      client: client as never,
      now,
    });
    expect(quote).toMatchObject({
      canCheckout: true,
      subtotal: 14000,
      automaticDiscount: rule.discount,
      total: 14000 - rule.discount,
    });
    expect(quote?.adjustments.reduce((sum, adjustment) => sum + adjustment.amount, 0)).toBe(
      rule.discount,
    );
    expect(
      quote?.adjustments.reduce((sum, adjustment) => sum + (adjustment.applicationCount ?? 0), 0),
    ).toBe(1);
    const reverse = await calculateCheckoutQuote('loja-a', input({ items: [...items].reverse() }), {
      client: client as never,
      now,
    });
    expect(reverse?.adjustments).toEqual(quote?.adjustments);
  });

  it.each(['inactive', 'archived', 'modality', 'schedule'])(
    'não ressuscita espelho legado quando o canônico está %s',
    async (state) => {
      const client = createClient();
      client.store.findUnique.mockResolvedValue({
        ...(await client.store.findUnique()),
        entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: true },
      });
      const schedule = {
        startsOn: null,
        endsOnExclusive: null,
        weekdays: [],
        startMinute: null,
        endMinuteExclusive: null,
      };
      const id = '81000000-0000-4000-8000-000000000001';
      client.storeProductPromotion.findMany.mockResolvedValue([
        { id, productId, promotionalPrice: 1500, version: 1, ...schedule },
      ]);
      client.storeOffer.findMany.mockResolvedValue([
        {
          id,
          kind: 'PRODUCT_FIXED_PRICE',
          name: 'Canônica',
          version: 2,
          maxApplicationsPerOrder: 1,
          productPrice: { productId, fixedPrice: 1500 },
          quantityPrice: null,
          bogo: null,
          cartDiscount: null,
          freeDelivery: null,
          ...schedule,
          isActive: state !== 'inactive',
          archivedAt: state === 'archived' ? now : null,
          modalities: state === 'modality' ? ['DELIVERY'] : [],
          startsOn: state === 'schedule' ? new Date('2030-01-01') : null,
        },
      ]);
      const quote = await calculateCheckoutQuote('loja-a', input(), {
        client: client as never,
        now,
      });
      expect(quote).toMatchObject({ canCheckout: true, automaticDiscount: 0, total: 4000 });
    },
  );

  it('mantém promoção legada não espelhada junto de oferta canônica de carrinho', async () => {
    const client = createClient();
    client.store.findUnique.mockResolvedValue({
      ...(await client.store.findUnique()),
      entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: true },
    });
    const schedule = {
      startsOn: null,
      endsOnExclusive: null,
      weekdays: [],
      startMinute: null,
      endMinuteExclusive: null,
    };
    client.storeProductPromotion.findMany.mockResolvedValue([
      {
        id: '81000000-0000-4000-8000-000000000001',
        productId,
        promotionalPrice: 1500,
        version: 1,
        ...schedule,
      },
    ]);
    client.storeOffer.findMany.mockResolvedValue([
      {
        id: '81000000-0000-4000-8000-000000000002',
        kind: 'CART_FIXED_DISCOUNT',
        name: 'Carrinho',
        version: 1,
        maxApplicationsPerOrder: 1,
        productPrice: null,
        quantityPrice: null,
        bogo: null,
        freeDelivery: null,
        cartDiscount: { discountType: 'FIXED', value: 500, minSubtotal: 0, maxDiscount: null },
        ...schedule,
      },
    ]);
    const quote = await calculateCheckoutQuote('loja-a', input(), { client: client as never, now });
    expect(quote).toMatchObject({ canCheckout: true, automaticDiscount: 1500, total: 2500 });
  });

  it('ignora conflitos de produtos ausentes e de frete na retirada', async () => {
    const client = createClient();
    client.store.findUnique.mockResolvedValue({
      ...(await client.store.findUnique()),
      entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: true },
    });
    const base = {
      version: 1,
      maxApplicationsPerOrder: 1,
      isActive: true,
      modalities: [],
      archivedAt: null,
      startsOn: null,
      endsOnExclusive: null,
      weekdays: [],
      startMinute: null,
      endMinuteExclusive: null,
      productPrice: null,
      quantityPrice: null,
      bogo: null,
      cartDiscount: null,
      freeDelivery: null,
    };
    client.storeOffer.findMany.mockResolvedValue([
      ...[1, 2].map((id) => ({
        ...base,
        id: `product-${id}`,
        name: 'Ausente',
        kind: 'PRODUCT_FIXED_PRICE',
        productPrice: { productId: 'absent', fixedPrice: 500 },
      })),
      ...[1, 2].map((id) => ({
        ...base,
        id: `delivery-${id}`,
        name: 'Entrega',
        kind: 'FREE_DELIVERY',
        freeDelivery: { minSubtotal: 0 },
      })),
    ]);
    const quote = await calculateCheckoutQuote('loja-a', input(), { client: client as never, now });
    expect(quote).toMatchObject({ canCheckout: true, total: 4000 });
  });

  it('resolve componentes reais do combo, cobra adicionais e inclui a versão no fingerprint', async () => {
    const client = createClient();
    const secondProductId = '10000000-0000-4000-8000-000000000002';
    const comboId = '70000000-0000-4000-8000-000000000001';
    const comboItemA = '71000000-0000-4000-8000-000000000001';
    const comboItemB = '71000000-0000-4000-8000-000000000002';
    const optionId = '72000000-0000-4000-8000-000000000001';
    const baseStore = await client.store.findUnique();
    client.store.findUnique.mockResolvedValue({
      ...baseStore,
      entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: true },
    });
    const combo = {
      id: comboId,
      name: 'Combo da Casa',
      specialPrice: 2500,
      isActive: true,
      version: 2,
      startsOn: null,
      endsOnExclusive: null,
      weekdays: [],
      startMinute: null,
      endMinuteExclusive: null,
      items: [
        { id: comboItemA, productId, quantity: 1, position: 0 },
        { id: comboItemB, productId: secondProductId, quantity: 1, position: 1 },
      ],
    };
    client.storeCombo.findMany.mockResolvedValue([combo]);
    const firstProduct = (await client.product.findMany())[0];
    client.product.findMany.mockResolvedValue([
      {
        ...firstProduct,
        optionGroups: [
          {
            id: '73000000-0000-4000-8000-000000000001',
            title: 'Adicionais',
            sortOrder: 0,
            isRequired: false,
            isMultiple: true,
            minSelections: 0,
            maxSelections: 2,
            isActive: true,
            archivedAt: null,
            options: [
              {
                id: optionId,
                name: 'Bacon',
                price: 300,
                sortOrder: 0,
                isAvailable: true,
                archivedAt: null,
              },
            ],
          },
        ],
      },
      {
        ...firstProduct,
        id: secondProductId,
        name: 'Batata',
        basePrice: 1000,
        optionGroups: [],
      },
    ]);
    const comboInput = input({
      items: [
        {
          kind: 'COMBO',
          lineId: '74000000-0000-4000-8000-000000000001',
          comboId,
          quantity: 1,
          components: [
            { comboItemId: comboItemA, notes: '', optionIds: [optionId] },
            { comboItemId: comboItemB, notes: '', optionIds: [] },
          ],
        },
      ],
    });

    const first = await calculateCheckoutQuote('loja-a', comboInput, {
      client: client as never,
      now,
    });
    expect(first).toMatchObject({
      subtotal: 3300,
      automaticDiscount: 500,
      discount: 500,
      total: 2800,
      offerGroups: [
        {
          comboId,
          comboVersion: 2,
          regularBaseAmount: 3000,
          offerBaseAmount: 2500,
          discountAmount: 500,
        },
      ],
    });
    client.storeCombo.findMany.mockResolvedValueOnce([{ ...combo, version: 3 }]);
    const changed = await calculateCheckoutQuote('loja-a', comboInput, {
      client: client as never,
      now,
    });
    expect(changed?.quoteFingerprint).not.toBe(first?.quoteFingerprint);

    client.storeCombo.findMany.mockResolvedValue([
      { ...combo, specialPrice: 4200, items: [{ ...combo.items[0], quantity: 2 }, combo.items[1]] },
    ]);
    const individual = input({
      items: [
        {
          kind: 'COMBO',
          lineId: '74000000-0000-4000-8000-000000000001',
          comboId,
          quantity: 2,
          intentVersion: 2,
          components: [
            {
              comboItemId: comboItemA,
              groupId: comboItemA,
              unitIndex: 0,
              notes: 'Sem cebola',
              optionIds: [optionId],
            },
            {
              comboItemId: comboItemA,
              groupId: comboItemA,
              unitIndex: 1,
              notes: 'Bem passado',
              optionIds: [],
            },
            {
              comboItemId: comboItemB,
              groupId: comboItemB,
              unitIndex: 0,
              notes: '',
              optionIds: [],
            },
          ],
        },
      ],
    });
    const v2 = await calculateCheckoutQuote('loja-a', individual, { client: client as never, now });
    expect(v2).toMatchObject({
      canCheckout: true,
      subtotal: 10600,
      automaticDiscount: 1600,
      total: 9000,
    });
    expect(
      v2?.lines.map((line) => ({
        quantity: line.quantity,
        notes: line.notes,
        unitPrice: line.unitPrice,
      })),
    ).toEqual([
      { quantity: 2, notes: 'Sem cebola', unitPrice: 2300 },
      { quantity: 2, notes: 'Bem passado', unitPrice: 2000 },
      { quantity: 2, notes: '', unitPrice: 1000 },
    ]);
    expect(v2?.offerGroups[0].components.map((component) => component.position)).toEqual([0, 1, 2]);
    expect(new Set(v2?.lines.map((line) => line.lineId)).size).toBe(3);
    expect(v2?.adjustments[0].applicationCount).toBe(2);

    const canonical = {
      ...combo,
      kind: 'COMBO_FIXED',
      archivedAt: null,
      modalities: ['PICKUP'],
      maxApplicationsPerOrder: 1,
      combo: {
        fixedPrice: 4000,
        groups: [
          {
            id: comboItemA,
            quantity: 2,
            position: 0,
            choices: [{ id: 'canonical-choice-a', productId, priceDelta: 0 }],
          },
          {
            id: comboItemB,
            quantity: 1,
            position: 1,
            choices: [{ id: 'canonical-choice-b', productId: secondProductId, priceDelta: 0 }],
          },
        ],
      },
    };
    client.storeOffer.findMany.mockImplementation((args: { where?: { id?: unknown } }) =>
      Promise.resolve(args.where?.id ? [canonical] : []),
    );
    const single = { ...individual.items[0], quantity: 1 };
    const primary = await calculateCheckoutQuote('loja-a', input({ items: [single] }), {
      client: client as never,
      now,
    });
    expect(primary).toMatchObject({ canCheckout: true, total: 4300 });
    const capped = await calculateCheckoutQuote(
      'loja-a',
      input({ items: [single, { ...single, lineId: '74000000-0000-4000-8000-000000000002' }] }),
      { client: client as never, now },
    );
    expect(capped?.canCheckout).toBe(false);
    expect(capped?.issues[0].message).toContain('limite de 1 combos');
    canonical.isActive = false;
    const paused = await calculateCheckoutQuote('loja-a', input({ items: [single] }), {
      client: client as never,
      now,
    });
    expect(paused?.canCheckout).toBe(false);
    expect(paused?.issues[0].code).toBe('OFFER_UNAVAILABLE');
  });

  it('conta unidades expandidas do combo no limite autoritativo do pedido', async () => {
    const client = createClient();
    const secondProductId = '10000000-0000-4000-8000-000000000002';
    const comboId = '70000000-0000-4000-8000-000000000001';
    const comboItemA = '71000000-0000-4000-8000-000000000001';
    const comboItemB = '71000000-0000-4000-8000-000000000002';
    client.store.findUnique.mockResolvedValue({
      ...(await client.store.findUnique()),
      entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: true },
    });
    client.storeCombo.findMany.mockResolvedValue([
      {
        id: comboId,
        name: 'Combo grande',
        specialPrice: 2500,
        isActive: true,
        version: 1,
        startsOn: null,
        endsOnExclusive: null,
        weekdays: [],
        startMinute: null,
        endMinuteExclusive: null,
        items: [
          { id: comboItemA, productId, quantity: 2, position: 0 },
          { id: comboItemB, productId: secondProductId, quantity: 1, position: 1 },
        ],
      },
    ]);
    const firstProduct = (await client.product.findMany())[0];
    client.product.findMany.mockResolvedValue([
      firstProduct,
      { ...firstProduct, id: secondProductId, name: 'Batata', basePrice: 1000 },
    ]);

    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({
        items: [
          {
            kind: 'COMBO',
            lineId: '74000000-0000-4000-8000-000000000001',
            comboId,
            quantity: 99,
            components: [
              { comboItemId: comboItemA, notes: '', optionIds: [] },
              { comboItemId: comboItemB, notes: '', optionIds: [] },
            ],
          },
        ],
      }),
      { client: client as never, now },
    );

    expect(quote?.canCheckout).toBe(false);
    expect(quote?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'CART_INVALID',
          message: expect.stringContaining('após expandir os combos'),
        }),
      ]),
    );
  });

  it('resolve combo flexível no servidor e rejeita escolha adulterada', async () => {
    const client = createClient();
    const comboId = '70000000-0000-4000-8000-000000000010';
    const groupA = '71000000-0000-4000-8000-000000000010';
    const groupB = '71000000-0000-4000-8000-000000000011';
    const choiceA = '72000000-0000-4000-8000-000000000010';
    const choiceB = '72000000-0000-4000-8000-000000000011';
    const secondProductId = '10000000-0000-4000-8000-000000000002';
    client.store.findUnique.mockResolvedValue({
      ...(await client.store.findUnique()),
      entitlement: { dineInQrEnabled: false, combosPromotionsEnabled: true },
    });
    const flexibleCombo = {
      id: comboId,
      name: 'Monte seu combo',
      isActive: true,
      version: 3,
      modalities: [],
      startsOn: null,
      endsOnExclusive: null,
      weekdays: [],
      startMinute: null,
      endMinuteExclusive: null,
      combo: {
        fixedPrice: 3000,
        groups: [
          {
            id: groupA,
            quantity: 1,
            position: 0,
            choices: [{ id: choiceA, productId, priceDelta: 0 }],
          },
          {
            id: groupB,
            quantity: 1,
            position: 1,
            choices: [{ id: choiceB, productId: secondProductId, priceDelta: 300 }],
          },
        ],
      },
    };
    client.storeOffer.findMany.mockImplementation((args: { where?: { id?: unknown } }) =>
      Promise.resolve(args.where?.id ? [flexibleCombo] : []),
    );
    const firstProduct = (await client.product.findMany())[0];
    client.product.findMany.mockResolvedValue([
      firstProduct,
      {
        ...firstProduct,
        id: secondProductId,
        name: 'Batata',
        basePrice: 1500,
      },
    ]);
    const validInput = input({
      items: [
        {
          kind: 'COMBO',
          lineId: '20000000-0000-4000-8000-000000000010',
          comboId,
          quantity: 1,
          components: [
            { comboItemId: choiceA, notes: '', optionIds: [] },
            { comboItemId: choiceB, notes: '', optionIds: [] },
          ],
        },
      ],
    });

    const quote = await calculateCheckoutQuote('loja-a', validInput, {
      client: client as never,
      now,
    });
    expect(quote).toMatchObject({
      subtotal: 3500,
      automaticDiscount: 200,
      total: 3300,
      canCheckout: true,
    });
    expect(quote?.adjustments).toEqual([
      expect.objectContaining({ type: 'COMBO', sourceId: comboId, amount: 200 }),
    ]);

    const tampered = await calculateCheckoutQuote(
      'loja-a',
      input({
        items: [
          {
            kind: 'COMBO',
            lineId: '20000000-0000-4000-8000-000000000010',
            comboId,
            quantity: 1,
            components: [
              { comboItemId: choiceA, notes: '', optionIds: [] },
              {
                comboItemId: '72000000-0000-4000-8000-000000000099',
                notes: '',
                optionIds: [],
              },
            ],
          },
        ],
      }),
      { client: client as never, now },
    );
    expect(tampered?.canCheckout).toBe(false);
    expect(tampered?.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'OFFER_UNAVAILABLE' })]),
    );
  });

  it('preserva grupo e ordem comercial das opções no snapshot da cotação', async () => {
    const client = createClient();
    const groupA = '30000000-0000-4000-8000-000000000001';
    const groupB = '30000000-0000-4000-8000-000000000002';
    const optionA1 = '40000000-0000-4000-8000-000000000001';
    const optionA2 = '40000000-0000-4000-8000-000000000002';
    const optionB = '40000000-0000-4000-8000-000000000003';
    client.product.findMany.mockResolvedValueOnce([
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
        optionGroups: [
          {
            id: groupB,
            title: 'Bebida',
            sortOrder: 20,
            isRequired: false,
            isMultiple: false,
            minSelections: 0,
            maxSelections: 1,
            isActive: true,
            archivedAt: null,
            options: [
              {
                id: optionB,
                name: 'Refrigerante',
                price: 500,
                sortOrder: 0,
                isAvailable: true,
                archivedAt: null,
              },
            ],
          },
          {
            id: groupA,
            title: 'Adicionais',
            sortOrder: 10,
            isRequired: false,
            isMultiple: true,
            minSelections: 0,
            maxSelections: 2,
            isActive: true,
            archivedAt: null,
            options: [
              {
                id: optionA2,
                name: 'Ovo',
                price: 200,
                sortOrder: 20,
                isAvailable: true,
                archivedAt: null,
              },
              {
                id: optionA1,
                name: 'Bacon',
                price: 300,
                sortOrder: 10,
                isAvailable: true,
                archivedAt: null,
              },
            ],
          },
        ],
      },
    ]);

    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({
        items: [{ ...firstProductItem(), quantity: 1, optionIds: [optionB, optionA2, optionA1] }],
      }),
      { client: client as never, now },
    );

    expect(quote?.lines[0]?.options).toEqual([
      {
        id: optionA1,
        name: 'Bacon',
        price: 300,
        position: 0,
        groupId: groupA,
        groupName: 'Adicionais',
        groupPosition: 10,
      },
      {
        id: optionA2,
        name: 'Ovo',
        price: 200,
        position: 1,
        groupId: groupA,
        groupName: 'Adicionais',
        groupPosition: 10,
      },
      {
        id: optionB,
        name: 'Refrigerante',
        price: 500,
        position: 2,
        groupId: groupB,
        groupName: 'Bebida',
        groupPosition: 20,
      },
    ]);
    expect(client.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          optionGroups: expect.objectContaining({
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          }),
        }),
      }),
    );
  });

  it('cobra pedido mínimo fora da mesa e libera quem está nela', async () => {
    const quoteFor = async (modality: 'PICKUP' | 'DINE_IN') => {
      const client = createClient();
      const store = await client.store.findUnique();
      client.store.findUnique.mockResolvedValue({
        ...store,
        entitlement: { ...store.entitlement, dineInQrEnabled: true },
        settings: { ...store.settings, minOrderValue: 9_000 },
      });
      return calculateCheckoutQuote('loja-a', { ...input(), modality } as never, {
        client: client as never,
        now,
      });
    };
    const codes = (quote: Awaited<ReturnType<typeof quoteFor>>) =>
      (quote?.issues ?? []).map((issue) => issue.code);

    expect(codes(await quoteFor('PICKUP'))).toContain('MIN_ORDER_NOT_REACHED');
    const table = await quoteFor('DINE_IN');
    expect(codes(table)).not.toContain('MIN_ORDER_NOT_REACHED');
    expect(table?.minOrderValue).toBe(0);
  });

  it('libera o mínimo só na retirada do PDV e ignora a origem enviada pela tela', async () => {
    const quoteFor = async (
      modality: 'PICKUP' | 'DELIVERY',
      channel?: 'STOREFRONT' | 'POS',
      extra: object = {},
    ) => {
      const client = createClient();
      const store = await client.store.findUnique();
      client.store.findUnique.mockResolvedValue({
        ...store,
        settings: { ...store.settings, minOrderValue: 9_000 },
      });
      const quote = await calculateCheckoutQuote(
        'loja-a',
        { ...input(), modality, ...extra } as never,
        { client: client as never, now, channel },
      );
      return {
        blocked: quote!.issues.some((issue) => issue.code === 'MIN_ORDER_NOT_REACHED'),
        minimum: quote!.minOrderValue,
      };
    };

    await expect(quoteFor('PICKUP', 'POS')).resolves.toEqual({ blocked: false, minimum: 0 });
    await expect(quoteFor('DELIVERY', 'POS')).resolves.toMatchObject({ blocked: true });
    await expect(quoteFor('PICKUP', 'STOREFRONT')).resolves.toMatchObject({ blocked: true });
    await expect(quoteFor('PICKUP')).resolves.toMatchObject({ blocked: true });
    await expect(
      quoteFor('PICKUP', undefined, { channel: 'POS', source: 'POS', minOrderValue: 0 }),
    ).resolves.toEqual({ blocked: true, minimum: 9_000 });
  });

  it('resolve entrega por CEP e cupom somente dentro de tenant e loja', async () => {
    const client = createClient();
    client.deliveryZone.findMany.mockResolvedValue([
      {
        id: 'zone-a',
        name: 'Centro',
        fee: 600,
        minOrderValue: 3000,
        estimatedTime: '40–55 min',
      },
    ]);
    client.coupon.findFirst.mockResolvedValue({
      id: 'coupon-a',
      code: 'BEMVINDO10',
      type: 'PERCENTAGE',
      value: 10,
      minOrderValue: 3000,
      maxDiscount: null,
      maxUsages: 100,
      usageCount: 2,
      _count: { reservations: 0 },
      isActive: true,
      startsAt: null,
      expiresAt: null,
    });

    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({
        modality: 'DELIVERY',
        deliveryPostalCode: '01001000',
        couponCode: 'BEMVINDO10',
      }),
      { client: client as never, now },
    );

    expect(client.deliveryZone.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-a',
          storeId: 'store-a',
          postalRanges: {
            some: {
              isActive: true,
              postalCodeStart: { lte: '01001000' },
              postalCodeEnd: { gte: '01001000' },
            },
          },
        }),
        take: 2,
      }),
    );
    expect(client.coupon.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: 'tenant-a',
          storeId: 'store-a',
          code: 'BEMVINDO10',
        },
      }),
    );
    expect(quote).toMatchObject({
      deliveryZoneId: 'zone-a',
      deliveryFee: 600,
      discount: 400,
      total: 4200,
      coupon: { code: 'BEMVINDO10', discount: 400 },
      canCheckout: true,
      promisedFulfillmentMinAt: '2026-07-27T12:40:00.000Z',
      promisedFulfillmentMaxAt: '2026-07-27T12:55:00.000Z',
    });
  });

  it.each(['999999999999999999999999999999 min', '80-20 min', 'Na próxima hora'])(
    'usa prazo seguro quando o legado da zona é inválido: %s',
    async (estimatedTime) => {
      const client = createClient();
      client.store.findUnique.mockResolvedValueOnce({
        id: 'store-a',
        tenantId: 'tenant-a',
        slug: 'loja-a',
        address: { city: 'São Paulo', state: 'SP' },
        settings: {
          minOrderValue: 0,
          estimatedTimeMinMinutes: Number.POSITIVE_INFINITY,
          estimatedTimeMaxMinutes: Number.MAX_SAFE_INTEGER,
          deliveryEnabled: true,
          pickupEnabled: true,
        },
      });
      client.deliveryZone.findMany.mockResolvedValue([
        {
          id: 'zone-a',
          name: 'Centro',
          fee: 600,
          minOrderValue: 0,
          estimatedTime,
        },
      ]);

      const quote = await calculateCheckoutQuote(
        'loja-a',
        input({
          modality: 'DELIVERY',
          deliveryPostalCode: '01001000',
        }),
        { client: client as never, now },
      );

      expect(quote).toMatchObject({
        estimatedMinMinutes: 30,
        estimatedMaxMinutes: 50,
        promisedFulfillmentMinAt: '2026-07-27T12:30:00.000Z',
        promisedFulfillmentMaxAt: '2026-07-27T12:50:00.000Z',
      });
      expect(Number.isNaN(Date.parse(quote!.promisedFulfillmentMinAt))).toBe(false);
      expect(Number.isNaN(Date.parse(quote!.promisedFulfillmentMaxAt))).toBe(false);
    },
  );

  it('não aceita zona fora da cobertura nem cupom inválido', async () => {
    const client = createClient();

    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({
        modality: 'DELIVERY',
        deliveryPostalCode: '99999999',
        couponCode: 'EXPIRADO',
      }),
      { client: client as never, now },
    );

    expect(quote?.canCheckout).toBe(false);
    expect(quote?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'OUTSIDE_DELIVERY_AREA' }),
        expect.objectContaining({ code: 'COUPON_INVALID' }),
      ]),
    );
  });

  it('aceita zona ativa sem CEP e calcula taxa sem confiar em dados livres do cliente', async () => {
    const client = createClient();
    client.deliveryZone.findFirst.mockResolvedValue({
      id: 'zone-a',
      name: 'Centro',
      fee: 600,
      minOrderValue: 0,
      estimatedTime: '40-55 min',
    });

    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({ modality: 'DELIVERY', deliveryZoneId: 'zone-a' }),
      { client: client as never, now },
    );

    expect(client.deliveryZone.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'zone-a',
          tenantId: 'tenant-a',
          storeId: 'store-a',
          isActive: true,
        }),
      }),
    );
    expect(client.deliveryZonePostalRange.count).not.toHaveBeenCalled();
    expect(quote).toMatchObject({
      deliveryZoneId: 'zone-a',
      deliveryZoneName: 'Centro',
      deliveryFee: 600,
      canCheckout: true,
    });
  });

  it('exige o CEP na criação do pedido para a região não ser escolhida pela taxa', async () => {
    const client = createClient();
    client.deliveryZone.findFirst.mockResolvedValue({
      id: 'zone-a',
      name: 'Centro',
      fee: 600,
      minOrderValue: 0,
      estimatedTime: '40-55 min',
    });

    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({ modality: 'DELIVERY', deliveryZoneId: 'zone-a' }),
      { client: client as never, now, requireDeliveryPostalCode: true },
    );

    expect(quote).toMatchObject({ deliveryZoneId: null, deliveryFee: 0, canCheckout: false });
    expect(quote?.issues).toContainEqual({
      code: 'DELIVERY_ZONE_REQUIRED',
      message: 'Informe o CEP do endereço de entrega.',
    });
  });

  it('normaliza o CEP legado do endereço salvo e vincula a versão ao fingerprint', async () => {
    const client = createClient();
    client.deliveryZone.findFirst.mockResolvedValue({
      id: 'zone-a',
      name: 'Centro',
      fee: 600,
      minOrderValue: 0,
      estimatedTime: '40-55 min',
    });
    client.deliveryZonePostalRange.count.mockResolvedValue(1);
    const savedAddress = {
      id: 'address-a',
      addressFingerprint: 'f'.repeat(64),
      updatedAt: new Date('2026-07-20T12:00:00.000Z'),
      street: 'Rua das Flores',
      number: '10',
      complement: null,
      neighborhood: 'Centro',
      city: 'São Paulo',
      state: 'SP',
      zipCode: '01001-000',
      reference: null,
      mappedDeliveryZoneId: 'zone-a',
    };

    const first = await calculateCheckoutQuote(
      'loja-a',
      input({ modality: 'DELIVERY', savedAddressReference: 'a'.repeat(43) }),
      { client: client as never, now, savedAddress },
    );
    const changed = await calculateCheckoutQuote(
      'loja-a',
      input({ modality: 'DELIVERY', savedAddressReference: 'a'.repeat(43) }),
      {
        client: client as never,
        now,
        savedAddress: { ...savedAddress, updatedAt: new Date('2026-07-21T12:00:00.000Z') },
      },
    );

    expect(client.deliveryZonePostalRange.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        deliveryZoneId: 'zone-a',
        postalCodeStart: { lte: '01001000' },
        postalCodeEnd: { gte: '01001000' },
      }),
    });
    expect(first?.canCheckout).toBe(true);
    expect(changed?.quoteFingerprint).not.toBe(first?.quoteFingerprint);
  });

  it('não permite trocar a zona autoritativa de um endereço salvo', async () => {
    const client = createClient();
    client.deliveryZone.findFirst.mockResolvedValue({
      id: 'zone-mapped',
      name: 'Centro',
      fee: 600,
      minOrderValue: 0,
      estimatedTime: '40-55 min',
    });
    client.deliveryZonePostalRange.count.mockResolvedValue(1);

    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({
        modality: 'DELIVERY',
        deliveryZoneId: 'zone-cheap',
        savedAddressReference: 'a'.repeat(43),
      }),
      {
        client: client as never,
        now,
        savedAddress: {
          id: 'address-a',
          addressFingerprint: 'f'.repeat(64),
          updatedAt: new Date('2026-07-20T12:00:00.000Z'),
          street: 'Rua das Flores',
          number: '10',
          complement: null,
          neighborhood: 'Centro',
          city: 'São Paulo',
          state: 'SP',
          zipCode: '01001000',
          reference: null,
          mappedDeliveryZoneId: 'zone-mapped',
        },
      },
    );

    expect(client.deliveryZone.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 'zone-mapped' }) }),
    );
    expect(quote?.issues).toContainEqual(
      expect.objectContaining({ code: 'SAVED_ADDRESS_UNAVAILABLE' }),
    );
    expect(quote?.canCheckout).toBe(false);
  });

  it('valida o CEP aninhado do endereço manual contra a zona escolhida', async () => {
    const client = createClient();
    client.deliveryZone.findFirst.mockResolvedValue({
      id: 'zone-a',
      name: 'Centro',
      fee: 600,
      minOrderValue: 0,
      estimatedTime: '40-55 min',
    });
    client.deliveryZonePostalRange.count.mockResolvedValue(0);

    const quote = await calculateCheckoutQuote(
      'loja-a',
      {
        ...input({ modality: 'DELIVERY', deliveryZoneId: 'zone-a' }),
        deliveryAddress: {
          street: 'Rua Nova',
          number: '25',
          complement: '',
          reference: '',
          postalCode: '99999999',
        },
      },
      { client: client as never, now },
    );

    expect(client.deliveryZonePostalRange.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        deliveryZoneId: 'zone-a',
        postalCodeStart: { lte: '99999999' },
        postalCodeEnd: { gte: '99999999' },
      }),
    });
    expect(quote?.issues).toContainEqual(
      expect.objectContaining({ code: 'OUTSIDE_DELIVERY_AREA' }),
    );
    expect(quote?.canCheckout).toBe(false);
  });

  it('rejeita linhas semanticamente duplicadas mesmo com lineId diferente', async () => {
    const client = createClient();
    const first = firstProductItem();

    const quote = await calculateCheckoutQuote(
      'loja-a',
      input({
        items: [
          first,
          {
            ...first,
            lineId: '20000000-0000-4000-8000-000000000002',
            quantity: 1,
          },
        ],
      }),
      { client: client as never, now },
    );

    expect(quote?.lines).toHaveLength(1);
    expect(quote?.issues).toContainEqual(
      expect.objectContaining({
        code: 'CART_INVALID',
        lineId: '20000000-0000-4000-8000-000000000002',
      }),
    );
  });

  it('converte estouro monetário em erro público seguro do carrinho', async () => {
    const client = createClient();
    client.product.findMany.mockResolvedValueOnce([
      {
        id: productId,
        name: 'Produto fora do limite',
        basePrice: 2_147_483_647,
        imageUrl: null,
        imageAssetId: null,
        allowNotes: true,
        isAvailable: true,
        isSoldOut: false,
        archivedAt: null,
        category: { isActive: true, archivedAt: null },
        optionGroups: [],
      },
    ]);

    await expect(
      calculateCheckoutQuote('loja-a', input(), {
        client: client as never,
        now,
      }),
    ).rejects.toMatchObject({
      code: 'CART_INVALID',
      statusCode: 422,
    });
  });
});
