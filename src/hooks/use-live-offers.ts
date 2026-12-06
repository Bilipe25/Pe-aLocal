'use client';
import { useEffect, useMemo, useState } from 'react';
import { isOfferScheduleActive } from '@/domain/offers/schedule';
import type { PublicStorefrontOfferDto } from '@/types/storefront';
const EMPTY: PublicStorefrontOfferDto[] = [];
export function useLiveOffers(
  storeSlug: string,
  initial: PublicStorefrontOfferDto[] = EMPTY,
  modality?: string,
) {
  const [live, setLive] = useState<{ slug: string; offers: PublicStorefrontOfferDto[] } | null>(
    null,
  );
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const controller = new AbortController();
    let lastRequest = 0;
    let sequence = 0;
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      if (Date.now() - lastRequest < 750) return;
      lastRequest = Date.now();
      const requestSequence = ++sequence;
      try {
        const response = await fetch(`/api/storefront/${encodeURIComponent(storeSlug)}/offers`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) return;
        const body = (await response.json()) as { offers?: PublicStorefrontOfferDto[] };
        if (
          !controller.signal.aborted &&
          requestSequence === sequence &&
          Array.isArray(body.offers)
        )
          setLive({ slug: storeSlug, offers: body.offers });
      } catch {
        /* Existing definitions remain usable; the quote checks availability again. */
      }
    };
    let timer: number;
    const minute = () => {
      setNow(Date.now());
      void refresh();
      timer = window.setTimeout(minute, 60000 - (Date.now() % 60000) + 20);
    };
    timer = window.setTimeout(minute, 60000 - (Date.now() % 60000) + 20);
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) void refresh();
    };
    window.addEventListener('pageshow', resume);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [storeSlug]);
  return useMemo(
    () =>
      (live?.slug === storeSlug ? live.offers : initial).filter(
        (offer) =>
          (!modality || !offer.modalities?.length || offer.modalities.includes(modality)) &&
          (!offer.schedule ||
            !offer.timeZone ||
            isOfferScheduleActive(offer.schedule, offer.timeZone, new Date(now))),
      ),
    [live, storeSlug, initial, modality, now],
  );
}
