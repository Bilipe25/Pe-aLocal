'use client';

import { useSyncExternalStore } from 'react';

/**
 * Estado global da troca de tela. O App Router não avisa quando uma navegação
 * começa: guardamos aqui o destino no momento do clique (ou do `router.push`) e
 * limpamos quando o endereço muda. Barra de progresso e menus leem este estado
 * para responder no mesmo instante do toque.
 */

/** Sem resposta do servidor depois disso, a barra some para não ficar presa. */
export const NAVIGATION_PROGRESS_TIMEOUT_MS = 12_000;

let pendingUrl: string | null = null;
let timeoutId: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return pendingUrl;
}

function getServerSnapshot() {
  return null;
}

/** Caminho + busca, sem o fragmento (#…): é o que muda quando a tela troca. */
export function toComparableUrl(href: string, base: string): string | null {
  try {
    const url = new URL(href, base);
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

/** Marca o início de uma troca de tela. Ignora destino igual à tela atual. */
export function startNavigationProgress(href: string) {
  if (typeof window === 'undefined') return;
  const target = toComparableUrl(href, window.location.href);
  const current = `${window.location.pathname}${window.location.search}`;
  if (!target || target === current) return;

  pendingUrl = target;
  if (timeoutId) clearTimeout(timeoutId);
  timeoutId = setTimeout(finishNavigationProgress, NAVIGATION_PROGRESS_TIMEOUT_MS);
  emit();
}

/** A tela nova chegou (ou a navegação foi abandonada). */
export function finishNavigationProgress() {
  if (timeoutId) {
    clearTimeout(timeoutId);
    timeoutId = null;
  }
  if (pendingUrl === null) return;
  pendingUrl = null;
  emit();
}

/** Destino da troca de tela em andamento (caminho + busca), ou `null`. */
export function usePendingNavigation() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Caminho que os menus devem marcar como ativo: o destino logo no toque, a tela
 * atual quando nada está carregando.
 */
export function useOptimisticPathname(pathname: string) {
  const pending = usePendingNavigation();
  return pending ? pending.split('?')[0] || pathname : pathname;
}
