import type { OptionGroupPricingMode } from '@/domain/catalog/option-pricing';
import type { OptionGroupKind } from '@/domain/catalog/pizza-sizes';

export type PublicDeliveryFeeMode = 'ZONES' | 'FIXED' | 'DISTANCE';

/**
 * Contratos serializáveis e intencionalmente públicos do storefront.
 *
 * Estes DTOs não devem importar tipos Prisma nem receber campos administrativos,
 * de tenant ou dados pessoais.
 */
export interface PublicStorefrontOptionDto {
  id: string;
  name: string;
  price: number;
  /** Ingredientes do sabor ou detalhes do tamanho. */
  description?: string | null;
  imageUrl?: string | null;
  /** Só em tamanhos: até quantos sabores. */
  maxFlavors?: number | null;
  /** Só em sabores: preço da pizza inteira em cada tamanho. */
  sizePrices?: { sizeOptionId: string; price: number }[];
}

export type PublicCheckoutPaymentMethod =
  | {
      method: 'PIX';
      processing: 'ONLINE';
      provider: 'MERCADO_PAGO';
      requiresEmail: true;
      environment: 'SANDBOX' | 'PRODUCTION';
      /** Chave pública para o SDK MercadoPago.js (Device ID). */
      publicKey?: string;
    }
  | {
      method: 'PIX' | 'CASH' | 'CARD_ON_DELIVERY' | 'CARD_IN_PERSON';
      processing: 'MANUAL';
    };

export interface PublicCheckoutPaymentConfig {
  methods: PublicCheckoutPaymentMethod[];
}

/**
 * Snapshot ordenado da opção usado pela cotação e persistido no pedido.
 * Os campos do grupo evitam consultar o catálogo mutável ao exibir o histórico.
 */
export interface CheckoutQuoteOptionDto extends PublicStorefrontOptionDto {
  position: number;
  groupId: string;
  groupName: string;
  groupPosition: number;
}

export interface PublicStorefrontOptionGroupDto {
  id: string;
  title: string;
  description: string | null;
  isRequired: boolean;
  isMultiple: boolean;
  minSelections: number;
  maxSelections: number;
  /** Ausente (cache antigo) conta como SUM. */
  pricingMode?: OptionGroupPricingMode;
  /** SIZE: tamanhos da pizza. Ausente conta como STANDARD. */
  kind?: OptionGroupKind;
  options: PublicStorefrontOptionDto[];
}

export interface PublicStorefrontProductSummaryDto {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  imageAssetId: string | null;
  basePrice: number;
  isFeatured: boolean;
  isSoldOut: boolean;
  /** Selo calculado: entre os mais vendidos dos últimos 30 dias, ou cadastrado há pouco. */
  highlight?: 'BEST_SELLER' | 'NEW' | null;
  /**
   * false quando o produto não tem opções a escolher: o "+" do cardápio já
   * adiciona direto. Ausente (cache antigo) conta como "precisa abrir".
   */
  requiresConfiguration?: boolean;
  /**
   * Menor preço possível quando há sabores obrigatórios (pizza meio a meio):
   * o card mostra "a partir de". Ausente = basePrice.
   */
  startingPrice?: number;
  /** Etiquetas do lojista (vegano, picante...). */
  tags?: ('VEGAN' | 'VEGETARIAN' | 'GLUTEN_FREE' | 'LACTOSE_FREE' | 'SPICY')[];
  /** Quantas pessoas o item serve. */
  servesPeople?: number | null;
}

export interface PublicStorefrontProductDetailDto extends PublicStorefrontProductSummaryDto {
  allowNotes: boolean;
  optionGroups: PublicStorefrontOptionGroupDto[];
}

export interface PublicStorefrontProductDetailResponseDto {
  product: PublicStorefrontProductDetailDto;
}

