import 'server-only';
import { unstable_cache } from 'next/cache';
import { Prisma } from '@prisma/client';
import { getDb } from '@/server/database/client';
import { CACHE_TAGS } from '@/server/cache';
import { isOptionOnSale, withoutOutOfStock } from '@/domain/catalog/option-stock';
import { isOfferScheduleActive } from '@/domain/offers/schedule';
import { storeAssetUrl } from '@/features/assets/urls';
import { formatCurrency } from '@/lib/utils';
import type {
  PublicOfferConditions,
  PublicStorefrontOfferDto,
  PublicStorefrontProductDetailDto,
} from '@/types/storefront';

const productSelect = {
  id: true,
  name: true,
  description: true,
  imageUrl: true,
  imageAssetId: true,
  basePrice: true,
  isFeatured: true,
  isSoldOut: true,
  isAvailable: true,
  archivedAt: true,
  allowNotes: true,
  category: { select: { isActive: true, archivedAt: true } },
  optionGroups: {
    where: { isActive: true, archivedAt: null },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      title: true,
      description: true,
      isRequired: true,
      isMultiple: true,
      minSelections: true,
      maxSelections: true,
      pricingMode: true,
      options: {
        where: { isAvailable: true, archivedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, price: true, unavailableUntil: true },
      },
    },
  },
} satisfies Prisma.ProductSelect;
type Product = Prisma.ProductGetPayload<{ select: typeof productSelect }>;
function available(product: Product, now: Date) {
  return (
    product.isAvailable &&
    !product.isSoldOut &&
    !product.archivedAt &&
    product.category.isActive &&
    !product.category.archivedAt &&
    product.optionGroups.every(
      (group) =>
        !group.isRequired ||
        group.options.filter((option) => isOptionOnSale(option, now)).length >=
          Math.max(1, group.minSelections),
    )
  );
}
function publicProduct(product: Product, now: Date): PublicStorefrontProductDetailDto {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    imageUrl: product.imageAssetId ? storeAssetUrl(product.imageAssetId, 384) : product.imageUrl,
    imageAssetId: product.imageAssetId,
    basePrice: product.basePrice,
    isFeatured: product.isFeatured,
    isSoldOut: product.isSoldOut,
    allowNotes: product.allowNotes,
    optionGroups: withoutOutOfStock(product.optionGroups, now).map((group) => ({
      ...group,
      options: group.options.map(({ id, name, price }) => ({ id, name, price })),
    })),
  };
}
const scheduleSelect = {
  startsOn: true,
  endsOnExclusive: true,
  weekdays: true,
  startMinute: true,
  endMinuteExclusive: true,
} as const;
async function definitions(storeId: string, tenantId: string) {
  const scope = { tenantId, storeId };
  const [canonical, combos, promotions] = await Promise.all([
    getDb().storeOffer.findMany({
      where: scope,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        version: true,
        kind: true,
        name: true,
        description: true,
        imageAsset: { select: { id: true, status: true, deletedAt: true } },
        isActive: true,
        archivedAt: true,
        modalities: true,
        maxApplicationsPerOrder: true,
        maxUsesPerCustomer: true,
        maxTotalUses: true,
        ...scheduleSelect,
        combo: {
          select: {
            fixedPrice: true,
            groups: {
              orderBy: [{ position: 'asc' }, { id: 'asc' }],
              select: {
                id: true,
                name: true,
                quantity: true,
                choices: {
                  orderBy: [{ position: 'asc' }, { id: 'asc' }],
                  select: { id: true, priceDelta: true, product: { select: productSelect } },
                },
              },
            },
          },
        },
        productPrice: { select: { fixedPrice: true, productId: true } },
        quantityPrice: {
          select: { requiredQuantity: true, groupFixedPrice: true, productId: true },
        },
        bogo: { select: { buyQuantity: true, getQuantity: true, productId: true } },
        cartDiscount: { select: { value: true, minSubtotal: true } },
        freeDelivery: { select: { minSubtotal: true } },
      },
    }),
    getDb().storeCombo.findMany({
      where: { ...scope, isActive: true, archivedAt: null },
      select: {
        id: true,
        name: true,
        description: true,
        version: true,
        specialPrice: true,
        ...scheduleSelect,
        items: {
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
          select: { id: true, quantity: true, product: { select: productSelect } },
        },
      },
    }),
    getDb().storeProductPromotion.findMany({
      where: { ...scope, isActive: true, archivedAt: null },
      select: {
        id: true,
        version: true,
        promotionalPrice: true,
        ...scheduleSelect,
        product: { select: productSelect },
      },
    }),
  ]);
  const productIds = [
    ...new Set(
      canonical.flatMap((offer) => {
        const id =
          offer.productPrice?.productId ?? offer.quantityPrice?.productId ?? offer.bogo?.productId;
        return id ? [id] : [];
      }),
    ),
  ];
  const products = productIds.length
    ? await getDb().product.findMany({
        where: { ...scope, id: { in: productIds } },
        select: productSelect,
      })
    : [];
  return { canonical, combos, promotions, products };
}
type Schedule = {
  startsOn: Date | null;
  endsOnExclusive: Date | null;
  weekdays: import('@/domain/offers/schedule').OfferDayOfWeek[];
  startMinute: number | null;
  endMinuteExclusive: number | null;
};
function publicSchedule(offer: Schedule, timeZone: string): PublicOfferConditions {
  return {
    timeZone,
    schedule: {
      startsOn: offer.startsOn?.toISOString().slice(0, 10) ?? null,
      endsOnExclusive: offer.endsOnExclusive?.toISOString().slice(0, 10) ?? null,
      weekdays: offer.weekdays,
      startMinute: offer.startMinute,
      endMinuteExclusive: offer.endMinuteExclusive,
    },
  };
}

