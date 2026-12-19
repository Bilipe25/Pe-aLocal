'use client';

import { Suspense, useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  finishNavigationProgress,
  startNavigationProgress,
  usePendingNavigation,
} from '@/lib/navigation/navigation-progress';

/** Link interno que troca de tela no mesmo separador: só esses ligam a barra. */
function navigableHref(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;

  const anchor = (event.target as Element | null)?.closest?.('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (anchor.hasAttribute('download') || anchor.dataset.noProgress !== undefined) return null;
  const target = anchor.getAttribute('target');
  if (target && target !== '_self') return null;

  const href = anchor.getAttribute('href') ?? '';
  if (!href || href.startsWith('#') || /^(mailto|tel|sms|javascript):/i.test(href)) return null;
  if (anchor.origin !== window.location.origin) return null;
  return anchor.href;
}

/** Cor da loja no cardápio; a do PedidoLocal no painel (cai no CSS). */
function storefrontColor() {
  const theme = document.querySelector('.storefront-theme');
  return theme ? getComputedStyle(theme).getPropertyValue('--store-primary').trim() : '';
}

/** Fecha a barra quando o endereço muda: a tela nova chegou. */
function RouteChangeListener() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();

  useEffect(() => {
    finishNavigationProgress();
  }, [pathname, search]);

  return null;
}

/**
 * Barra fina no topo que aparece no mesmo instante do clique e some quando a
 * tela nova chega. Responde à dúvida "cliquei ou não?" em toda troca de tela.
 */
export function NavigationProgress() {
  const pending = usePendingNavigation();
  const barRef = useRef<HTMLDivElement>(null);
  const animationRef = useRef<Animation | null>(null);

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      const href = navigableHref(event);
      if (href) startNavigationProgress(href);
    }
    // Fase de captura: o Link do Next cancela o clique padrão logo depois.
    document.addEventListener('click', handleClick, true);
    return () => document.removeEventListener('click', handleClick, true);
  }, []);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof bar.animate !== 'function') return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    if (pending) {
      const color = storefrontColor();
      if (color) bar.style.setProperty('--nav-progress-color', color);
      else bar.style.removeProperty('--nav-progress-color');

      animationRef.current?.cancel();
      animationRef.current = reduceMotion
        ? bar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: 'forwards' })
        : bar.animate(
            [
              { transform: 'scaleX(0)', opacity: 1 },
              { transform: 'scaleX(0.3)', opacity: 1, offset: 0.04 },
              { transform: 'scaleX(0.65)', opacity: 1, offset: 0.25 },
              { transform: 'scaleX(0.9)', opacity: 1 },
            ],
            { duration: 10_000, easing: 'cubic-bezier(0.1, 0.6, 0.3, 1)', fill: 'forwards' },
          );
      return;
    }

    if (!animationRef.current) return;
    const from = getComputedStyle(bar).transform;
    animationRef.current.cancel();
    animationRef.current = bar.animate(
      reduceMotion
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { transform: from === 'none' ? 'scaleX(0)' : from, opacity: 1 },
            { transform: 'scaleX(1)', opacity: 1, offset: 0.45 },
            { transform: 'scaleX(1)', opacity: 0 },
          ],
      { duration: 360, easing: 'ease-out', fill: 'forwards' },
    );
    animationRef.current.onfinish = () => {
      animationRef.current = null;
    };
  }, [pending]);

  return (
    <>
      <div className="navigation-progress" aria-hidden="true">
        <div ref={barRef} className="navigation-progress-bar" />
      </div>
      <Suspense fallback={null}>
        <RouteChangeListener />
      </Suspense>
    </>
  );
}