export interface PublicRepeatOrderReadyItemDto {
  productId: string;
  productName: string;
  basePrice: number;
  unitPrice: number;
  quantity: number;
  notes: string;
  imageUrl: string | null;
  imageAssetId: string | null;
  selectedOptions: PublicStorefrontOptionDto[];
  priceChanged: boolean;
  /** Preço unitário cobrado no pedido anterior, para mostrar quanto mudou. */
  previousUnitPrice: number;
  /** Adicionais que acabaram hoje e não voltaram para a sacola. */
  missingOptions?: string[];
}

export interface PublicRepeatOrderIssueDto {
  productId: string;
  productName: string;
  /**
   * SOLD_OUT: esgotado hoje, volta depois. UNAVAILABLE: saiu do cardápio.
   * REVIEW_REQUIRED: opções ou oferta mudaram e precisam ser escolhidas de novo.
   */
  reason: 'SOLD_OUT' | 'UNAVAILABLE' | 'REVIEW_REQUIRED';
  message: string;
}

export interface PublicRepeatOrderResponseDto {
  readyItems: PublicRepeatOrderReadyItemDto[];
  issues: PublicRepeatOrderIssueDto[];
}

/**
 * Recorte público e compacto usado somente para sugestões no carrinho.
 * A ordem do array representa a prioridade comercial calculada no servidor.
 */
export interface PublicCartRecommendationDto {
  id: string;
  name: string;
  basePrice: number;
  imageUrl: string | null;
  imageAssetId: string | null;
  category: {
    id: string;
    name: string;
  };
  isAvailable: boolean;
  isFeatured: boolean;
  requiresConfiguration: boolean;
}

export interface PublicCartRecommendationsResponseDto {
  recommendations: PublicCartRecommendationDto[];
}

export interface PublicStorefrontCategoryImageDto {
  id: string;
  url: string;
  altText: string;
  width: number;
  height: number;
}

export interface PublicStorefrontCategoryDto {
  id: string;
  name: string;
  description: string | null;
  image: PublicStorefrontCategoryImageDto | null;
  products: PublicStorefrontProductSummaryDto[];
}

export interface PublicStorefrontComboComponentDto {
  comboItemId: string;
  quantity: number;
  product: PublicStorefrontProductDetailDto;
}

export interface PublicStorefrontFlexibleComboChoiceDto {
  choiceId: string;
  priceDelta: number;
  product: PublicStorefrontProductDetailDto;
}

export interface PublicStorefrontFlexibleComboGroupDto {
  groupId: string;
  name: string;
  quantity: number;
  choices: PublicStorefrontFlexibleComboChoiceDto[];
}

export interface PublicOfferConditions {
  modalities?: string[];
  maxApplicationsPerOrder?: number;
  requiresVerifiedIdentity?: boolean;
  limitedAvailability?: boolean;
  conditions?: string[];
  schedule?: {
    startsOn: string | null;
    endsOnExclusive: string | null;
    weekdays: import('@/domain/offers/schedule').OfferDayOfWeek[];
    startMinute: number | null;
    endMinuteExclusive: number | null;
  };
  timeZone?: string;
}

export type PublicStorefrontOfferDto = PublicOfferConditions &
  (
    | {
        kind: 'COMBO';
        id: string;
        version: number;
        name: string;
        description: string | null;
        regularPrice: number;
        offerPrice: number;
        savings: number;
        imageUrl: string | null;
        imageAssetId: string | null;
        components: PublicStorefrontComboComponentDto[];
      }
    | {
        kind: 'PRODUCT_PROMOTION';
        imageUrl?: string | null;
        imageAssetId?: string | null;
        id: string;
        version: number;
        regularPrice: number;
        offerPrice: number;
        savings: number;
        product: PublicStorefrontProductSummaryDto;
      }
    | {
        kind: 'FLEXIBLE_COMBO';
        id: string;
        version: number;
        name: string;
        description: string | null;
        regularPrice: number;
        offerPrice: number;
        savings: number;
        imageUrl: string | null;
        imageAssetId: string | null;
        groups: PublicStorefrontFlexibleComboGroupDto[];
      }
    | {
        kind: 'AUTOMATIC';
        technicalKind: 'QUANTITY_FIXED_PRICE' | 'BOGO' | 'CART_FIXED_DISCOUNT' | 'FREE_DELIVERY';
        id: string;
        version: number;
        name: string;
        description: string | null;
        benefitLabel: string;
        /** Subtotal mínimo para o benefício valer (centavos); ausente quando não há. */
        minSubtotal?: number;
        product?: PublicStorefrontProductSummaryDto;
        imageUrl: string | null;
        imageAssetId: string | null;
      }
  );