/** Definitions can be shared. Identity, usage counts and eligibility NEVER enter this cache. */
export async function getPublicOffers(
  storeId: string,
  tenantId: string,
  timeZone: string,
  now = new Date(),
): Promise<PublicStorefrontOfferDto[]> {
  const entitled = await unstable_cache(
    () =>
      getDb().storeEntitlement.findFirst({
        where: { storeId, tenantId },
        select: { combosPromotionsEnabled: true, consumerIdentityEnabled: true },
      }),
    ['public-store-offer-capabilities-v2', storeId, tenantId],
    { revalidate: 60, tags: [CACHE_TAGS.capabilities(storeId)] },
  )();
  if (!entitled?.combosPromotionsEnabled) return [];
  const data = await unstable_cache(
    () => definitions(storeId, tenantId),
    ['public-offer-definitions-v5', storeId, tenantId],
    { revalidate: 60, tags: [CACHE_TAGS.offers(storeId), CACHE_TAGS.catalog(storeId)] },
  )();
  const ids = new Set(data.canonical.map((offer) => offer.id));
  const productsById = new Map(data.products.map((product) => [product.id, product]));
  const result: PublicStorefrontOfferDto[] = [];
  for (const offer of data.canonical) {
    if (offer.maxUsesPerCustomer != null && !entitled.consumerIdentityEnabled) continue;
    if (!offer.isActive || offer.archivedAt || !isOfferScheduleActive(offer, timeZone, now))
      continue;
    const conditions = [
      ...(offer.modalities.length
        ? [
            `Válida para: ${offer.modalities.map((value) => ({ DELIVERY: 'entrega', PICKUP: 'retirada', DINE_IN: 'mesa' })[value]).join(', ')}.`,
          ]
        : []),
      ...(!['CART_FIXED_DISCOUNT', 'FREE_DELIVERY'].includes(offer.kind)
        ? [`Até ${offer.maxApplicationsPerOrder} aplicações por pedido.`]
        : []),
      ...(offer.maxUsesPerCustomer != null
        ? [`Até ${offer.maxUsesPerCustomer} pedidos por pessoa, com acesso confirmado.`]
        : []),
      ...(offer.maxTotalUses != null
        ? ['Quantidade de usos limitada; disponibilidade confirmada na sacola.']
        : []),
    ];
    const imageAssetId =
      offer.imageAsset?.status === 'ACTIVE' && !offer.imageAsset.deletedAt
        ? offer.imageAsset.id
        : null;
    const offerImage = imageAssetId
      ? { imageAssetId, imageUrl: storeAssetUrl(imageAssetId, 384) }
      : null;
    const base = {
      id: offer.id,
      version: offer.version,
      name: offer.name,
      description: offer.description,
      modalities: offer.modalities,
      maxApplicationsPerOrder: offer.maxApplicationsPerOrder,
      requiresVerifiedIdentity: offer.maxUsesPerCustomer != null,
      limitedAvailability: offer.maxTotalUses != null,
      conditions,
      ...publicSchedule(offer, timeZone),
    };
    const combo = offer.combo;
    if (combo && (offer.kind === 'COMBO_FIXED' || offer.kind === 'COMBO_FLEXIBLE')) {
      const groups = combo.groups.map((group) => ({
        ...group,
        choices: group.choices.filter((choice) => available(choice.product, now)),
      }));
      if (groups.length < 2 || groups.some((group) => group.choices.length === 0)) continue;
      const regular = groups.reduce(
        (sum, group) =>
          sum +
          group.quantity *
            Math.min(
              ...group.choices.map((choice) => choice.product.basePrice - choice.priceDelta),
            ),
        0,
      );
      if (!Number.isSafeInteger(regular) || regular > 2147483647 || regular <= combo.fixedPrice)
        continue;
      const first = publicProduct(groups[0].choices[0].product, now);
      const common = {
        ...base,
        regularPrice: regular,
        offerPrice: combo.fixedPrice,
        savings: regular - combo.fixedPrice,
        imageUrl: first.imageUrl,
        imageAssetId: first.imageAssetId,
        ...offerImage,
      };
      if (offer.kind === 'COMBO_FIXED') {
        if (groups.some((group) => group.choices.length !== 1)) continue;
        result.push({
          ...common,
          kind: 'COMBO',
          components: groups.map((group) => ({
            comboItemId: group.id,
            quantity: group.quantity,
            product: publicProduct(group.choices[0].product, now),
          })),
        });
      } else
        result.push({
          ...common,
          kind: 'FLEXIBLE_COMBO',
          groups: groups.map((group) => ({
            groupId: group.id,
            name: group.name,
            quantity: group.quantity,
            choices: group.choices.map((choice) => ({
              choiceId: choice.id,
              priceDelta: choice.priceDelta,
              product: publicProduct(choice.product, now),
            })),
          })),
        });
      continue;
    }
    if (offer.productPrice) {
      const { productId, fixedPrice } = offer.productPrice;
      const product = productsById.get(productId);
      if (product && available(product, now) && fixedPrice < product.basePrice)
        result.push({
          ...base,
          kind: 'PRODUCT_PROMOTION',
          ...offerImage,
          product: publicProduct(product, now),
          regularPrice: product.basePrice,
          offerPrice: fixedPrice,
          savings: product.basePrice - fixedPrice,
        });
      continue;
    }
    const productId = offer.quantityPrice?.productId ?? offer.bogo?.productId;
    const product = productId ? productsById.get(productId) : undefined;
    if (productId && !product) continue;
    if (product && !available(product, now)) continue;
    if (
      product &&
      offer.quantityPrice &&
      offer.quantityPrice.groupFixedPrice >=
        product.basePrice * offer.quantityPrice.requiredQuantity
    )
      continue;
    const benefitLabel = offer.quantityPrice
      ? `Leve ${offer.quantityPrice.requiredQuantity} por ${formatCurrency(offer.quantityPrice.groupFixedPrice)}`
      : offer.bogo
        ? `Compre ${offer.bogo.buyQuantity} e ganhe ${offer.bogo.getQuantity}`
        : offer.cartDiscount
          ? `${formatCurrency(offer.cartDiscount.value)} de desconto no pedido`
          : 'Entrega grátis';
    const minimum = offer.cartDiscount?.minSubtotal ?? offer.freeDelivery?.minSubtotal ?? 0;
    if (minimum)
      conditions.push(`Pedido mínimo de ${formatCurrency(minimum)} antes deste benefício.`);
    if (offer.bogo)
      conditions.push(
        `Adicione ${offer.bogo.buyQuantity + offer.bogo.getQuantity} unidades à sacola para completar cada grupo.`,
      );
    if (
      !['QUANTITY_FIXED_PRICE', 'BOGO', 'CART_FIXED_DISCOUNT', 'FREE_DELIVERY'].includes(offer.kind)
    )
      continue;
    result.push({
      ...base,
      kind: 'AUTOMATIC',
      technicalKind: offer.kind as Extract<
        PublicStorefrontOfferDto,
        { kind: 'AUTOMATIC' }
      >['technicalKind'],
      benefitLabel,
      ...(minimum ? { minSubtotal: minimum } : {}),
      ...(product ? { product: publicProduct(product, now) } : {}),
      imageUrl: product ? publicProduct(product, now).imageUrl : null,
      imageAssetId: product?.imageAssetId ?? null,
      ...offerImage,
    });
  }
  for (const combo of data.combos) {
    if (
      ids.has(combo.id) ||
      !isOfferScheduleActive(combo, timeZone, now) ||
      combo.items.length < 2 ||
      combo.items.some((item) => !available(item.product, now))
    )
      continue;
    const regular = combo.items.reduce(
      (sum, item) => sum + item.quantity * item.product.basePrice,
      0,
    );
    if (!Number.isSafeInteger(regular) || regular > 2147483647 || regular <= combo.specialPrice)
      continue;
    const first = publicProduct(combo.items[0].product, now);
    result.push({
      kind: 'COMBO',
      id: combo.id,
      version: combo.version,
      name: combo.name,
      description: combo.description,
      regularPrice: regular,
      offerPrice: combo.specialPrice,
      savings: regular - combo.specialPrice,
      imageUrl: first.imageUrl,
      imageAssetId: first.imageAssetId,
      ...publicSchedule(combo, timeZone),
      components: combo.items.map((item) => ({
        comboItemId: item.id,
        quantity: item.quantity,
        product: publicProduct(item.product, now),
      })),
    });
  }
  for (const promo of data.promotions) {
    if (
      ids.has(promo.id) ||
      !isOfferScheduleActive(promo, timeZone, now) ||
      !available(promo.product, now) ||
      promo.promotionalPrice >= promo.product.basePrice
    )
      continue;
    result.push({
      kind: 'PRODUCT_PROMOTION',
      id: promo.id,
      version: promo.version,
      product: publicProduct(promo.product, now),
      regularPrice: promo.product.basePrice,
      offerPrice: promo.promotionalPrice,
      savings: promo.product.basePrice - promo.promotionalPrice,
      ...publicSchedule(promo, timeZone),
    });
  }
  return result;
}
