import { priceSelectedOptions, type OptionGroupPricingMode } from '@/domain/catalog/option-pricing';
import { isBlockedByStock, isOptionOnSale, isOptionOutToday } from '@/domain/catalog/option-stock';
import { applySelectedPizzaSize } from '@/domain/catalog/pizza-sizes';
import {
  distanceDeliveryFee,
  distanceInMeters,
  formatKilometers,
  isValidCoordinates,
  type Coordinates,
} from '@/domain/delivery/distance-fee';
import 'server-only';

import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';

import { storeAssetUrl } from '@/features/assets/urls';
import { isOfferScheduleActive } from '@/domain/offers/schedule';
import {
  describeCategorySchedule,
  isCategoryAvailableAt,
} from '@/domain/catalog/category-schedule';
import { allocateOfferDiscount, calculateItemOfferDiscount } from '@/domain/offers/item-discount';
import { resolveComboSelection } from '@/domain/offers/combo-selection';
import { getOfferUsageEligibility } from '@/server/services/offer-usage.service';
import {
  addCents,
  assertCheckoutFinancialInvariants,
  MoneyArithmeticError,
  multiplyCents,
} from '@/domain/money';
import { validateCartItem } from '@/lib/checkout/cart-validator';
import {
  MAX_CHECKOUT_TOTAL_UNITS,
  type CheckoutInput,
  type CheckoutQuoteInput,
  type DineInCheckoutQuoteInput,
} from '@/schemas/checkout';
import type { PosManualDiscountInput } from '@/schemas/pos';
import { getDb } from '@/server/database/client';
import { CheckoutError, DomainError } from '@/server/errors';
import { getEffectiveStoreAvailabilityForTenant } from '@/server/services/store-availability.service';
import { getStoreSchedulingStateForTenant } from '@/server/services/store-scheduling.service';
import {
  getPostalCodeCoordinates,
  type PostalCodeGeocodingClient,
} from '@/server/services/postal-code-geocoding.service';
import { validateScheduledOrderSlot, type ScheduledOrderSlot } from '@/features/stores/scheduling';
import type {
  CheckoutLoyaltyBenefitDto,
  CheckoutQuoteDto,
  CheckoutQuoteAdjustmentDto,
  CheckoutQuoteIssueDto,
  CheckoutQuoteLineDto,
  CheckoutQuoteOfferGroupDto,
} from '@/types/storefront';

export interface AuthorizedLoyaltyReward {
  id: string;
  rewardType: 'FIXED_DISCOUNT' | 'PERCENT_DISCOUNT' | 'FREE_PRODUCT';
  value: number | null;
  percentageBasisPoints: number | null;
  maximumDiscountValue: number | null;
  freeProductId: string | null;
  freeProductNameSnapshot: string | null;
  freeProductBaseValue: number | null;
  minimumOrderValue: number;
  expiresAt: Date | null;
  createdAt: Date;
  freeProductState?: 'AVAILABLE' | 'SOLD_OUT' | 'ARCHIVED';
}

interface LegacyAuthorizedLoyaltyReward {
  id: string;
  value: number;
  minimumOrderValue: number;
}

function normalizeAuthorizedLoyaltyReward(
  reward: AuthorizedLoyaltyReward | LegacyAuthorizedLoyaltyReward,
): AuthorizedLoyaltyReward {
  if ('rewardType' in reward) return reward;
  return {
    ...reward,
    rewardType: 'FIXED_DISCOUNT',
    percentageBasisPoints: null,
    maximumDiscountValue: null,
    freeProductId: null,
    freeProductNameSnapshot: null,
    freeProductBaseValue: null,
    expiresAt: null,
    createdAt: new Date(0),
  };
}

type QuoteClient = Pick<
  Prisma.TransactionClient,
  | 'store'
  | 'platformBillingSettings'
  | 'product'
  | 'storeCombo'
  | 'storeProductPromotion'
  | 'storeOffer'
  | 'storeOfferUsage'
  | 'deliveryZone'
  | 'deliveryZonePostalRange'
  | 'postalCodeGeocode'
  | 'coupon'
  | 'order'
>;

export interface ResolvedSavedCheckoutAddress {
  id: string;
  addressFingerprint: string;
  updatedAt: Date;
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string;
  city: string;
  state: string;
  zipCode: string | null;
  reference: string | null;
  mappedDeliveryZoneId: string | null;
}

export interface ResolvedCheckoutQuote extends CheckoutQuoteDto {
  tenantId: string;
  couponId: string | null;
  estimatedMinMinutes: number;
  estimatedMaxMinutes: number;
  automaticDiscount: number;
  couponDiscount: number;
  manualDiscount: number;
  loyaltyDiscount?: number;
  adjustments: CheckoutQuoteAdjustmentDto[];
  offerGroups: CheckoutQuoteOfferGroupDto[];
}

type CheckoutQuoteCalculationInput =
  | (CheckoutQuoteInput & { deliveryAddress?: CheckoutInput['deliveryAddress'] })
  | (DineInCheckoutQuoteInput & { modality: 'DINE_IN' });

export interface ResolvedDiningTableQuoteContext {
  id: string;
  tenantId: string;
  storeId: string;
  label: string;
  version: number;
  isActive: boolean;
}

function safeAdd(left: number, right: number) {
  try {
    return addCents(left, right);
  } catch (error) {
    if (!(error instanceof MoneyArithmeticError)) throw error;
    throw new CheckoutError(
      'CART_INVALID',
      'O valor da sacola excede o limite permitido. Revise as quantidades.',
    );
  }
}

function safeMultiply(left: number, right: number) {
  try {
    return multiplyCents(left, right);
  } catch (error) {
    if (!(error instanceof MoneyArithmeticError)) throw error;
    throw new CheckoutError(
      'CART_INVALID',
      'O valor da sacola excede o limite permitido. Revise as quantidades.',
    );
  }
}

export function assertQuoteFinancialInvariants(quote: {
  subtotal: number;
  automaticDiscount: number;
  couponDiscount: number;
  manualDiscount?: number;
  loyaltyDiscount?: number;
  discount: number;
  deliveryFee: number;
  total: number;
  adjustments: CheckoutQuoteAdjustmentDto[];
  offerGroups: CheckoutQuoteOfferGroupDto[];
}): void {
  try {
    assertCheckoutFinancialInvariants(quote);
  } catch (error) {
    if (!(error instanceof MoneyArithmeticError)) throw error;
    throw new CheckoutError(
      'CART_INVALID',
      'Não foi possível validar os totais do pedido. Atualize a sacola e tente novamente.',
    );
  }
}

function calculatePercentageDiscount(eligibleBase: number, basisPoints: number): number {
  // Para baixo, como no cupom: a fração de centavo fica com a loja.
  const value = Math.floor((eligibleBase * basisPoints) / 10_000);
  if (!Number.isSafeInteger(value)) {
    throw new CheckoutError('CART_INVALID', 'Não foi possível calcular o desconto informado.');
  }
  return value;
}

/**
 * Desconto automático sobre os itens. A entrega grátis entra em `automaticDiscount`
 * para fechar o total, mas não reduz o valor das mercadorias.
 */
export function merchandiseAutomaticDiscount(quote: {
  automaticDiscount?: number;
  adjustments: readonly { type: string; amount: number }[];
}) {
  const freeDelivery = quote.adjustments
    .filter((adjustment) => adjustment.type === 'FREE_DELIVERY')
    .reduce((total, adjustment) => safeAdd(total, adjustment.amount), 0);
  return Math.max(0, (quote.automaticDiscount ?? 0) - freeDelivery);
}

/**
 * Etapa autorizada do pricing do PDV. A ordem de stacking é:
 * ofertas automáticas -> cupom -> desconto manual -> frete.
 */
export function applyAuthorizedPosManualDiscount(
  quote: ResolvedCheckoutQuote,
  input: PosManualDiscountInput | undefined,
): ResolvedCheckoutQuote {
  if (!input) return quote;

  const eligibleBase = quote.subtotal - merchandiseAutomaticDiscount(quote) - quote.couponDiscount;
  if (!Number.isSafeInteger(eligibleBase) || eligibleBase <= 0) {
    throw new CheckoutError(
      'CART_INVALID',
      'Não há valor de mercadorias elegível para desconto manual.',
      422,
    );
  }
  const amount =
    input.mode === 'FIXED' ? input.value : calculatePercentageDiscount(eligibleBase, input.value);
  if (amount <= 0 || amount > eligibleBase) {
    throw new CheckoutError(
      'CART_INVALID',
      'O desconto manual não pode exceder o valor elegível das mercadorias.',
      422,
    );
  }

  const adjustments: CheckoutQuoteAdjustmentDto[] = [
    ...quote.adjustments,
    {
      type: 'MANUAL_DISCOUNT',
      sourceId: null,
      sourceVersion: null,
      label: 'Desconto manual',
      amount,
    },
  ];
  const discount = safeAdd(quote.discount, amount);
  const total = quote.total - amount;
  assertQuoteFinancialInvariants({
    subtotal: quote.subtotal,
    automaticDiscount: quote.automaticDiscount,
    couponDiscount: quote.couponDiscount,
    manualDiscount: amount,
    loyaltyDiscount: quote.loyaltyDiscount,
    discount,
    deliveryFee: quote.deliveryFee,
    total,
    adjustments,
    offerGroups: quote.offerGroups,
  });
  const quoteFingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        baseQuoteFingerprint: quote.quoteFingerprint,
        manualDiscount: input,
        eligibleBase,
        amount,
        discount,
        total,
      }),
    )
    .digest('hex');

  return {
    ...quote,
    quoteFingerprint,
    adjustments,
    manualDiscount: amount,
    loyaltyDiscount: quote.loyaltyDiscount,
    discount,
    total,
  };
}

