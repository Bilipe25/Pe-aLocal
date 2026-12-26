'use client';

import { useEffect, useEffectEvent } from 'react';

import type { NewOrderHighlight } from './types';

/** Enquanto ninguém abrir o pedido, o som repete neste intervalo. */
export const RING_REPEAT_MS = 20_000;
/** Cada aba confere a vez dela; quem chega primeiro toca por todas. Só lê a memória do navegador. */
const TICK_MS = 1_000;
const STORAGE_PREFIX = 'pedidolocal:order-ring:v1';

interface LastRing {
  at: number;
  orderIds: string[];
}

function readLastRing(storeId: string): LastRing | null {
  try {
    const value: unknown = JSON.parse(
      window.localStorage.getItem(`${STORAGE_PREFIX}:${storeId}`) ?? 'null',
    );
    if (!value || typeof value !== 'object') return null;
    const { at, orderIds } = value as Partial<LastRing>;
    return typeof at === 'number' && Array.isArray(orderIds) ? { at, orderIds } : null;
  } catch {
    return null;
  }
}

export function shouldRing(last: LastRing | null, orderIds: string[], now: number) {
  if (orderIds.length === 0) return false;
  // Relógio do aparelho que voltou no tempo não pode calar o som.
  if (!last || last.at > now || now - last.at >= RING_REPEAT_MS) return true;
  return orderIds.some((id) => !last.orderIds.includes(id));
}

/** Uma aba de cada vez: a segunda espera e encontra o toque da primeira já anotado. */
async function oneTabAtATime(storeId: string, run: () => Promise<void>) {
  if (!navigator.locks) return run();
  await navigator.locks.request(`${STORAGE_PREFIX}:${storeId}`, run);
}

/** Toca os pedidos que ninguém abriu, uma vez só por aparelho, com qualquer número de abas. */
export function useOrderRing(
  storeId: string,
  newOrders: NewOrderHighlight[],
  sound: { enabled: boolean; play: () => Promise<boolean> },
) {
  const orderKey = newOrders.map((order) => order.orderId).join(',');
  const waiting = orderKey !== '' && sound.enabled;

  const ring = useEffectEvent(async () => {
    const orderIds = newOrders.map((order) => order.orderId);
    if (!shouldRing(readLastRing(storeId), orderIds, Date.now())) return;
    await oneTabAtATime(storeId, async () => {
      if (!shouldRing(readLastRing(storeId), orderIds, Date.now())) return;
      // Aba sem permissão de áudio não anota: outra aba ainda pode tocar.
      if (!(await sound.play())) return;
      try {
        window.localStorage.setItem(
          `${STORAGE_PREFIX}:${storeId}`,
          JSON.stringify({ at: Date.now(), orderIds } satisfies LastRing),
        );
      } catch {
        // Sem armazenamento, cada aba toca a sua.
      }
    });
  });

  useEffect(() => {
    if (!waiting) return;
    void ring();
    const interval = window.setInterval(() => void ring(), TICK_MS);
    return () => window.clearInterval(interval);
  }, [orderKey, storeId, waiting]);
}
