'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

export const STOCK_CHECK_INTERVAL_MS = 20_000;
/** A página estática pode vir uma vez ainda antiga; depois disso, espera a próxima mudança. */
const MAX_REFRESHES_PER_STAMP = 3;

/** A sacola escuta para refazer a conta quando um adicional sai ou volta. */
export const STOCK_CHANGED_EVENT = 'pedidolocal:stock-changed';

/**
 * Cardápio aberto: confere se algum adicional acabou ou voltou e atualiza a
 * página sem recarregar. Só consulta com a aba visível.
 */
export function useStockRefresh({ storeSlug, stamp }: { storeSlug: string; stamp: string }) {
  const router = useRouter();
  const current = useRef(stamp);
  useEffect(() => {
    current.current = stamp;
  }, [stamp]);

  useEffect(() => {
    const controller = new AbortController();
    let lastCheck = 0;
    let announced = current.current;
    let attempts = 0;

    async function check() {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck < 2_000) return;
      lastCheck = Date.now();
      try {
        const response = await fetch(`/api/storefront/${encodeURIComponent(storeSlug)}/stock`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) return;
        const next = ((await response.json()) as { stamp?: unknown }).stamp;
        if (controller.signal.aborted || typeof next !== 'string') return;
        if (next !== announced) {
          announced = next;
          attempts = 0;
          window.dispatchEvent(new Event(STOCK_CHANGED_EVENT));
        }
        if (next !== current.current && attempts < MAX_REFRESHES_PER_STAMP) {
          attempts += 1;
          router.refresh();
        }
      } catch {
        // Sem rede: o servidor confere tudo de novo na sacola e no envio.
      }
    }

    // A página pode ter saído do cache antes da última mudança.
    const first = window.setTimeout(() => void check(), 1_500);
    const timer = window.setInterval(() => void check(), STOCK_CHECK_INTERVAL_MS);
    const onVisible = () => void check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [router, storeSlug]);
}
