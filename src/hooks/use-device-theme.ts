'use client';

import { useCallback, useSyncExternalStore } from 'react';

export type DeviceTheme = 'light' | 'dark';

const listeners = new Map<string, Set<() => void>>();

function read(storageKey: string): DeviceTheme {
  try {
    return window.localStorage.getItem(storageKey) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function notify(storageKey: string) {
  listeners.get(storageKey)?.forEach((listener) => listener());
}

/**
 * Tema claro/escuro de uma tela de operação (cozinha, PDV). Fica salvo no
 * aparelho: cada tablet ou caixa guarda a própria escolha. No servidor (e no
 * primeiro desenho) é sempre claro.
 */
export function useDeviceTheme(storageKey: string) {
  const subscribe = useCallback(
    (listener: () => void) => {
      const set = listeners.get(storageKey) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(storageKey, set);
      const onStorage = (event: StorageEvent) => {
        if (event.key === storageKey) listener();
      };
      window.addEventListener('storage', onStorage);
      return () => {
        set.delete(listener);
        window.removeEventListener('storage', onStorage);
      };
    },
    [storageKey],
  );
  const theme = useSyncExternalStore(
    subscribe,
    () => read(storageKey),
    () => 'light' as DeviceTheme,
  );
  const toggle = useCallback(() => {
    const next: DeviceTheme = read(storageKey) === 'dark' ? 'light' : 'dark';
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      // Sem armazenamento (modo privado): o tema vale só até recarregar.
    }
    notify(storageKey);
  }, [storageKey]);
  return { theme, toggle };
}