type EvaluatedLoyaltyReward = {
  reward: AuthorizedLoyaltyReward;
  amount: number;
  eligible: boolean;
  reason: string | null;
  title: string;
};

function loyaltyRewardTitle(reward: AuthorizedLoyaltyReward) {
  if (reward.rewardType === 'FIXED_DISCOUNT') {
    return `R$ ${((reward.value ?? 0) / 100).toFixed(2).replace('.', ',')} de desconto`;
  }
  if (reward.rewardType === 'PERCENT_DISCOUNT') {
    return `${(reward.percentageBasisPoints ?? 0) / 100}% de desconto`;
  }
  return `${reward.freeProductNameSnapshot ?? 'Produto'} grátis`;
}

function evaluateLoyaltyReward(
  quote: ResolvedCheckoutQuote,
  reward: AuthorizedLoyaltyReward,
  now: Date,
): EvaluatedLoyaltyReward {
  const title = loyaltyRewardTitle(reward);
  if (reward.expiresAt && reward.expiresAt <= now) {
    return { reward, amount: 0, eligible: false, reason: 'Este benefício expirou.', title };
  }
  if (quote.couponDiscount > 0 || quote.coupon) {
    return {
      reward,
      amount: 0,
      eligible: false,
      reason: 'Remova o cupom para usar seu benefício de fidelidade.',
      title,
    };
  }
  if (quote.subtotal < reward.minimumOrderValue) {
    return {
      reward,
      amount: 0,
      eligible: false,
      reason: `Disponível em pedidos de itens a partir de R$ ${(reward.minimumOrderValue / 100).toFixed(2).replace('.', ',')}.`,
      title,
    };
  }
  const eligibleSubtotal = Math.max(0, quote.subtotal - merchandiseAutomaticDiscount(quote));
  let amount = 0;
  let reason: string | null = null;

  if (reward.rewardType === 'FIXED_DISCOUNT') {
    amount = Math.min(reward.value ?? 0, eligibleSubtotal);
  } else if (reward.rewardType === 'PERCENT_DISCOUNT') {
    const basisPoints = reward.percentageBasisPoints ?? 0;
    const calculated = Math.floor(safeMultiply(eligibleSubtotal, basisPoints) / 10_000);
    amount = Math.min(eligibleSubtotal, reward.maximumDiscountValue ?? calculated, calculated);
  } else {
    const line = quote.lines.find((candidate) => candidate.productId === reward.freeProductId);
    if (!line) {
      reason =
        reward.freeProductState === 'SOLD_OUT'
          ? 'Seu benefício continua disponível, mas este produto acabou por enquanto.'
          : reward.freeProductState === 'ARCHIVED'
            ? 'Seu benefício continua guardado. A loja precisa substituir este produto.'
            : `Adicione ${reward.freeProductNameSnapshot ?? 'o produto'} ao pedido para usar.`;
    } else {
      const optionValue = line.options.reduce((total, option) => safeAdd(total, option.price), 0);
      const currentBaseValue = Math.max(0, line.unitPrice - optionValue);
      const automaticLineDiscount = quote.adjustments
        .filter((adjustment) => adjustment.lineId === line.lineId && adjustment.type !== 'LOYALTY')
        .reduce((total, adjustment) => safeAdd(total, adjustment.amount), 0);
      const remainingBaseValue = Math.max(
        0,
        safeMultiply(currentBaseValue, line.quantity) - automaticLineDiscount,
      );
      const effectiveBaseValue = Math.floor(remainingBaseValue / line.quantity);
      amount = Math.min(
        reward.freeProductBaseValue ?? currentBaseValue,
        currentBaseValue,
        effectiveBaseValue,
        eligibleSubtotal,
      );
    }
  }

  if (amount <= 0 && !reason) reason = 'Não há valor de itens elegível para este benefício.';
  return { reward, amount, eligible: amount > 0 && reason === null, reason, title };
}

export function evaluateAuthorizedLoyaltyRewards(
  quote: ResolvedCheckoutQuote,
  rewards: AuthorizedLoyaltyReward[],
  now = new Date(),
) {
  const evaluated = rewards.map((reward) => evaluateLoyaltyReward(quote, reward, now));
  const recommended = [...evaluated]
    .filter((item) => item.eligible)
    .sort(
      (left, right) =>
        right.amount - left.amount ||
        (left.reward.expiresAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
          (right.reward.expiresAt?.getTime() ?? Number.MAX_SAFE_INTEGER) ||
        left.reward.createdAt.getTime() - right.reward.createdAt.getTime() ||
        left.reward.id.localeCompare(right.reward.id),
    )[0];
  const options: CheckoutLoyaltyBenefitDto[] = evaluated.map((item) => ({
    id: item.reward.id,
    type: item.reward.rewardType,
    title: item.title,
    savings: item.amount,
    eligible: item.eligible,
    reason: item.reason,
    expiresAt: item.reward.expiresAt?.toISOString() ?? null,
    freeProductId: item.reward.freeProductId,
    recommended: item.reward.id === recommended?.reward.id,
  }));
  return { evaluated, options, recommendedId: recommended?.reward.id ?? null };
}

/** Aplica um benefício já autenticado. Cupom e fidelidade não acumulam. */
export function applyAuthorizedLoyaltyReward(
  quote: ResolvedCheckoutQuote,
  inputReward: AuthorizedLoyaltyReward | LegacyAuthorizedLoyaltyReward,
  now = new Date(),
): ResolvedCheckoutQuote {
  const reward = normalizeAuthorizedLoyaltyReward(inputReward);
  const evaluated = evaluateLoyaltyReward(quote, reward, now);
  if (!evaluated.eligible) {
    throw new CheckoutError(
      quote.couponDiscount > 0 || quote.coupon ? 'COUPON_INVALID' : 'CART_INVALID',
      evaluated.reason ?? 'Este benefício não está disponível para este pedido.',
      422,
    );
  }
  const amount = evaluated.amount;
  const adjustments: CheckoutQuoteAdjustmentDto[] = [
    ...quote.adjustments,
    {
      type: 'LOYALTY',
      sourceId: reward.id,
      sourceVersion: null,
      label:
        reward.rewardType === 'FREE_PRODUCT'
          ? `Benefício de fidelidade: ${reward.freeProductNameSnapshot}`
          : 'Benefício de fidelidade',
      amount,
      lineId:
        reward.rewardType === 'FREE_PRODUCT'
          ? quote.lines.find((line) => line.productId === reward.freeProductId)?.lineId
          : undefined,
    },
  ];
  const discount = safeAdd(quote.discount, amount);
  const total = quote.total - amount;
  assertQuoteFinancialInvariants({
    subtotal: quote.subtotal,
    automaticDiscount: quote.automaticDiscount,
    couponDiscount: quote.couponDiscount,
    manualDiscount: quote.manualDiscount,
    loyaltyDiscount: amount,
    discount,
    deliveryFee: quote.deliveryFee,
    total,
    adjustments,
    offerGroups: quote.offerGroups,
  });
  const quoteFingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        baseQuoteFingerprint: quote.quoteFingerprint,
        loyaltyRewardId: reward.id,
        rewardType: reward.rewardType,
        loyaltyValue: reward.value,
        percentageBasisPoints: reward.percentageBasisPoints,
        maximumDiscountValue: reward.maximumDiscountValue,
        freeProductId: reward.freeProductId,
        minimumOrderValue: reward.minimumOrderValue,
        amount,
        total,
      }),
    )
    .digest('hex');
  return {
    ...quote,
    quoteFingerprint,
    adjustments,
    loyaltyDiscount: amount,
    discount,
    total,
  };
}

