import { beforeEach, describe, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  storeEntitlement: { findFirst: vi.fn() },
  storeOffer: { findMany: vi.fn() },
  storeCombo: { findMany: vi.fn() },
  storeProductPromotion: { findMany: vi.fn() },
  product: { findMany: vi.fn() },
  storeOfferUsage: { groupBy: vi.fn() },
}));
vi.mock('@/server/database/client', () => ({ getDb: () => db }));
vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn }));
import { getPublicOffers } from '@/server/queries/public-offers';
const schedule = {
  startsOn: null,
  endsOnExclusive: null,
  weekdays: [],
  startMinute: null,
  endMinuteExclusive: null,
};
const product = {
  id: 'product',
  name: 'Lanche',
  description: null,
  imageUrl: null,
  imageAssetId: null,
  basePrice: 2000,
  isFeatured: false,
  isSoldOut: false,
  isAvailable: true,
  archivedAt: null,
  allowNotes: true,
  category: { isActive: true, archivedAt: null },
  optionGroups: [],
};
const offer = {
  id: 'offer',
  name: 'Oferta',
  description: null,
  version: 4,
  kind: 'PRODUCT_FIXED_PRICE',
  isActive: true,
  archivedAt: null,
  modalities: [],
  maxApplicationsPerOrder: 1,
  maxTotalUses: null,
  maxUsesPerCustomer: null,
  ...schedule,
  productPrice: { productId: 'product', fixedPrice: 1500 },
};
beforeEach(() => {
  vi.clearAllMocks();
  db.storeEntitlement.findFirst.mockResolvedValue({
    combosPromotionsEnabled: true,
    consumerIdentityEnabled: true,
  });
  db.storeOffer.findMany.mockResolvedValue([]);
  db.storeCombo.findMany.mockResolvedValue([]);
  db.storeProductPromotion.findMany.mockResolvedValue([]);
  db.product.findMany.mockResolvedValue([product]);
});
describe('contrato público de ofertas', () => {
  it('não anuncia benefício pessoal impossível de confirmar nesta loja', async () => {
    db.storeEntitlement.findFirst.mockResolvedValue({
      combosPromotionsEnabled: true,
      consumerIdentityEnabled: false,
    });
    db.storeOffer.findMany.mockResolvedValue([{ ...offer, maxUsesPerCustomer: 1 }]);
    expect(await getPublicOffers('store', 'tenant', 'America/Fortaleza')).toEqual([]);
  });
  it('usa imagem própria ativa sem alterar a imagem do produto comprado', async () => {
    db.storeOffer.findMany.mockResolvedValue([
      { ...offer, imageAsset: { id: 'image', status: 'ACTIVE', deletedAt: null } },
    ]);
    const result = await getPublicOffers('store', 'tenant', 'America/Fortaleza');
    expect(result[0]).toMatchObject({ imageAssetId: 'image', product: { imageAssetId: null } });
  });
  it('não publica uma imagem removida', async () => {
    db.storeOffer.findMany.mockResolvedValue([
      { ...offer, imageAsset: { id: 'image', status: 'DELETED', deletedAt: new Date() } },
    ]);
    const result = await getPublicOffers('store', 'tenant', 'America/Fortaleza');
    expect(result[0]).not.toHaveProperty('imageAssetId');
  });
  it.each([
    { isActive: false },
    { archivedAt: new Date() },
    { endsOnExclusive: new Date('2020-01-01T00:00:00Z') },
  ])('um espelho legado não revive a oferta canônica %j', async (patch) => {
    db.storeOffer.findMany.mockResolvedValue([{ ...offer, ...patch }]);
    db.storeProductPromotion.findMany.mockResolvedValue([
      { id: 'offer', version: 0, promotionalPrice: 1000, product, ...schedule },
    ]);
    expect(await getPublicOffers('store', 'tenant', 'America/Fortaleza')).toEqual([]);
  });
  it('publica preço e condições canônicos, sem consultar ou expor identidade/cotas privadas', async () => {
    db.storeOffer.findMany.mockResolvedValue([
      { ...offer, maxUsesPerCustomer: 2, maxTotalUses: 10, modalities: ['PICKUP'] },
    ]);
    const result = await getPublicOffers('store', 'tenant', 'America/Fortaleza');
    expect(result[0]).toMatchObject({
      version: 4,
      offerPrice: 1500,
      requiresVerifiedIdentity: true,
      limitedAvailability: true,
      modalities: ['PICKUP'],
    });
    expect(db.storeOfferUsage.groupBy).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('consumerIdentityId');
    expect(db.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { storeId: 'store', tenantId: 'tenant', id: { in: ['product'] } },
      }),
    );
  });
  it('publica os quatro benefícios automáticos com suas condições', async () => {
    db.storeOffer.findMany.mockResolvedValue([
      {
        ...offer,
        id: 'quantity',
        kind: 'QUANTITY_FIXED_PRICE',
        productPrice: null,
        quantityPrice: { productId: 'product', requiredQuantity: 3, groupFixedPrice: 5000 },
      },
      {
        ...offer,
        id: 'bogo',
        kind: 'BOGO',
        productPrice: null,
        bogo: { productId: 'product', buyQuantity: 1, getQuantity: 1 },
      },
      {
        ...offer,
        id: 'cart',
        kind: 'CART_FIXED_DISCOUNT',
        productPrice: null,
        cartDiscount: { value: 500, minSubtotal: 3000 },
      },
      {
        ...offer,
        id: 'delivery',
        kind: 'FREE_DELIVERY',
        productPrice: null,
        freeDelivery: { minSubtotal: 4000 },
        modalities: ['DELIVERY'],
      },
    ]);
    const result = await getPublicOffers('store', 'tenant', 'America/Fortaleza');
    expect(result).toHaveLength(4);
    expect(result.every((value) => value.kind === 'AUTOMATIC')).toBe(true);
    expect(result[1].conditions).toContain(
      'Adicione 2 unidades à sacola para completar cada grupo.',
    );
    expect(result[3].conditions?.join(' ')).toContain('40,00');
  });
  it.each(['COMBO_FIXED', 'COMBO_FLEXIBLE'])(
    'converte %s com limite canônico e unidades',
    async (kind) => {
      db.storeOffer.findMany.mockResolvedValue([
        {
          ...offer,
          kind,
          productPrice: null,
          maxApplicationsPerOrder: 2,
          combo: {
            fixedPrice: 2500,
            groups: [
              {
                id: 'g1',
                name: 'Lanche',
                quantity: 2,
                choices: [{ id: 'c1', priceDelta: 0, product }],
              },
              {
                id: 'g2',
                name: 'Bebida',
                quantity: 1,
                choices: [
                  { id: 'c2', priceDelta: 0, product: { ...product, id: 'drink', basePrice: 500 } },
                ],
              },
            ],
          },
        },
      ]);
      const result = await getPublicOffers('store', 'tenant', 'America/Fortaleza');
      expect(result[0]).toMatchObject({
        kind: kind === 'COMBO_FIXED' ? 'COMBO' : 'FLEXIBLE_COMBO',
        maxApplicationsPerOrder: 2,
        regularPrice: 4500,
        offerPrice: 2500,
      });
    },
  );
  it('omite produto ausente, categoria inativa e opção obrigatória impossível', async () => {
    db.storeOffer.findMany.mockResolvedValue([offer]);
    for (const products of [
      [],
      [{ ...product, category: { isActive: false, archivedAt: null } }],
      [{ ...product, optionGroups: [{ isRequired: true, minSelections: 1, options: [] }] }],
    ]) {
      db.product.findMany.mockResolvedValue(products);
      expect(await getPublicOffers('store', 'tenant', 'America/Fortaleza')).toEqual([]);
    }
  });
});
