'use client';
import { useEffect, useMemo, useState, useRef } from 'react';
import { isOfferScheduleActive } from '@/domain/offers/schedule';
import type { PublicStorefrontOfferDto } from '@/types/storefront';
const EMPTY: PublicStorefrontOfferDto[] = [];
import type { BannerBatch } from '@/domain/banners/menu-batch';
export function useLiveOffers(
  slug: string,
  initial?: PublicStorefrontOfferDto[],
  modality?: string,
) {
  return useLiveCatalog(slug, initial, modality).offers;
}
export function useLiveCatalog(
  storeSlug: string,
  initial: PublicStorefrontOfferDto[] = EMPTY,
  modality?: string,
  initialMenu?: BannerBatch,
) {
  const [live, setLive] = useState<{ slug: string; offers: PublicStorefrontOfferDto[] } | null>(
    null,
  );
  const [menu, setMenu] = useState(initialMenu);
  const recheck = useRef<() => Promise<BannerBatch | undefined>>(async () => undefined);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const controller = new AbortController();
    let lastRequest = 0;
    let sequence = 0;
    let expiry: number;
    const expire = (batch?: BannerBatch) => {
      clearTimeout(expiry);
      expiry = 0;
      if (!batch) return;
      expiry = window.setTimeout(
        () => {
          expiry = 0;
          void refresh(true).then((result) => {
            if (!result && !controller.signal.aborted && !expiry) setMenu(undefined);
          });
        },
        Math.max(50, batch.validForMs + 10),
      );
    };
    const refresh = async (force = false) => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      if (!force && Date.now() - lastRequest < 750) return;
      lastRequest = Date.now();
      const requestSequence = ++sequence;
      try {
        const response = await fetch(
          `/api/storefront/${encodeURIComponent(storeSlug)}/offers${initialMenu && modality === 'DINE_IN' ? '?mode=table' : ''}`,
          {
            cache: 'no-store',
            signal: controller.signal,
          },
        );
        if (!response.ok) return;
        const body = (await response.json()) as {
          offers?: PublicStorefrontOfferDto[];
          menu?: BannerBatch;
        };
        if (
          !controller.signal.aborted &&
          requestSequence === sequence &&
          Array.isArray(body.offers)
        ) {
          setLive({ slug: storeSlug, offers: body.offers });
          if (initialMenu) {
            setMenu(body.menu);
            expire(body.menu);
            return body.menu;
          }
        }
      } catch {
        /* Existing definitions remain usable; the quote checks availability again. */
      }
    };
    let timer: number;
    const minute = () => {
      setNow(Date.now());
      if (!initialMenu || !expiry) void refresh();
      timer = window.setTimeout(minute, initialMenu ? 65000 : 60000 - (Date.now() % 60000) + 20);
    };
    timer = window.setTimeout(minute, initialMenu ? 65000 : 60000 - (Date.now() % 60000) + 20);
    const onFocus = () => {
      void refresh();
    };
    recheck.current = () => refresh(true);
    if (initialMenu) {
      expire(initialMenu);
      void refresh(true);
    }
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) void refresh();
    };
    window.addEventListener('pageshow', resume);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      controller.abort();
      clearTimeout(expiry);
      clearTimeout(timer);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [storeSlug, modality, initialMenu]);
  const offers = useMemo(
    () =>
      (live?.slug === storeSlug ? live.offers : initial).filter(
        (offer) =>
          (!modality || !offer.modalities?.length || offer.modalities.includes(modality)) &&
          (initialMenu ||
            !offer.schedule ||
            !offer.timeZone ||
            isOfferScheduleActive(offer.schedule, offer.timeZone, new Date(now))),
      ),
    [live, storeSlug, initial, modality, now, initialMenu],
  );
  return { offers, menu, recheck };
}
