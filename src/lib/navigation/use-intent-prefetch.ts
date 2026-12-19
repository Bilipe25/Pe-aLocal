'use client';

import { useCallback, useEffect, useRef, type PointerEvent } from 'react';
import { useRouter } from 'next/navigation';

/** Tempo com o mouse parado em cima antes de buscar (evita buscar só de passar). */
const HOVER_DELAY_MS = 80;
/** Não repete a busca da mesma tela dentro deste intervalo. */
const REPEAT_WINDOW_MS = 30_000;

/**
 * Começa a buscar a tela antes do clique: ao parar o mouse em cima do item, ao
 * encostar o dedo ou ao chegar nele pelo teclado. O `<Link>` sozinho só traz o
 * esqueleto da tela; aqui vêm também os dados, e a troca fica instantânea.
 *
 * Uso: `<Link href={href} {...prefetchOnIntent(href)}>`.
 */
export function useIntentPrefetch() {
  const router = useRouter();
  const lastPrefetch = useRef(new Map<string, number>());
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHover = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  }, []);

  useEffect(() => clearHover, [clearHover]);

  const prefetch = useCallback(
    (href: string) => {
      const now = Date.now();
      const last = lastPrefetch.current.get(href);
      if (last !== undefined && now - last < REPEAT_WINDOW_MS) return;
      lastPrefetch.current.set(href, now);
      router.prefetch(href);
    },
    [router],
  );

  return useCallback(
    (href: string) => ({
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== 'mouse') return;
        clearHover();
        hoverTimer.current = setTimeout(() => prefetch(href), HOVER_DELAY_MS);
      },
      onPointerLeave: clearHover,
      onPointerDown: () => {
        clearHover();
        prefetch(href);
      },
      onFocus: () => prefetch(href),
    }),
    [clearHover, prefetch],
  );
}
