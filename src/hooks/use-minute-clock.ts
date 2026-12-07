'use client';

import { useSyncExternalStore } from 'react';

/**
 * Relógio compartilhado que avança a cada minuto. No servidor e na hidratação
 * devolve 0, para o HTML inicial não depender do horário de quem renderizou.
 */
let minuteSnapshot = 0;
let minuteInterval: number | null = null;
const minuteListeners = new Set<() => void>();

function emitMinute() {
  minuteSnapshot = Date.now();
  minuteListeners.forEach((listener) => listener());
}

function subscribeToMinute(listener: () => void) {
  minuteListeners.add(listener);
  if (minuteInterval === null) {
    emitMinute();
    minuteInterval = window.setInterval(emitMinute, 60_000);
  }
  return () => {
    minuteListeners.delete(listener);
    if (minuteListeners.size === 0 && minuteInterval !== null) {
      window.clearInterval(minuteInterval);
      minuteInterval = null;
    }
  };
}

function getMinuteSnapshot() {
  return minuteSnapshot;
}

/** Hora atual em ms, atualizada a cada minuto; 0 antes de montar. */
export function useMinuteClock() {
  return useSyncExternalStore(subscribeToMinute, getMinuteSnapshot, () => 0);
}