export function attachAuthorizedLoyaltyBenefits(
  quote: ResolvedCheckoutQuote,
  rewards: AuthorizedLoyaltyReward[],
  selectedRewardId?: string,
  now = new Date(),
) {
  const result = evaluateAuthorizedLoyaltyRewards(quote, rewards, now);
  const selected = selectedRewardId
    ? rewards.find((reward) => reward.id === selectedRewardId)
    : undefined;
  if (selectedRewardId && !selected) {
    throw new CheckoutError('CART_INVALID', 'Este benefício não está mais disponível.', 409);
  }
  const priced = selected ? applyAuthorizedLoyaltyReward(quote, selected, now) : quote;
  return {
    ...priced,
    loyaltyBenefits: result.options,
    recommendedLoyaltyRewardId: result.recommendedId,
    appliedLoyaltyRewardId: selected?.id ?? null,
  };
}

const DEFAULT_ESTIMATED_MIN_MINUTES = 30;
const DEFAULT_ESTIMATED_MAX_MINUTES = 50;
const MAX_ESTIMATED_TIME_MINUTES = 1440;
const legacyEstimatedTimePattern =
  /^\s*([1-9]\d{0,3})(?:\s*[-\u2013]\s*([1-9]\d{0,3}))?\s*(?:min(?:uto)?s?)?\s*$/i;

function isSafeEstimatedMinute(value: number) {
  return Number.isSafeInteger(value) && value >= 1 && value <= MAX_ESTIMATED_TIME_MINUTES;
}

function safeEstimatedFallback(fallbackMin: number, fallbackMax: number) {
  const min = isSafeEstimatedMinute(fallbackMin) ? fallbackMin : DEFAULT_ESTIMATED_MIN_MINUTES;
  const max =
    isSafeEstimatedMinute(fallbackMax) && fallbackMax >= min
      ? fallbackMax
      : Math.max(min, DEFAULT_ESTIMATED_MAX_MINUTES);
  return { min, max };
}

function parseEstimatedRange(value: string | null, fallbackMin: number, fallbackMax: number) {
  const fallback = safeEstimatedFallback(fallbackMin, fallbackMax);
  if (!value) return fallback;

  const match = legacyEstimatedTimePattern.exec(value);
  if (!match) return fallback;

  const min = Number(match[1]);
  const max = Number(match[2] ?? match[1]);
  if (!isSafeEstimatedMinute(min) || !isSafeEstimatedMinute(max) || max < min) {
    return fallback;
  }
  return { min, max };
}

function addMinutes(value: Date, minutes: number) {
  return new Date(value.getTime() + Math.max(0, minutes) * 60_000);
}

function quoteFingerprint(input: {
  storeId: string;
  modality: CheckoutQuoteCalculationInput['modality'];
  diningTableReference: string | null;
  postalCode: string | null;
  lines: CheckoutQuoteLineDto[];
  offerGroups: CheckoutQuoteOfferGroupDto[];
  adjustments: CheckoutQuoteAdjustmentDto[];
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  deliveryZoneId: string | null;
  deliveryAddressVersion: string | null;
  couponCode: string | null;
  issues: CheckoutQuoteIssueDto[];
  estimatedMinMinutes: number;
  estimatedMaxMinutes: number;
  scheduledFor?: string;
}) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        ...input,
        lines: input.lines.map((line) => ({
          lineId: line.lineId,
          productId: line.productId,
          productName: line.productName,
          quantity: line.quantity,
          notes: line.notes,
          options: line.options.map((option) => ({
            id: option.id,
            name: option.name,
            price: option.price,
            position: option.position,
            groupId: option.groupId,
            groupName: option.groupName,
            groupPosition: option.groupPosition,
          })),
          unitPrice: line.unitPrice,
          itemTotal: line.itemTotal,
          sourceLineId: line.sourceLineId ?? null,
          offerGroupLineId: line.offerGroupLineId ?? null,
          offerComponentPosition: line.offerComponentPosition ?? null,
        })),
        offerGroups: input.offerGroups,
        adjustments: input.adjustments,
        issues: input.issues
          .map((issue) => ({
            code: issue.code,
            message: issue.message,
            lineId: issue.lineId ?? null,
          }))
          .sort((left, right) =>
            `${left.lineId}:${left.code}`.localeCompare(`${right.lineId}:${right.code}`),
          ),
      }),
    )
    .digest('hex');
}

function issueFromError(error: unknown, lineId: string): CheckoutQuoteIssueDto {
  if (error instanceof DomainError) {
    return { code: 'CART_INVALID', message: error.message, lineId };
  }
  return {
    code: 'CART_INVALID',
    message: 'Não foi possível validar este item. Remova-o e adicione novamente.',
    lineId,
  };
}

type ValidatedProduct = Parameters<typeof validateCartItem>[0];
interface QuotedProduct extends Omit<ValidatedProduct, 'optionGroups'> {
  name: string;
  optionGroups: (Omit<ValidatedProduct['optionGroups'][number], 'options'> & {
    pricingMode: OptionGroupPricingMode;
    options: {
      id: string;
      name: string;
      price: number;
      isAvailable: boolean;
      unavailableUntil: Date | null;
      archivedAt: Date | null;
    }[];
  })[];
}

/**
 * Um adicional escolhido saiu de venda. Diz qual foi e quanto o item custa sem
 * ele: quem decide retirar ou trocar é o cliente.
 */
function missingOptionsIssue(
  product: QuotedProduct,
  item: { lineId: string; productId: string; notes: string; optionIds: string[] },
  now: Date,
  unitsPerLine: number,
): CheckoutQuoteIssueDto | null {
  const chosen = product.optionGroups
    .filter((group) => group.isActive && !group.archivedAt)
    .flatMap((group) =>
      group.options
        .filter((option) => item.optionIds.includes(option.id))
        .map((option) => ({ ...option, groupId: group.id })),
    );
  const missing = chosen.filter((option) => !isOptionOnSale(option, now));
  if (missing.length === 0) return null;

  const missingIds = new Set(missing.map((option) => option.id));
  const optionIds = item.optionIds.filter((id) => !missingIds.has(id));
  const pricingMode = new Map(product.optionGroups.map((group) => [group.id, group.pricingMode]));
  const charge = (options: typeof chosen) =>
    priceSelectedOptions(options, (groupId) => pricingMode.get(groupId) ?? 'SUM').total;
  let savingWithout: number | null = null;
  try {
    validateCartItem(product, { ...item, optionIds });
    savingWithout = safeMultiply(
      charge(chosen) - charge(chosen.filter((option) => !missingIds.has(option.id))),
      unitsPerLine,
    );
  } catch {
    // Sem o adicional, um grupo obrigatório fica incompleto: só trocando.
  }
  const names = new Intl.ListFormat('pt-BR').format(missing.map((option) => option.name));
  const plural = missing.length > 1;
  const reason = missing.every((option) => isOptionOutToday(option, now))
    ? `${plural ? 'acabaram' : 'acabou'} hoje`
    : `não ${plural ? 'estão disponíveis' : 'está disponível'}`;
  return {
    code: 'OPTION_UNAVAILABLE',
    message: `${product.name}: ${names} ${reason}.`,
    missing: {
      options: missing.map(({ id, name }) => ({ id, name })),
      savingWithout,
      canSwap: !isBlockedByStock(product.optionGroups, now),
    },
  };
}

const COUPON_NOT_FOUND_MESSAGE = 'Cupom não encontrado. Confira o código digitado.';

