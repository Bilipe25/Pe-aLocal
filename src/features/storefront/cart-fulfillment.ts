import {
  activeExtraPrep,
  currentPrepRange,
  formatPrepRange,
  type PrepTime,
} from '@/domain/orders/prep-time';
import { freeDeliveryAmount } from '@/lib/checkout/adjustment-summary';
import type { CheckoutDraftModality } from '@/lib/checkout/checkout-draft';
import type {
  CheckoutQuoteDto,
  PublicDeliveryFeeMode,
  PublicDeliveryZoneDto,
  PublicStorefrontOfferDto,
} from '@/types/storefront';

/** Como a loja entrega, para o cliente escolher já na sacola. */
export interface CartFulfillmentOptions {
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  deliveryFeeMode: PublicDeliveryFeeMode;
  /** Só vem preenchida quando a loja cobra por região. */
  deliveryZones: PublicDeliveryZoneDto[];
  /** Taxa única, ou a menor taxa de quem cobra por região ou distância. */
  minDeliveryFee: number;
  /** Pedido mínimo da loja; uma região pode pedir mais. */
  minOrderValue: number;
  /** Ex.: "25–35 min". `null` com a loja fechada ou sem previsão cadastrada. */
  estimatedTime: string | null;
  /** Prazo com o tempo extra, ainda sem comparar com o relógio (`withCurrentPrepTime`). */
  prepTime?: PrepTime;
  pickupAddress: string | null;
  pickupMapHref: string | null;
  /**
   * `false` quando nenhuma oferta muda entre entrega e retirada: o total da troca já
   * é exato antes de o servidor responder. Na dúvida, fica ausente e a sacola espera.
   */
  offersDependOnModality?: boolean | Promise<boolean>;
}

export interface CartFulfillmentChoice {
  modality: CheckoutDraftModality;
  /** Fica guardada mesmo na retirada, para não perder o bairro ao alternar. */
  deliveryZoneId: string | null;
}

interface ResolvedCartFulfillment {
  modality: CheckoutDraftModality;
  zone: PublicDeliveryZoneDto | null;
  /** Entrega por região sem bairro escolhido: não dá para continuar. */
  needsZone: boolean;
  /** Entrega por distância: a taxa só existe depois do CEP, no checkout. */
  feeDependsOnAddress: boolean;
  /**
   * Região enviada ao cálculo. Sem bairro escolhido vai a mais barata, só para o
   * "a partir de" sair do servidor com ofertas e cupom já aplicados.
   */
  quoteZoneId: string | null;
  /** Taxa conhecida antes de o servidor responder. */
  knownFee: number;
}

/** Soma o tempo extra em vigor ao prazo da loja e ao de cada região. */
export function withCurrentPrepTime(
  { prepTime, ...options }: CartFulfillmentOptions,
  now: Date | number,
): CartFulfillmentOptions {
  if (!prepTime || !options.estimatedTime || !activeExtraPrep(prepTime, now)) return options;
  const label = (zoneTime?: string | null) =>
    formatPrepRange(currentPrepRange(prepTime, now, zoneTime));
  return {
    ...options,
    estimatedTime: label(),
    deliveryZones: options.deliveryZones.map((zone) =>
      zone.estimatedTime ? { ...zone, estimatedTime: label(zone.estimatedTime) } : zone,
    ),
  };
}

/** Junta a escolha guardada com o que a loja oferece agora. */
export function resolveCartFulfillment(
  options: CartFulfillmentOptions,
  choice: CartFulfillmentChoice | null,
): ResolvedCartFulfillment {
  const preferred = choice?.modality ?? 'DELIVERY';
  const modality =
    preferred === 'PICKUP'
      ? options.pickupEnabled
        ? 'PICKUP'
        : 'DELIVERY'
      : options.deliveryEnabled
        ? 'DELIVERY'
        : 'PICKUP';
  const byZone = options.deliveryFeeMode === 'ZONES';
  const zone = byZone
    ? (options.deliveryZones.find((candidate) => candidate.id === choice?.deliveryZoneId) ?? null)
    : null;

  if (modality === 'PICKUP') {
    return {
      modality,
      zone,
      needsZone: false,
      feeDependsOnAddress: false,
      quoteZoneId: null,
      knownFee: 0,
    };
  }

  const cheapest = byZone
    ? options.deliveryZones.reduce<PublicDeliveryZoneDto | null>(
        (best, candidate) => (!best || candidate.fee < best.fee ? candidate : best),
        null,
      )
    : null;
  const feeDependsOnAddress = options.deliveryFeeMode === 'DISTANCE';
  return {
    modality,
    zone,
    needsZone: byZone && !zone,
    feeDependsOnAddress,
    quoteZoneId: (zone ?? cheapest)?.id ?? null,
    knownFee: feeDependsOnAddress
      ? 0
      : byZone
        ? ((zone ?? cheapest)?.fee ?? 0)
        : options.minDeliveryFee,
  };
}

/** Alguma oferta muda entre entrega e retirada? Se não, o total da troca é exato na hora. */
export function offersDependOnModality(offers: PublicStorefrontOfferDto[]) {
  return offers.some(
    (offer) =>
      Boolean(offer.modalities?.length) ||
      (offer.kind === 'AUTOMATIC' && offer.technicalKind === 'FREE_DELIVERY'),
  );
}

/**
 * Taxa que o cliente paga. O servidor cobra a taxa e devolve o frete grátis como
 * desconto; na sacola as duas coisas viram uma linha só.
 */
export function chargedDeliveryFee(quote: Pick<CheckoutQuoteDto, 'deliveryFee' | 'adjustments'>): {
  fee: number;
  waived: number;
} {
  const waived = freeDeliveryAmount(quote.adjustments);
  return { fee: Math.max(0, quote.deliveryFee - waived), waived };
}

/**
 * Problemas que ainda não são do cliente: a cotação sem bairro usa uma região
 * provisória, e a entrega por distância ainda não tem CEP.
 */
export function isPendingFulfillmentIssue(
  code: string,
  fulfillment: Pick<ResolvedCartFulfillment, 'needsZone' | 'feeDependsOnAddress'>,
) {
  if (fulfillment.needsZone) {
    return (
      code === 'DELIVERY_ZONE_REQUIRED' ||
      code === 'OUTSIDE_DELIVERY_AREA' ||
      code === 'MIN_ORDER_NOT_REACHED'
    );
  }
  return (
    fulfillment.feeDependsOnAddress &&
    (code === 'DELIVERY_ZONE_REQUIRED' || code === 'OUTSIDE_DELIVERY_AREA')
  );
}
