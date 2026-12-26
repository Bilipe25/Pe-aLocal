'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { cartItemToCheckoutLine } from '@/lib/checkout/cart-intent';
import type { CartItem } from '@/stores/cart-store';
import type { CheckoutQuoteDto } from '@/types/storefront';
import { fetchQuote } from '@/lib/checkout/fetch-quote';
import { readCartQuote, rememberCartQuote, trackCartQuote } from '@/lib/checkout/quote-handoff';
import { STOCK_CHANGED_EVENT } from '@/hooks/use-stock-refresh';
import { isLeavingCart } from '@/lib/navigation/cart-to-checkout';

export type CartFulfillmentModality = 'DELIVERY' | 'PICKUP' | 'DINE_IN';
export type CartQuoteStatus = 'idle' | 'waiting' | 'loading' | 'success' | 'error';

interface UseCartQuoteInput {
  storeSlug: string;
  items: CartItem[];
  revision: number;
  modality: CartFulfillmentModality;
  couponCode?: string | null;
  enabled?: boolean;
  quoteEndpoint?: string;
  /** Horário agendado usado na prévia quando a loja está fechada e aceita agendamento. */
  scheduledFor?: string | null;
  /** Região escolhida na sacola, para a taxa e o total já saírem certos. */
  deliveryZoneId?: string | null;
  /** CEP já conhecido (só números): a taxa sai do endereço de verdade. */
  deliveryPostalCode?: string | null;
}

function responseErrorMessage(payload: unknown) {
  if (
    payload &&
    typeof payload === 'object' &&
    'message' in payload &&
    typeof payload.message === 'string'
  ) {
    return payload.message;
  }
  return 'Não foi possível atualizar os valores agora.';
}

