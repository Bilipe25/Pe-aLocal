'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';

const MAX_IDS = 100;
const CHANGE_EVENT = 'pedidolocal-acknowledged-ids';
/** Sem armazenamento (modo privado), a confirmação vale até recarregar. */
const memory = new Map<string, string>();

function read(storageKey: string) {
  try {
    return window.localStorage.getItem(storageKey) ?? memory.get(storageKey) ?? '';
  } catch {
    return memory.get(storageKey) ?? '';
  }
}

function subscribe(listener: () => void) {
  window.addEventListener('storage', listener);
  window.addEventListener(CHANGE_EVENT, listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener(CHANGE_EVENT, listener);
  };
}

/** Avisos que alguém já confirmou neste aparelho; continuam confirmados ao recarregar. */
export function useAcknowledgedIds(storageKey: string) {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(storageKey),
    () => null,
  );
  const ids = useMemo(() => new Set(raw ? raw.split(',') : []), [raw]);
  const acknowledge = useCallback(
    (id: string) => {
      const next = [...read(storageKey).split(',').filter(Boolean), id].slice(-MAX_IDS).join(',');
      memory.set(storageKey, next);
      try {
        window.localStorage.setItem(storageKey, next);
      } catch {
        // Fica só na memória.
      }
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    [storageKey],
  );
  // Antes de ler o aparelho, trata tudo como confirmado para o aviso não piscar.
  const isAcknowledged = useCallback((id: string) => raw === null || ids.has(id), [ids, raw]);
  return { isAcknowledged, acknowledge };
}