export interface PublicStorefrontBannerDto {
  id: string;
  title: string;
  subtitle: string | null;
  buttonText: string | null;
  href: string | null;
  priority: number;
  imageAssetId: string | null;
  imageUrl: string | null;
  imageAlt: string;
}

/** Cupom que a loja divulga e o cliente pode usar com um toque. */
export interface PublicStoreCouponDto {
  code: string;
  title: string;
  detail: string;
}

export interface PublicDeliveryZoneDto {
  id: string;
  name: string;
  fee: number;
  estimatedTime: string | null;
  minOrderValue: number | null;
}

export type CheckoutQuoteIssueCode =
  | 'STORE_UNAVAILABLE'
  | 'PRODUCT_UNAVAILABLE'
  | 'OFFER_UNAVAILABLE'
  | 'CART_INVALID'
  | 'OPTION_UNAVAILABLE'
  | 'OUTSIDE_DELIVERY_AREA'
  | 'DELIVERY_ZONE_REQUIRED'
  | 'SAVED_ADDRESS_UNAVAILABLE'
  | 'COUPON_INVALID'
  | 'MIN_ORDER_NOT_REACHED'
  | 'SCHEDULE_UNAVAILABLE';

/** Adicionais do item que saíram de venda com a sacola já montada. */
export interface CheckoutQuoteMissingOptionsDto {
  options: { id: string; name: string }[];
  /** Quanto cada unidade da linha fica mais barata sem eles; nulo se só dá para trocar. */
  savingWithout: number | null;
  /** Falso quando hoje não há opções para montar o produto. */
  canSwap: boolean;
}

export interface CheckoutQuoteIssueDto {
  couponMissing?: number;
  code: CheckoutQuoteIssueCode;
  message: string;
  lineId?: string;
  missing?: CheckoutQuoteMissingOptionsDto;
}

export interface CheckoutQuoteLineDto {
  lineId: string;
  sourceLineId?: string;
  productId: string;
  productName: string;
  imageUrl: string | null;
  imageAssetId: string | null;
  quantity: number;
  notes: string;
  options: CheckoutQuoteOptionDto[];
  unitPrice: number;
  itemTotal: number;
  offerGroupLineId?: string;
  offerComponentPosition?: number;
}

export interface CheckoutQuoteOfferGroupDto {
  lineId: string;
  comboId: string;
  comboVersion: number;
  name: string;
  quantity: number;
  regularBaseAmount: number;
  offerBaseAmount: number;
  discountAmount: number;
  components: Array<{
    lineId: string;
    comboItemId: string;
    position: number;
  }>;
}

export type CheckoutQuoteAdjustmentType =
  | 'COMBO'
  | 'PRODUCT_PROMOTION'
  | 'QUANTITY_PROMOTION'
  | 'BOGO'
  | 'CART_DISCOUNT'
  | 'FREE_DELIVERY'
  | 'COUPON'
  | 'MANUAL_DISCOUNT'
  | 'LOYALTY';

export interface CheckoutQuoteAdjustmentDto {
  type: CheckoutQuoteAdjustmentType;
  sourceId: string | null;
  sourceVersion: number | null;
  label: string;
  amount: number;
  lineId?: string;
  offerGroupLineId?: string;
  /** Counted once per offer application, not once per allocated adjustment. */
  applicationCount?: number;
}

export interface CheckoutQuoteCouponDto {
  code: string;
  discount: number;
}