export function useCartQuote({
  storeSlug,
  items,
  revision,
  modality,
  couponCode,
  enabled = true,
  quoteEndpoint,
  scheduledFor,
  deliveryZoneId,
  deliveryPostalCode,
}: UseCartQuoteInput) {
  const requestBody = useMemo(() => {
    const normalizedCouponCode = couponCode?.trim().toUpperCase();
    return {
      ...(modality === 'DINE_IN' ? {} : { modality }),
      ...(modality === 'DELIVERY' && deliveryZoneId ? { deliveryZoneId } : {}),
      ...(modality === 'DELIVERY' && deliveryPostalCode ? { deliveryPostalCode } : {}),
      couponCode: normalizedCouponCode || undefined,
      ...(modality !== 'DINE_IN' && scheduledFor ? { scheduledFor } : {}),
      items: items.map(cartItemToCheckoutLine),
    };
  }, [couponCode, deliveryPostalCode, deliveryZoneId, items, modality, scheduledFor]);
  const requestKey = useMemo(() => JSON.stringify(requestBody), [requestBody]);
  const canRequest = enabled && items.length > 0;
  // Voltou do finalizar com o mesmo pedido: o valor confirmado há pouco já aparece.
  const [known] = useState(() =>
    canRequest && !quoteEndpoint ? readCartQuote(storeSlug, requestBody) : null,
  );
  const [quote, setQuote] = useState<CheckoutQuoteDto | null>(known);
  const [quotedItems, setQuotedItems] = useState<CartItem[]>(known ? items : []);
  const [quotedModality, setQuotedModality] = useState<CartFulfillmentModality | null>(
    known ? modality : null,
  );
  const itemsRef = useRef(items);
  const [status, setStatus] = useState<CartQuoteStatus>(known ? 'success' : 'idle');
  const [error, setError] = useState<string | null>(null);
  const [resolvedRequestKey, setResolvedRequestKey] = useState<string | null>(
    known ? requestKey : null,
  );
  const [retryKey, setRetryKey] = useState(0);
  const hasRequestedRef = useRef(false);
  // Recarga de fundo (foco, volta para a aba, a cada minuto): mantém os valores e o
  // botão de checkout na tela. Antes o botão sumia justamente no toque que trazia
  // o foco de volta para a página, e o primeiro toque se perdia.
  const backgroundRefreshRef = useRef(known !== null);
  const successfulRequestKeyRef = useRef<string | null>(known ? requestKey : null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    if (!canRequest) {
      hasRequestedRef.current = false;
      return;
    }

    let active = true;
    const controller = new AbortController();
    // A primeira cotação também completa imagens ausentes de carrinhos antigos: ela
    // precisa começar imediatamente. As alterações seguintes continuam agrupadas.
    const delay = hasRequestedRef.current && retryKey === 0 ? 250 : 0;
    const silent = backgroundRefreshRef.current && successfulRequestKeyRef.current === requestKey;
    backgroundRefreshRef.current = false;
    const load = async (): Promise<CheckoutQuoteDto | null> => {
      hasRequestedRef.current = true;
      if (!silent) {
        successfulRequestKeyRef.current = null;
        setResolvedRequestKey(requestKey);
        setStatus('loading');
        setError(null);
      }
      try {
        const response = await fetchQuote(
          quoteEndpoint ??
            `/api/storefront/${encodeURIComponent(storeSlug)}/checkout/quote?context=cart`,
          {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: requestKey,
            cache: 'no-store',
            signal: controller.signal,
          },
        );
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) throw new Error(responseErrorMessage(payload));
        if (controller.signal.aborted) return null;
        if (!quoteEndpoint) {
          rememberCartQuote(
            storeSlug,
            JSON.parse(requestKey) as Parameters<typeof rememberCartQuote>[1],
            payload as CheckoutQuoteDto,
          );
        }
        if (!active) return payload as CheckoutQuoteDto;
        setQuote(payload as CheckoutQuoteDto);
        setQuotedItems(itemsRef.current);
        setQuotedModality(modality);
        setStatus('success');
        setError(null);
        successfulRequestKeyRef.current = requestKey;
        return payload as CheckoutQuoteDto;
      } catch (caught) {
        if (!active || controller.signal.aborted) return null;
        // Falha numa recarga de fundo não apaga valores que já estavam certos.
        if (silent) return null;
        setQuote(null);
        setStatus('error');
        setError(
          caught instanceof TypeError
            ? 'Seus itens continuam na sacola. Não foi possível atualizar o total.'
            : caught instanceof Error
              ? caught.message
              : 'Não foi possível atualizar os valores agora.',
        );
        return null;
      }
    };
    const timer = window.setTimeout(() => {
      const result = load();
      if (!quoteEndpoint) {
        trackCartQuote(
          storeSlug,
          JSON.parse(requestKey) as Parameters<typeof trackCartQuote>[1],
          result,
        );
      }
    }, delay);

    return () => {
      active = false;
      window.clearTimeout(timer);
      // Indo para o finalizar, o cálculo em andamento segue: a próxima tela o aproveita.
      if (!isLeavingCart()) controller.abort();
    };
  }, [canRequest, modality, quoteEndpoint, requestKey, retryKey, revision, storeSlug]);

  useEffect(() => {
    if (!canRequest) return;
    let lastRefresh = 0;
    const refresh = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastRefresh < 750) return;
      lastRefresh = Date.now();
      backgroundRefreshRef.current = true;
      setRetryKey((current) => current + 1);
    };
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener(STOCK_CHANGED_EVENT, refresh);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener(STOCK_CHANGED_EVENT, refresh);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(timer);
    };
  }, [canRequest]);

  const visibleState =
    !enabled || !canRequest || resolvedRequestKey !== requestKey
      ? {
          quote: null,
          status: !enabled || items.length === 0 ? ('idle' as const) : ('waiting' as const),
          error: null,
        }
      : { quote, status, error };

  return {
    ...visibleState,
    /** Última resposta confirmada e os itens dela, para estimar enquanto a próxima não chega. */
    lastQuote: quote,
    quotedItems,
    /** `false` quando a última resposta era para outro modo: as ofertas podem mudar. */
    lastQuoteMatchesModality: quote === null || quotedModality === modality,
    retry: () => {
      setResolvedRequestKey(null);
      setRetryKey((current) => current + 1);
    },
  };
}
