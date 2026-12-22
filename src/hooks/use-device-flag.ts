'use client';

import { useCallback, useSyncExternalStore } from 'react';

const CHANGE_EVENT = 'pedidolocal-device-flag';

function read(storageKey: string) {
  try {
    return window.localStorage.getItem(storageKey) === '1';
  } catch {
    return false;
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

/** Preferência liga/desliga salva neste aparelho. No servidor é sempre desligada. */
export function useDeviceFlag(storageKey: string) {
  const enabled = useSyncExternalStore(
    subscribe,
    () => read(storageKey),
    () => false,
  );
  const toggle = useCallback(() => {
    try {
      window.localStorage.setItem(storageKey, read(storageKey) ? '0' : '1');
    } catch {
      return;
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, [storageKey]);
  return { enabled, toggle };
}