function formatQuoteMoney(cents: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

/**
 * Diz ao cliente por que o cupom não vale, sem expor dados internos.
 * O mínimo do cupom conta o valor dos itens já com as ofertas automáticas.
 */
export function couponRejectionMessage(
  coupon: {
    isActive: boolean;
    startsAt: Date | null;
    expiresAt: Date | null;
    maxUsages: number | null;
    usageCount: number;
    minOrderValue: number | null;
    _count: { reservations: number };
  } | null,
  eligibleBase: number,
  now: Date,
  timeZone: string,
): string | null {
  if (!coupon) return COUPON_NOT_FOUND_MESSAGE;
  if (!coupon.isActive) return 'Este cupom não está mais ativo.';
  if (coupon.expiresAt != null && coupon.expiresAt <= now) return 'Este cupom venceu.';
  if (coupon.startsAt != null && coupon.startsAt > now) {
    const startsAt = new Intl.DateTimeFormat('pt-BR', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(coupon.startsAt);
    return `Este cupom vale a partir de ${startsAt.replace(',', ' às')}.`;
  }
  if (
    coupon.maxUsages != null &&
    coupon.usageCount + coupon._count.reservations >= coupon.maxUsages
  ) {
    return 'Este cupom esgotou.';
  }
  if (coupon.minOrderValue != null && eligibleBase < coupon.minOrderValue) {
    return `Faltam ${formatQuoteMoney(coupon.minOrderValue - eligibleBase)} em itens para usar este cupom (o mínimo conta os itens já com promoções).`;
  }
  return null;
}

export async function calculateCheckoutQuote(
  storeSlug: string,
  input: CheckoutQuoteCalculationInput,
  options: {
    client?: QuoteClient;
    now?: Date;
    savedAddress?: ResolvedSavedCheckoutAddress | null;
    diningTable?: ResolvedDiningTableQuoteContext | null;
    channel?: 'STOREFRONT' | 'POS';
    /** Server-resolved, never read from the submitted cart. */
    verifiedOfferIdentityId?: string | null;
    /**
     * Exige o CEP de um endereço digitado na entrega. Sem ele, o cliente poderia
     * escolher a região de taxa mais barata; o CEP prova que o endereço é dela.
     * Ligado na criação do pedido do cardápio; a cotação parcial não exige.
     */
    requireDeliveryPostalCode?: boolean;
    /** Troca a consulta de coordenadas do CEP (testes). */
    geocodePostalCode?: (
      postalCode: string,
      options: { client: PostalCodeGeocodingClient },
    ) => Promise<Coordinates | null>;
  } = {},
): Promise<ResolvedCheckoutQuote | null> {
  const client = options.client ?? getDb();
  const now = options.now ?? new Date();
  const store = await client.store.findUnique({
    where: { slug: storeSlug },
    select: {
      id: true,
      tenantId: true,
      slug: true,
      timeZone: true,
      address: {
        select: { city: true, state: true, zipCode: true, latitude: true, longitude: true },
      },
      settings: {
        select: {
          minOrderValue: true,
          estimatedTimeMinMinutes: true,
          estimatedTimeMaxMinutes: true,
          deliveryEnabled: true,
          pickupEnabled: true,
          deliveryFeeMode: true,
          deliveryFixedFee: true,
          deliveryBaseFee: true,
          deliveryFeePerKm: true,
          deliveryMaxDistanceMeters: true,
        },
      },
      entitlement: {
        select: {
          dineInQrEnabled: true,
          combosPromotionsEnabled: true,
          consumerIdentityEnabled: true,
        },
      },
    },
  });
  if (!store) return null;

  const issues: CheckoutQuoteIssueDto[] = [];
  const requestedScheduledFor =
    input.modality !== 'DINE_IN' && options.channel !== 'POS' && input.scheduledFor
      ? new Date(input.scheduledFor)
      : null;
  const scheduling = requestedScheduledFor
    ? await getStoreSchedulingStateForTenant(store.tenantId, store.id, { now, client })
    : null;
  const availability =
    scheduling?.availability ??
    (await getEffectiveStoreAvailabilityForTenant(store.tenantId, store.id, {
      now,
      client,
    }));
  const posMayOperateWhilePublicStoreIsClosed =
    options.channel === 'POS' &&
    (availability.state === 'CLOSED_BY_SCHEDULE' || availability.state === 'MANUALLY_CLOSED');
  let scheduledSlot: ScheduledOrderSlot | null = null;
  if (scheduling && requestedScheduledFor) {
    const validation = validateScheduledOrderSlot({
      calendar: scheduling.calendar,
      availability,
      settings: scheduling.settings,
      requestedStartsAt: requestedScheduledFor,
      now,
    });
    const slotStillOpen =
      validation.ok &&
      scheduling.slots.some(
        (slot) => slot.startsAt.getTime() === validation.slot.startsAt.getTime(),
      );
    if (validation.ok && !slotStillOpen) {
      issues.push({
        code: 'SCHEDULE_UNAVAILABLE',
        message: 'Este horário acabou de lotar. Escolha outro horário.',
      });
    } else if (validation.ok) {
      scheduledSlot = validation.slot;
    } else if (validation.reason === 'SCHEDULING_UNAVAILABLE' && !availability.acceptingOrders) {
      issues.push({ code: 'STORE_UNAVAILABLE', message: availability.reason });
    } else {
      issues.push({ code: 'SCHEDULE_UNAVAILABLE', message: validation.message });
    }
  } else if (!availability.acceptingOrders && !posMayOperateWhilePublicStoreIsClosed) {
    issues.push({ code: 'STORE_UNAVAILABLE', message: availability.reason });
  }

  if (!store.settings) {
    issues.push({
      code: 'STORE_UNAVAILABLE',
      message: 'A loja ainda não configurou as opções de pedido.',
    });
  } else if (input.modality === 'DELIVERY' && !store.settings.deliveryEnabled) {
    issues.push({
      code: 'STORE_UNAVAILABLE',
      message: 'A entrega não está disponível nesta loja.',
    });
  } else if (input.modality === 'PICKUP' && !store.settings.pickupEnabled) {
    issues.push({
      code: 'STORE_UNAVAILABLE',
      message: 'A retirada não está disponível nesta loja.',
    });
  } else if (input.modality === 'DINE_IN') {
    const table = options.diningTable;
    if (!store.entitlement?.dineInQrEnabled) {
      issues.push({
        code: 'STORE_UNAVAILABLE',
        message: 'Os pedidos pelo QR Code estão indisponíveis nesta loja.',
      });
    } else if (
      !table ||
      !table.isActive ||
      table.tenantId !== store.tenantId ||
      table.storeId !== store.id
    ) {
      issues.push({
        code: 'STORE_UNAVAILABLE',
        message: 'Este QR Code não está disponível. Peça ajuda à equipe.',
      });
    }
  }

  const productInputs = input.items.filter((item) => item.kind !== 'COMBO');
  const comboInputs = input.items.filter((item) => item.kind === 'COMBO');
  const comboIds = [...new Set(comboInputs.map((item) => item.comboId))];
  const combos =
    store.entitlement?.combosPromotionsEnabled && comboIds.length > 0
      ? await client.storeCombo.findMany({
          where: {
            id: { in: comboIds },
            tenantId: store.tenantId,
            storeId: store.id,
            archivedAt: null,
          },
          select: {
            id: true,
            name: true,
            specialPrice: true,
            isActive: true,
            version: true,
            startsOn: true,
            endsOnExclusive: true,
            weekdays: true,
            startMinute: true,
            endMinuteExclusive: true,
            items: {
              orderBy: [{ position: 'asc' }, { id: 'asc' }],
              select: { id: true, productId: true, quantity: true, position: true },
            },
          },
        })
      : [];
  const comboMap = new Map(combos.map((combo) => [combo.id, combo]));
  const flexibleCombos =
    store.entitlement?.combosPromotionsEnabled && comboIds.length > 0
      ? await client.storeOffer.findMany({
          where: {
            id: { in: comboIds },
            tenantId: store.tenantId,
            storeId: store.id,
            kind: { in: ['COMBO_FIXED', 'COMBO_FLEXIBLE'] },
          },
          select: {
            id: true,
            name: true,
            kind: true,
            archivedAt: true,
            maxApplicationsPerOrder: true,
            maxTotalUses: true,
            maxUsesPerCustomer: true,
            isActive: true,
            version: true,
            modalities: true,
            startsOn: true,
            endsOnExclusive: true,
            weekdays: true,
            startMinute: true,
            endMinuteExclusive: true,
            combo: {
              select: {
                fixedPrice: true,
                groups: {
                  orderBy: [{ position: 'asc' }, { id: 'asc' }],
                  select: {
                    id: true,
                    quantity: true,
                    position: true,
                    choices: {
                      select: { id: true, productId: true, priceDelta: true },
                    },
                  },
                },
              },
            },
          },
        })
      : [];
  const flexibleComboMap = new Map(flexibleCombos.map((combo) => [combo.id, combo]));
  let expandedUnits = 0;
  for (const item of input.items) {
    if (item.kind !== 'COMBO') {
      expandedUnits = safeAdd(expandedUnits, item.quantity);
      continue;
    }
    const combo = comboMap.get(item.comboId);
    const flexibleCombo = flexibleComboMap.get(item.comboId);
    if (!combo && !flexibleCombo?.combo) continue;
    const unitsPerCombo = flexibleCombo?.combo
      ? flexibleCombo.combo.groups.reduce((total, group) => safeAdd(total, group.quantity), 0)
      : (combo?.items.reduce((total, component) => safeAdd(total, component.quantity), 0) ?? 0);
    expandedUnits = safeAdd(expandedUnits, safeMultiply(unitsPerCombo, item.quantity));
  }
  if (expandedUnits > MAX_CHECKOUT_TOTAL_UNITS) {
    console.warn('[CHECKOUT_EXPANDED_UNIT_LIMIT]', {
      storeId: store.id,
      expandedUnits,
      limit: MAX_CHECKOUT_TOTAL_UNITS,
    });
    issues.push({
      code: 'CART_INVALID',
      message: `O pedido deve ter no máximo ${MAX_CHECKOUT_TOTAL_UNITS} unidades após expandir os combos.`,
    });
  }
  const productIds = [
    ...new Set([
      ...productInputs.map((item) => item.productId),
      ...combos.flatMap((combo) => combo.items.map((item) => item.productId)),
      ...flexibleCombos.flatMap(
        (offer) =>
          offer.combo?.groups.flatMap((group) => group.choices.map((choice) => choice.productId)) ??
          [],
      ),
    ]),
  ];
  const products = await client.product.findMany({
    where: {
      id: { in: productIds },
      tenantId: store.tenantId,
      storeId: store.id,
      archivedAt: null,
    },
    select: {
      id: true,
      name: true,
      basePrice: true,
      imageUrl: true,
      imageAssetId: true,
      allowNotes: true,
      isAvailable: true,
      isSoldOut: true,
      archivedAt: true,
      category: {
        select: {
          isActive: true,
          archivedAt: true,
          availableWeekdays: true,
          availableStartMinute: true,
          availableEndMinuteExclusive: true,
        },
      },
      optionGroups: {
        where: { archivedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          title: true,
          sortOrder: true,
          isRequired: true,
          isMultiple: true,
          minSelections: true,
          maxSelections: true,
          pricingMode: true,
          kind: true,
          isActive: true,
          archivedAt: true,
          options: {
            where: { archivedAt: null },
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              name: true,
              price: true,
              sortOrder: true,
              isAvailable: true,
              unavailableUntil: true,
              archivedAt: true,
              maxFlavors: true,
              sizePrices: { select: { sizeOptionId: true, price: true } },
            },
          },
        },
      },
    },
  });
  const productMap = new Map(products.map((product) => [product.id, product]));
  const canonicalOfferCandidates = store.entitlement?.combosPromotionsEnabled
    ? await client.storeOffer.findMany({
        where: {
          tenantId: store.tenantId,
          storeId: store.id,
          kind: {
            in: [
              'PRODUCT_FIXED_PRICE',
              'QUANTITY_FIXED_PRICE',
              'BOGO',
              'CART_FIXED_DISCOUNT',
              'FREE_DELIVERY',
            ],
          },
        },
        select: {
          id: true,
          kind: true,
          isActive: true,
          archivedAt: true,
          modalities: true,
          name: true,
          version: true,
          startsOn: true,
          endsOnExclusive: true,
          weekdays: true,
          startMinute: true,
          endMinuteExclusive: true,
          maxApplicationsPerOrder: true,
          maxTotalUses: true,
          maxUsesPerCustomer: true,
          productPrice: { select: { productId: true, fixedPrice: true } },
          quantityPrice: {
            select: { productId: true, requiredQuantity: true, groupFixedPrice: true },
          },
          bogo: { select: { productId: true, buyQuantity: true, getQuantity: true } },
          cartDiscount: {
            select: { discountType: true, value: true, minSubtotal: true, maxDiscount: true },
          },
          freeDelivery: { select: { minSubtotal: true } },
        },
        orderBy: [{ id: 'asc' }],
      })
    : [];
  // Retain inactive/ineligible IDs so stale legacy mirrors cannot revive an offer.
  const canonicalOfferIds = new Set(canonicalOfferCandidates.map((offer) => offer.id));
  const requestedProductIds = new Set(productInputs.map((item) => item.productId));
  const scheduledCanonicalOffers = canonicalOfferCandidates.filter((offer) => {
    const productId =
      offer.productPrice?.productId ?? offer.quantityPrice?.productId ?? offer.bogo?.productId;
    return (
      offer.isActive !== false &&
      !offer.archivedAt &&
      (!offer.modalities?.length || offer.modalities.includes(input.modality)) &&
      (!productId || requestedProductIds.has(productId)) &&
      (!offer.freeDelivery || input.modality === 'DELIVERY') &&
      isOfferScheduleActive(offer, store.timeZone, now)
    );
  });
  const deniedOfferUsage = await getOfferUsageEligibility(
    client,
    { tenantId: store.tenantId, storeId: store.id },
    [
      ...scheduledCanonicalOffers,
      ...flexibleCombos.filter(
        (offer) =>
          offer.isActive &&
          !offer.archivedAt &&
          (!offer.modalities.length || offer.modalities.includes(input.modality)) &&
          isOfferScheduleActive(offer, store.timeZone, now),
      ),
    ],
    store.entitlement?.consumerIdentityEnabled ? (options.verifiedOfferIdentityId ?? null) : null,
  );
  const activeCanonicalOffers = scheduledCanonicalOffers.filter(
    (offer) => !deniedOfferUsage.has(offer.id),
  );
  if (!store.entitlement?.consumerIdentityEnabled)
    for (const notice of deniedOfferUsage.values()) {
      if (notice.code === 'IDENTITY_REQUIRED') {
        notice.code = 'IDENTITY_UNAVAILABLE';
        notice.message =
          'Esta oferta depende de confirmação de acesso, que ainda não está disponível nesta loja.';
      }
    }
  const promotionCandidates =
    store.entitlement?.combosPromotionsEnabled && productInputs.length > 0
      ? await client.storeProductPromotion.findMany({
          where: {
            tenantId: store.tenantId,
            storeId: store.id,
            productId: { in: productInputs.map((item) => item.productId) },
            isActive: true,
            archivedAt: null,
          },
          select: {
            id: true,
            productId: true,
            promotionalPrice: true,
            version: true,
            startsOn: true,
            endsOnExclusive: true,
            weekdays: true,
            startMinute: true,
            endMinuteExclusive: true,
          },
        })
      : [];
  const activePromotionByProduct = new Map<string, (typeof promotionCandidates)[number]>();
  const conflictingPromotionProducts = new Set<string>();
  for (const promotion of promotionCandidates) {
    if (canonicalOfferIds.has(promotion.id)) continue;
    if (!isOfferScheduleActive(promotion, store.timeZone, now)) continue;
    if (activePromotionByProduct.has(promotion.productId)) {
      conflictingPromotionProducts.add(promotion.productId);
      activePromotionByProduct.delete(promotion.productId);
      continue;
    }
    if (!conflictingPromotionProducts.has(promotion.productId)) {
      activePromotionByProduct.set(promotion.productId, promotion);
    }
  }
  if (conflictingPromotionProducts.size > 0) {
    console.error('[OFFER_CONFLICT_LEGACY_PRODUCT]', {
      storeId: store.id,
      productIds: [...conflictingPromotionProducts].sort(),
    });
    // Não trava a venda: as promoções em conflito ficam de fora e o cliente paga o preço normal.
  }
  const canonicalItemOfferByProduct = new Map<string, (typeof activeCanonicalOffers)[number]>();
  const conflictingCanonicalProducts = new Set<string>();
  const cartOffers: (typeof activeCanonicalOffers)[number][] = [];
  const freeDeliveryOffers: (typeof activeCanonicalOffers)[number][] = [];
  for (const offer of activeCanonicalOffers) {
    const productId =
      offer.productPrice?.productId ??
      offer.quantityPrice?.productId ??
      offer.bogo?.productId ??
      null;
    if (productId) {
      if (activePromotionByProduct.has(productId) || conflictingPromotionProducts.has(productId)) {
        activePromotionByProduct.delete(productId);
        conflictingCanonicalProducts.add(productId);
      }
      if (canonicalItemOfferByProduct.has(productId)) {
        canonicalItemOfferByProduct.delete(productId);
        conflictingCanonicalProducts.add(productId);
      } else if (!conflictingCanonicalProducts.has(productId)) {
        canonicalItemOfferByProduct.set(productId, offer);
      }
    } else if (offer.cartDiscount) {
      cartOffers.push(offer);
    } else if (offer.freeDelivery) {
      freeDeliveryOffers.push(offer);
    }
  }
  if (
    conflictingCanonicalProducts.size > 0 ||
    cartOffers.length > 1 ||
    freeDeliveryOffers.length > 1
  ) {
    console.error('[OFFER_CONFLICT_CANONICAL]', {
      storeId: store.id,
      productIds: [...conflictingCanonicalProducts].sort(),
      cartOfferIds: cartOffers.map((offer) => offer.id),
      freeDeliveryOfferIds: freeDeliveryOffers.map((offer) => offer.id),
    });
    // Não trava a venda: nenhuma oferta em conflito é aplicada (os mapas acima já as retiram).
  }
  const semanticLines = new Set<string>();
  const lines: CheckoutQuoteLineDto[] = [];
  const offerGroups: CheckoutQuoteOfferGroupDto[] = [];
  const adjustments: CheckoutQuoteAdjustmentDto[] = [];
  let subtotal = 0;
  let automaticDiscount = 0;

  // Funções internas não herdam o estreitamento de `store`.
  const storeTimeZone = store.timeZone;
  function resolveProductLine(
    storedProduct: (typeof products)[number] | undefined,
    item: {
      lineId: string;
      productId: string;
      quantity: number;
      notes: string;
      optionIds: string[];
    },
    offerMetadata: Pick<
      CheckoutQuoteLineDto,
      'sourceLineId' | 'offerGroupLineId' | 'offerComponentPosition'
    > = {},
    reportedLineId = item.lineId,
    unitsPerLine = 1,
  ): CheckoutQuoteLineDto | null {
    // O tamanho da pizza ajusta o preço e o limite dos sabores antes de validar.
    const product = storedProduct && {
      ...storedProduct,
      optionGroups: applySelectedPizzaSize(storedProduct.optionGroups, item.optionIds),
    };
    if (
      !product ||
      !product.category.isActive ||
      product.category.archivedAt ||
      !product.isAvailable ||
      product.isSoldOut
    ) {
      issues.push({
        code: 'PRODUCT_UNAVAILABLE',
        message: product
          ? `${product.name} não está disponível no momento.`
          : 'Um produto da sacola não está mais disponível.',
        lineId: reportedLineId,
      });
      return null;
    }
    // Categoria com horário (ex.: café da manhã): vale a hora do pedido, ou a
    // do agendamento. O balcão vende livremente.
    if (
      options.channel !== 'POS' &&
      !isCategoryAvailableAt(product.category, storeTimeZone, scheduledSlot?.startsAt ?? now)
    ) {
      const window = describeCategorySchedule(product.category);
      issues.push({
        code: 'PRODUCT_UNAVAILABLE',
        message: window
          ? `${product.name} só é vendido em: ${window}.`
          : `${product.name} não está disponível neste horário.`,
        lineId: reportedLineId,
      });
      return null;
    }

    const missing = missingOptionsIssue(product, item, now, unitsPerLine);
    if (missing) {
      issues.push({ ...missing, lineId: reportedLineId });
      return null;
    }
    try {
      validateCartItem(product, item);
    } catch (error) {
      issues.push(issueFromError(error, reportedLineId));
      return null;
    }

    const optionMap = new Map(
      product.optionGroups
        .filter((group) => group.isActive && !group.archivedAt)
        .flatMap((group) =>
          group.options
            .filter((option) => isOptionOnSale(option, now))
            .map(
              (option) =>
                [
                  option.id,
                  {
                    ...option,
                    groupId: group.id,
                    groupName: group.title,
                    groupPosition: group.sortOrder,
                  },
                ] as const,
            ),
        ),
    );
    const resolvedOptions = item.optionIds
      .map((optionId) => optionMap.get(optionId)!)
      .sort(
        (left, right) =>
          left.groupPosition - right.groupPosition ||
          left.groupId.localeCompare(right.groupId) ||
          left.sortOrder - right.sortOrder ||
          left.id.localeCompare(right.id),
      );
    const pricingModes = new Map(
      product.optionGroups.map((group) => [group.id, group.pricingMode] as const),
    );
    const effectiveOptionPrices = priceSelectedOptions(
      resolvedOptions,
      (groupId) => pricingModes.get(groupId) ?? 'SUM',
    ).prices;
    const optionsTotal = effectiveOptionPrices.reduce((sum, price) => safeAdd(sum, price), 0);
    const unitPrice = safeAdd(product.basePrice, optionsTotal);
    const itemTotal = safeMultiply(unitPrice, item.quantity);
    return {
      lineId: item.lineId,
      ...offerMetadata,
      productId: product.id,
      productName: product.name,
      imageUrl: product.imageAssetId ? storeAssetUrl(product.imageAssetId, 192) : product.imageUrl,
      imageAssetId: product.imageAssetId,
      quantity: item.quantity,
      notes: product.allowNotes ? item.notes : '',
      options: resolvedOptions.map((option, position) => ({
        id: option.id,
        name: option.name,
        price: effectiveOptionPrices[position],
        position,
        groupId: option.groupId,
        groupName: option.groupName,
        groupPosition: option.groupPosition,
      })),
      unitPrice,
      itemTotal,
    };
  }

  for (const item of input.items) {
    if (item.kind !== 'COMBO') {
      const product = productMap.get(item.productId);
      const semanticFingerprint = JSON.stringify({
        productId: item.productId,
        optionIds: [...item.optionIds].sort(),
        notes: item.notes,
      });
      if (semanticLines.has(semanticFingerprint)) {
        issues.push({
          code: 'CART_INVALID',
          message: `${product?.name ?? 'Este produto'} aparece em linhas repetidas. Una as quantidades para continuar.`,
          lineId: item.lineId,
        });
        continue;
      }
      semanticLines.add(semanticFingerprint);
      const line = resolveProductLine(product, item);
      if (!line) continue;
      lines.push(line);
      subtotal = safeAdd(subtotal, line.itemTotal);

      const promotion = activePromotionByProduct.get(item.productId);
      if (promotion && product && promotion.promotionalPrice < product.basePrice) {
        const amount = safeMultiply(product.basePrice - promotion.promotionalPrice, item.quantity);
        automaticDiscount = safeAdd(automaticDiscount, amount);
        adjustments.push({
          type: 'PRODUCT_PROMOTION',
          sourceId: promotion.id,
          sourceVersion: promotion.version,
          label: `Promoção: ${product.name}`,
          amount,
          lineId: line.lineId,
        });
      }
      continue;
    }

    const legacyCombo = comboMap.get(item.comboId);
    const canonicalCombo = flexibleComboMap.get(item.comboId);
    const deniedCombo = deniedOfferUsage.get(item.comboId);
    if (deniedCombo) {
      issues.push({
        code: 'OFFER_UNAVAILABLE',
        lineId: item.lineId,
        message: `${deniedCombo.name}: ${deniedCombo.message} Você também pode remover o combo e comprar os produtos separadamente.`,
      });
      continue;
    }
    const combo = canonicalCombo
      ? {
          ...canonicalCombo,
          specialPrice: canonicalCombo.combo?.fixedPrice ?? 0,
          groups:
            canonicalCombo.combo?.groups.map((group) => ({
              ...group,
              choices: group.choices.map((choice) => ({
                ...choice,
                id: canonicalCombo.kind === 'COMBO_FIXED' ? group.id : choice.id,
              })),
            })) ?? [],
        }
      : legacyCombo
        ? {
            ...legacyCombo,
            archivedAt: null,
            modalities: [] as string[],
            maxApplicationsPerOrder: 99,
            groups: legacyCombo.items.map((component) => ({
              id: component.id,
              quantity: component.quantity,
              position: component.position,
              choices: [{ id: component.id, productId: component.productId, priceDelta: 0 }],
            })),
          }
        : null;
    if (
      !combo ||
      !combo.isActive ||
      combo.archivedAt ||
      (combo.modalities.length > 0 && !combo.modalities.includes(input.modality)) ||
      !isOfferScheduleActive(combo, store.timeZone, now)
    ) {
      issues.push({
        code: 'OFFER_UNAVAILABLE',
        lineId: item.lineId,
        message: combo
          ? `${combo.name} não está disponível para este pedido.`
          : 'Um combo da sacola não está mais disponível.',
      });
      continue;
    }
    const requestedQuantity = comboInputs
      .filter((candidate) => candidate.comboId === item.comboId)
      .reduce((sum, candidate) => sum + candidate.quantity, 0);
    if (requestedQuantity > (combo.maxApplicationsPerOrder ?? 99)) {
      issues.push({
        code: 'OFFER_UNAVAILABLE',
        lineId: item.lineId,
        message: `${combo.name}: limite de ${combo.maxApplicationsPerOrder} combos por pedido. Reduza a quantidade para continuar.`,
      });
      continue;
    }
    const selection = resolveComboSelection(combo.groups, item.components, item.intentVersion);
    if (!selection) {
      issues.push({
        code: 'OFFER_UNAVAILABLE',
        lineId: item.lineId,
        message: `${combo.name} mudou. Revise as opções do combo para continuar.`,
      });
      continue;
    }
    const groupLines: CheckoutQuoteLineDto[] = [];
    let regularBaseAmount = 0;
    let choicesDelta = 0;
    for (const component of selection) {
      const product = productMap.get(component.productId);
      const quantity = safeMultiply(component.quantity, item.quantity);
      const line = resolveProductLine(
        product,
        {
          lineId: `${item.lineId}:${component.id}`,
          productId: component.productId,
          quantity,
          notes: component.notes,
          optionIds: component.optionIds,
        },
        {
          sourceLineId: item.lineId,
          offerGroupLineId: item.lineId,
          offerComponentPosition: component.position,
        },
        item.lineId,
        component.quantity,
      );
      if (!line || !product) continue;
      groupLines.push(line);
      regularBaseAmount = safeAdd(regularBaseAmount, safeMultiply(product.basePrice, quantity));
      choicesDelta = safeAdd(choicesDelta, safeMultiply(component.priceDelta, component.quantity));
    }
    if (groupLines.length !== selection.length) continue;
    const offerBaseAmount = safeMultiply(safeAdd(combo.specialPrice, choicesDelta), item.quantity);
    if (regularBaseAmount <= offerBaseAmount) {
      issues.push({
        code: 'OFFER_UNAVAILABLE',
        lineId: item.lineId,
        message: `${combo.name} está sendo atualizado e perdeu a economia.`,
      });
      continue;
    }
    const discountAmount = regularBaseAmount - offerBaseAmount;
    lines.push(...groupLines);
    offerGroups.push({
      lineId: item.lineId,
      comboId: combo.id,
      comboVersion: combo.version,
      name: combo.name,
      quantity: item.quantity,
      regularBaseAmount,
      offerBaseAmount,
      discountAmount,
      components: selection.map((component) => ({
        lineId: `${item.lineId}:${component.id}`,
        comboItemId: component.comboItemId,
        position: component.position,
      })),
    });
    for (const line of groupLines) subtotal = safeAdd(subtotal, line.itemTotal);
    automaticDiscount = safeAdd(automaticDiscount, discountAmount);
    adjustments.push({
      type: 'COMBO',
      sourceId: combo.id,
      sourceVersion: combo.version,
      label: `Combo: ${combo.name}`,
      amount: discountAmount,
      applicationCount: item.quantity,
      offerGroupLineId: item.lineId,
    });
  }

  for (const [productId, offer] of canonicalItemOfferByProduct) {
    const product = productMap.get(productId);
    if (!product) continue;
    const productLines = lines.filter(
      (line) => line.productId === productId && !line.offerGroupLineId,
    );
    const quantity = productLines.reduce((sum, line) => sum + line.quantity, 0);
    const discount = calculateItemOfferDiscount(offer, product.basePrice, quantity);
    if (discount.amount <= 0) continue;
    automaticDiscount = safeAdd(automaticDiscount, discount.amount);
    const allocations = allocateOfferDiscount(discount.amount, productLines).filter(
      (allocation) => allocation.amount > 0,
    );
    for (const [index, allocation] of allocations.entries()) {
      adjustments.push({
        type: discount.type,
        sourceId: offer.id,
        sourceVersion: offer.version,
        label: offer.name,
        amount: allocation.amount,
        lineId: allocation.lineId,
        applicationCount: index === 0 ? discount.applications : 0,
      });
    }
  }

  let deliveryFee = 0;
  let deliveryZoneId: string | null = null;
  let deliveryZoneName: string | null = null;
  let deliveryDistanceMeters: number | null = null;
  const deliveryFeeMode = store.settings?.deliveryFeeMode ?? 'ZONES';
  let zoneMinOrderValue = 0;
  let estimatedMinMinutes = store.settings?.estimatedTimeMinMinutes ?? 30;
  let estimatedMaxMinutes = store.settings?.estimatedTimeMaxMinutes ?? 50;
  const savedAddress = options.savedAddress ?? null;
  const savedAddressPostalCodeDigits = savedAddress?.zipCode?.replace(/\D/g, '') || null;
  const savedAddressPostalCode =
    savedAddressPostalCodeDigits && /^\d{8}$/.test(savedAddressPostalCodeDigits)
      ? savedAddressPostalCodeDigits
      : null;
  const standardInput = input.modality === 'DINE_IN' ? null : input;
  const manualAddressPostalCode = standardInput?.deliveryAddress?.postalCode ?? null;
  const effectivePostalCode =
    savedAddressPostalCode ?? manualAddressPostalCode ?? standardInput?.deliveryPostalCode ?? null;
  const deliveryAddressVersion = savedAddress
    ? `${savedAddress.addressFingerprint}:${savedAddress.updatedAt.toISOString()}`
    : null;

  if (input.modality === 'DELIVERY') {
    if (!store.address) {
      issues.push({
        code: 'STORE_UNAVAILABLE',
        message: 'A loja ainda não configurou a cidade atendida para entrega.',
      });
    }
    if (input.savedAddressReference && !savedAddress) {
      issues.push({
        code: 'SAVED_ADDRESS_UNAVAILABLE',
        message: 'Este endereço não está mais disponível. Informe um novo endereço para continuar.',
      });
    }
    if (savedAddress?.zipCode && !savedAddressPostalCode) {
      issues.push({
        code: 'SAVED_ADDRESS_UNAVAILABLE',
        message: 'Este endereço não está mais disponível. Informe um novo endereço para continuar.',
      });
    }

    if (
      savedAddress &&
      store.address &&
      (savedAddress.city.localeCompare(store.address.city, 'pt-BR', { sensitivity: 'base' }) !==
        0 ||
        savedAddress.state.toUpperCase() !== store.address.state.toUpperCase())
    ) {
      issues.push({
        code: 'OUTSIDE_DELIVERY_AREA',
        message: 'Este endereço não pertence à cidade atendida por esta loja.',
      });
    }

    if (deliveryFeeMode === 'FIXED') {
      deliveryFee = store.settings?.deliveryFixedFee ?? 0;
      deliveryZoneName = 'Taxa fixa';
    } else if (deliveryFeeMode === 'DISTANCE') {
      const distance = await resolveDistanceDelivery({
        client,
        storeAddress: store.address,
        postalCode: effectivePostalCode,
        maxDistanceMeters: store.settings?.deliveryMaxDistanceMeters ?? null,
        geocode: options.geocodePostalCode ?? getPostalCodeCoordinates,
      });
      if ('issue' in distance) {
        issues.push(distance.issue);
      } else {
        deliveryDistanceMeters = distance.meters;
        deliveryFee = distanceDeliveryFee({
          meters: distance.meters,
          baseFee: store.settings?.deliveryBaseFee ?? 0,
          feePerKm: store.settings?.deliveryFeePerKm ?? 0,
        });
        deliveryZoneName = formatKilometers(distance.meters);
      }
    } else {
      if (
        savedAddress?.mappedDeliveryZoneId &&
        input.deliveryZoneId &&
        input.deliveryZoneId !== savedAddress.mappedDeliveryZoneId
      ) {
        issues.push({
          code: 'SAVED_ADDRESS_UNAVAILABLE',
          message:
            'Este endereço não está mais disponível. Informe um novo endereço para continuar.',
        });
      }

      const requestedZoneId = savedAddress?.mappedDeliveryZoneId ?? input.deliveryZoneId ?? null;
      let zone:
        | {
            id: string;
            name: string;
            fee: number;
            minOrderValue: number | null;
            estimatedTime: string | null;
          }
        | undefined;

      if (requestedZoneId) {
        const selectedZone = await client.deliveryZone.findFirst({
          where: {
            id: requestedZoneId,
            tenantId: store.tenantId,
            storeId: store.id,
            isActive: true,
            postalRanges: { some: { isActive: true } },
          },
          select: {
            id: true,
            name: true,
            fee: true,
            minOrderValue: true,
            estimatedTime: true,
          },
        });
        if (!selectedZone) {
          issues.push({
            code: 'OUTSIDE_DELIVERY_AREA',
            message: 'A região escolhida não está disponível para entrega.',
          });
        } else if (options.requireDeliveryPostalCode && !savedAddress && !effectivePostalCode) {
          issues.push({
            code: 'DELIVERY_ZONE_REQUIRED',
            message: 'Informe o CEP do endereço de entrega.',
          });
        } else {
          const matchingPostalRange = effectivePostalCode
            ? await client.deliveryZonePostalRange.count({
                where: {
                  deliveryZoneId: selectedZone.id,
                  tenantId: store.tenantId,
                  storeId: store.id,
                  isActive: true,
                  postalCodeStart: { lte: effectivePostalCode },
                  postalCodeEnd: { gte: effectivePostalCode },
                },
              })
            : 1;
          if (matchingPostalRange === 0) {
            issues.push({
              code: 'OUTSIDE_DELIVERY_AREA',
              message: 'O CEP informado não pertence à região escolhida.',
            });
          } else {
            zone = selectedZone;
          }
        }
      } else if (effectivePostalCode) {
        const matchingZones = await client.deliveryZone.findMany({
          where: {
            tenantId: store.tenantId,
            storeId: store.id,
            isActive: true,
            postalRanges: {
              some: {
                isActive: true,
                postalCodeStart: { lte: effectivePostalCode },
                postalCodeEnd: { gte: effectivePostalCode },
              },
            },
          },
          select: {
            id: true,
            name: true,
            fee: true,
            minOrderValue: true,
            estimatedTime: true,
          },
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          take: 2,
        });
        if (matchingZones.length === 1) {
          zone = matchingZones[0];
        } else {
          issues.push({
            code: matchingZones.length === 0 ? 'OUTSIDE_DELIVERY_AREA' : 'CART_INVALID',
            message:
              matchingZones.length === 0
                ? 'Este CEP ainda não está na área de entrega da loja.'
                : 'A cobertura de entrega está em atualização. Escolha retirada ou tente mais tarde.',
          });
        }
      } else {
        issues.push({
          code: 'DELIVERY_ZONE_REQUIRED',
          message: 'Escolha uma região atendida para calcular a entrega.',
        });
      }

      if (zone) {
        deliveryZoneId = zone.id;
        deliveryZoneName = zone.name;
        deliveryFee = zone.fee;
        zoneMinOrderValue = zone.minOrderValue ?? 0;
        const estimated = parseEstimatedRange(
          zone.estimatedTime,
          estimatedMinMinutes,
          estimatedMaxMinutes,
        );
        estimatedMinMinutes = estimated.min;
        estimatedMaxMinutes = estimated.max;
      }
    }
  }

  const itemNetBeforeCart = subtotal - automaticDiscount;
  const cartOffer = cartOffers.length === 1 ? cartOffers[0] : null;
  if (cartOffer?.cartDiscount && itemNetBeforeCart >= cartOffer.cartDiscount.minSubtotal) {
    const calculated =
      cartOffer.cartDiscount.discountType === 'PERCENTAGE'
        ? Math.floor(safeMultiply(itemNetBeforeCart, cartOffer.cartDiscount.value) / 100)
        : cartOffer.cartDiscount.value;
    const cartDiscount = Math.min(
      itemNetBeforeCart,
      cartOffer.cartDiscount.maxDiscount ?? calculated,
      calculated,
    );
    if (cartDiscount > 0) {
      automaticDiscount = safeAdd(automaticDiscount, cartDiscount);
      adjustments.push({
        type: 'CART_DISCOUNT',
        applicationCount: 1,
        sourceId: cartOffer.id,
        sourceVersion: cartOffer.version,
        label: cartOffer.name,
        amount: cartDiscount,
      });
    }
  }
  const merchandiseBeforeCoupon = subtotal - automaticDiscount;
  const freeDeliveryOffer = freeDeliveryOffers.length === 1 ? freeDeliveryOffers[0] : null;
  if (
    freeDeliveryOffer?.freeDelivery &&
    deliveryFee > 0 &&
    merchandiseBeforeCoupon >= freeDeliveryOffer.freeDelivery.minSubtotal
  ) {
    automaticDiscount = safeAdd(automaticDiscount, deliveryFee);
    adjustments.push({
      type: 'FREE_DELIVERY',
      applicationCount: 1,
      sourceId: freeDeliveryOffer.id,
      sourceVersion: freeDeliveryOffer.version,
      label: freeDeliveryOffer.name,
      amount: deliveryFee,
    });
  }

  // Pedido mínimo cobre o custo da entrega: quem está na mesa pode pedir só uma água.
  const minOrderValue =
    input.modality === 'DINE_IN'
      ? 0
      : Math.max(store.settings?.minOrderValue ?? 0, zoneMinOrderValue);
  const missingForMinimum = Math.max(0, minOrderValue - subtotal);
  if (missingForMinimum > 0) {
    issues.push({
      code: 'MIN_ORDER_NOT_REACHED',
      message: 'Adicione mais itens para atingir o pedido mínimo.',
    });
  }

  let couponId: string | null = null;
  let coupon: CheckoutQuoteDto['coupon'] = null;
  let couponDiscount = 0;
  const couponEligibleBase = merchandiseBeforeCoupon;
  if (input.couponCode) {
    const candidate = await client.coupon.findFirst({
      where: {
        tenantId: store.tenantId,
        storeId: store.id,
        code: input.couponCode,
      },
      select: {
        id: true,
        code: true,
        type: true,
        value: true,
        minOrderValue: true,
        maxDiscount: true,
        maxUsages: true,
        usageCount: true,
        isActive: true,
        startsAt: true,
        expiresAt: true,
        _count: {
          select: {
            reservations: { where: { status: 'ACTIVE', expiresAt: { gt: now } } },
          },
        },
      },
    });
    const rejection = couponRejectionMessage(candidate, couponEligibleBase, now, store.timeZone);
    if (rejection || !candidate) {
      issues.push({
        code: 'COUPON_INVALID',
        message: rejection ?? COUPON_NOT_FOUND_MESSAGE,
      });
    } else {
      const calculated =
        candidate.type === 'PERCENTAGE'
          ? Math.floor((couponEligibleBase * candidate.value) / 100)
          : candidate.value;
      couponDiscount = Math.min(
        couponEligibleBase,
        candidate.maxDiscount ?? calculated,
        calculated,
      );
      couponId = candidate.id;
      coupon = { code: candidate.code, discount: couponDiscount };
      if (couponDiscount > 0) {
        adjustments.push({
          type: 'COUPON',
          sourceId: candidate.id,
          sourceVersion: null,
          label: `Cupom ${candidate.code}`,
          amount: couponDiscount,
        });
      }
    }
  }

  const discount = safeAdd(automaticDiscount, couponDiscount);
  const total = safeAdd(subtotal - discount, deliveryFee);
  assertQuoteFinancialInvariants({
    subtotal,
    automaticDiscount,
    couponDiscount,
    manualDiscount: 0,
    loyaltyDiscount: 0,
    discount,
    deliveryFee,
    total,
    adjustments,
    offerGroups,
  });
  const fingerprint = quoteFingerprint({
    storeId: store.id,
    modality: input.modality,
    diningTableReference:
      input.modality === 'DINE_IN' && options.diningTable
        ? `${options.diningTable.id}:${options.diningTable.version}`
        : null,
    postalCode: effectivePostalCode,
    lines,
    offerGroups,
    adjustments,
    subtotal,
    discount,
    deliveryFee,
    total,
    deliveryZoneId,
    deliveryAddressVersion,
    couponCode: coupon?.code ?? null,
    issues,
    estimatedMinMinutes,
    estimatedMaxMinutes,
    // Só entra na impressão digital quando há agendamento, preservando cotações imediatas.
    ...(scheduledSlot ? { scheduledFor: scheduledSlot.startsAt.toISOString() } : {}),
  });

  return {
    quoteFingerprint: fingerprint,
    offerNotices: [...deniedOfferUsage.values()],
    storeId: store.id,
    storeSlug: store.slug,
    tenantId: store.tenantId,
    lines,
    offerGroups,
    adjustments,
    subtotal,
    automaticDiscount,
    couponDiscount,
    manualDiscount: 0,
    loyaltyDiscount: 0,
    discount,
    deliveryFee,
    total,
    minOrderValue,
    missingForMinimum,
    deliveryZoneId,
    deliveryZoneName,
    deliveryFeeMode: input.modality === 'DELIVERY' ? deliveryFeeMode : null,
    deliveryDistanceMeters,
    promisedFulfillmentMinAt: scheduledSlot
      ? scheduledSlot.startsAt.toISOString()
      : addMinutes(now, estimatedMinMinutes).toISOString(),
    promisedFulfillmentMaxAt: scheduledSlot
      ? scheduledSlot.endsAt.toISOString()
      : addMinutes(now, estimatedMaxMinutes).toISOString(),
    ...(scheduledSlot
      ? {
          scheduledFor: scheduledSlot.startsAt.toISOString(),
          scheduledUntil: scheduledSlot.endsAt.toISOString(),
        }
      : {}),
    coupon,
    couponId,
    issues,
    canCheckout: issues.length === 0,
    estimatedMinMinutes,
    estimatedMaxMinutes,
  };
}

export function toPublicCheckoutQuote(quote: ResolvedCheckoutQuote): CheckoutQuoteDto {
  const { tenantId: _tenantId, couponId: _couponId, ...publicQuote } = quote;
  void _tenantId;
  void _couponId;
  return publicQuote;
}

async function resolveDistanceDelivery(input: {
  client: PostalCodeGeocodingClient;
  storeAddress: {
    zipCode: string;
    latitude: number | null;
    longitude: number | null;
  } | null;
  postalCode: string | null;
  maxDistanceMeters: number | null;
  geocode: (
    postalCode: string,
    options: { client: PostalCodeGeocodingClient },
  ) => Promise<Coordinates | null>;
}): Promise<{ meters: number } | { issue: CheckoutQuoteIssueDto }> {
  if (!input.postalCode) {
    return {
      issue: { code: 'DELIVERY_ZONE_REQUIRED', message: 'Informe o CEP para calcular a entrega.' },
    };
  }
  const storeCoordinates = {
    latitude: input.storeAddress?.latitude,
    longitude: input.storeAddress?.longitude,
  };
  const origin = isValidCoordinates(storeCoordinates)
    ? storeCoordinates
    : input.storeAddress?.zipCode
      ? await input.geocode(input.storeAddress.zipCode, { client: input.client })
      : null;
  if (!origin) {
    return {
      issue: {
        code: 'STORE_UNAVAILABLE',
        message: 'A loja ainda não configurou o ponto de saída das entregas. Escolha retirada.',
      },
    };
  }
  const destination = await input.geocode(input.postalCode, { client: input.client });
  if (!destination) {
    return {
      issue: {
        code: 'OUTSIDE_DELIVERY_AREA',
        message:
          'Não conseguimos localizar este CEP para calcular a entrega. Confira o CEP ou escolha retirada.',
      },
    };
  }
  const meters = distanceInMeters(origin, destination);
  if (input.maxDistanceMeters !== null && meters > input.maxDistanceMeters) {
    return {
      issue: {
        code: 'OUTSIDE_DELIVERY_AREA',
        message: `Este endereço fica a ${formatKilometers(meters)} da loja, fora do raio de entrega (até ${formatKilometers(input.maxDistanceMeters)}).`,
      },
    };
  }
  return { meters };
}