export type LoyaltyBenefitTypeDto = 'FIXED_DISCOUNT' | 'PERCENT_DISCOUNT' | 'FREE_PRODUCT';

export interface CheckoutLoyaltyBenefitDto {
  id: string;
  type: LoyaltyBenefitTypeDto;
  title: string;
  savings: number;
  eligible: boolean;
  reason: string | null;
  /** Produto que saiu do cardápio e deu lugar a este desconto. */
  replacedProductName?: string | null;
  expiresAt: string | null;
  freeProductId: string | null;
  recommended: boolean;
}

export interface CheckoutQuoteDto {
  offerNotices?: CheckoutOfferNoticeDto[];
  quoteFingerprint: string;
  storeId: string;
  storeSlug: string;
  lines: CheckoutQuoteLineDto[];
  offerGroups?: CheckoutQuoteOfferGroupDto[];
  adjustments?: CheckoutQuoteAdjustmentDto[];
  subtotal: number;
  automaticDiscount?: number;
  couponDiscount?: number;
  manualDiscount?: number;
  loyaltyDiscount?: number;
  loyaltyBenefits?: CheckoutLoyaltyBenefitDto[];
  recommendedLoyaltyRewardId?: string | null;
  appliedLoyaltyRewardId?: string | null;
  discount: number;
  deliveryFee: number;
  total: number;
  minOrderValue: number;
  missingForMinimum: number;
  deliveryZoneId: string | null;
  /** Região, "Taxa fixa" ou a distância ("3,2 km"), conforme o modo da loja. */
  deliveryZoneName: string | null;
  /** Como a loja cobra a entrega; null fora de delivery. Ausente = ZONES. */
  deliveryFeeMode?: PublicDeliveryFeeMode | null;
  /** Distância em linha reta quando a taxa é por km. */
  deliveryDistanceMeters?: number | null;
  estimatedMinMinutes?: number;
  estimatedMaxMinutes?: number;
  promisedFulfillmentMinAt: string;
  promisedFulfillmentMaxAt: string;
  /** Início e fim do horário agendado validado pelo servidor; null para pedido imediato. */
  scheduledFor?: string | null;
  scheduledUntil?: string | null;
  coupon: CheckoutQuoteCouponDto | null;
  issues: CheckoutQuoteIssueDto[];
  canCheckout: boolean;
}

export interface PublicScheduledSlotDto {
  startsAt: string;
  endsAt: string;
  /** Data local (YYYY-MM-DD) no fuso da loja. */
  localDate: string;
}

export interface PublicStoreSchedulingDto {
  /** A loja aceita agendar agora e há horários livres. */
  available: boolean;
  timeZone: string;
  slotMinutes: number;
  slots: PublicScheduledSlotDto[];
}

export interface CheckoutOfferNoticeDto {
  offerId: string;
  name: string;
  code: 'IDENTITY_REQUIRED' | 'IDENTITY_UNAVAILABLE' | 'LIMIT_REACHED' | 'HISTORY_REVIEW_REQUIRED';
  message: string;
}

export interface PublicRecentOrderItemDto {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  notes: string;
  imageUrl: string | null;
  imageAssetId: string | null;
  options: Array<{
    id?: string;
    name: string;
    price: number;
  }>;
}

export interface PublicRecentOrderDto {
  id: string;
  orderNumber: number;
  lastPurchasedAt: string;
  timeAgoLabel: string;
  totalItemCount: number;
  totalCents: number;
  itemsSummary: string;
  extraItemsCount: number;
  thumbnails: Array<{
    imageUrl: string | null;
    imageAssetId: string | null;
    productName: string;
  }>;
  extraThumbnailsCount: number;
  items: PublicRecentOrderItemDto[];
}

/** Programa de fidelidade ativo, como o cardápio público o anuncia. */
export interface PublicLoyaltyPromiseDto {
  requiredOrders: number;
  rewardLabel: string;
  minimumOrderValue: number;
  /** Valor dos itens a partir do qual o pedido vale ponto; zero quando todo pedido vale. */
  minimumEarningValue?: number;
}
