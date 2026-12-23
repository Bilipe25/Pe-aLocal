import type { CheckoutQuoteInput } from '@/schemas/checkout';
import type { CheckoutQuoteDto } from '@/types/storefront';

/**
 * O total que a sacola acabou de confirmar segue para o checkout, que o mostra na
 * hora e confirma de novo por trás. Fica só em memória, vale por pouco tempo e
 * apenas para o mesmo pedido; no envio o servidor continua conferindo o valor.
 */
const HANDOFF_MAX_AGE_MS = 60_000;

type QuoteRequest = Partial<CheckoutQuoteInput>;

let latest: {
  storeSlug: string;
  request: QuoteRequest;
  quote: CheckoutQuoteDto;
  at: number;
} | null = null;

/** Cálculo que a sacola ainda esperava quando o cliente tocou em continuar. */
let pending: {
  storeSlug: string;
  request: QuoteRequest;
  result: Promise<CheckoutQuoteDto | null>;
} | null = null;

/** Último CEP que o servidor confirmou neste bairro: com ele, a taxa é a do bairro. */
let confirmed: { storeSlug: string; zoneId: string; postalCode: string } | null = null;

export function rememberConfirmedPostalCode(storeSlug: string, zoneId: string, postalCode: string) {
  confirmed = { storeSlug, zoneId, postalCode };
}

/** Quando a sacola só sabe o bairro, o checkout manda também o CEP. */
function withoutConfirmedPostalCode(storeSlug: string, request: QuoteRequest): QuoteRequest {
  return confirmed?.storeSlug === storeSlug &&
    confirmed.zoneId === request.deliveryZoneId &&
    confirmed.postalCode === request.deliveryPostalCode
    ? { ...request, deliveryPostalCode: undefined }
    : request;
}

/** Só o que muda o valor, em ordem fixa. */
function quoteKey(request: QuoteRequest) {
  return JSON.stringify([
    request.modality ?? null,
    request.deliveryZoneId ?? null,
    request.deliveryPostalCode ?? null,
    request.savedAddressReference ?? null,
    request.loyaltyRewardId ?? null,
    request.couponCode?.trim().toUpperCase() || null,
    request.scheduledFor ?? null,
    request.items ?? [],
  ]);
}

function sameRequest(storeSlug: string, first: QuoteRequest, second: QuoteRequest) {
  return (
    quoteKey(withoutConfirmedPostalCode(storeSlug, first)) ===
    quoteKey(withoutConfirmedPostalCode(storeSlug, second))
  );
}

export function rememberCartQuote(
  storeSlug: string,
  request: QuoteRequest,
  quote: CheckoutQuoteDto,
) {
  latest = { storeSlug, request, quote, at: Date.now() };
}

export function readCartQuote(storeSlug: string, request: QuoteRequest): CheckoutQuoteDto | null {
  if (!latest || latest.storeSlug !== storeSlug) return null;
  if (Date.now() - latest.at > HANDOFF_MAX_AGE_MS) return null;
  return latest.quote.canCheckout && sameRequest(storeSlug, latest.request, request)
    ? latest.quote
    : null;
}

/** `result` nunca falha: devolve `null` quando o cálculo não veio. */
export function trackCartQuote(
  storeSlug: string,
  request: QuoteRequest,
  result: Promise<CheckoutQuoteDto | null>,
) {
  const tracked = { storeSlug, request, result };
  pending = tracked;
  void result.then(() => {
    if (pending === tracked) pending = null;
  });
}

/** O checkout espera o cálculo já em andamento em vez de pedir outro igual. */
export function readPendingCartQuote(storeSlug: string, request: QuoteRequest) {
  return pending?.storeSlug === storeSlug && sameRequest(storeSlug, pending.request, request)
    ? pending.result
    : null;
}

export function resetCartQuoteForTests() {
  latest = null;
  pending = null;
  confirmed = null;
}
