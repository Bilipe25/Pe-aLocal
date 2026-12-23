import type { CheckoutQuoteInput } from '@/schemas/checkout';
import type { CheckoutQuoteDto } from '@/types/storefront';

/**
 * O total que a sacola acabou de confirmar segue para o checkout, que o mostra na
 * hora e confirma de novo por trás. Fica só em memória, vale por pouco tempo e
 * apenas para o mesmo pedido; no envio o servidor continua conferindo o valor.
 */
const HANDOFF_MAX_AGE_MS = 60_000;

type QuoteRequest = Partial<CheckoutQuoteInput>;

let latest: { storeSlug: string; key: string; quote: CheckoutQuoteDto; at: number } | null = null;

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

export function rememberCartQuote(
  storeSlug: string,
  request: QuoteRequest,
  quote: CheckoutQuoteDto,
) {
  latest = { storeSlug, key: quoteKey(request), quote, at: Date.now() };
}

export function readCartQuote(storeSlug: string, request: QuoteRequest): CheckoutQuoteDto | null {
  if (!latest || latest.storeSlug !== storeSlug) return null;
  if (Date.now() - latest.at > HANDOFF_MAX_AGE_MS) return null;
  return latest.quote.canCheckout && latest.key === quoteKey(request) ? latest.quote : null;
}

export function resetCartQuoteForTests() {
  latest = null;
}
