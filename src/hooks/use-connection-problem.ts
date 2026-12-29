'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

import type { OrderRealtimeState } from '@/hooks/use-order-realtime';

/** Uma queda curta se resolve sozinha: só vale avisar depois disto. */
const DEGRADED_NOTICE_DELAY_MS = 5_000;

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/** Sem internet ou com o tempo real caído: os pedidos na tela podem estar atrasados. */
export function useConnectionProblem(realtimeState: OrderRealtimeState) {
  const offline = useSyncExternalStore(
    subscribe,
    () => !navigator.onLine,
    () => false,
  );
  const degraded = realtimeState === 'degraded';
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    if (!degraded) return;
    const timeout = window.setTimeout(() => setConfirmed(true), DEGRADED_NOTICE_DELAY_MS);
    return () => {
      window.clearTimeout(timeout);
      setConfirmed(false);
    };
  }, [degraded]);
  return offline || (degraded && confirmed);
}
