'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

/** Diferença menor que esta é só demora da rede; corrigir faria o cronômetro pular. */
const RESYNC_THRESHOLD_MS = 2_000;

export interface KdsClock {
  readonly initialMs: number;
  now: () => number;
  /** Acerta pela hora do servidor: tablet com relógio errado não muda o atraso dos pedidos. */
  sync: (serverMs: number) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createKdsClock(initialMs: number): KdsClock {
  const listeners = new Set<() => void>();
  let baseMs = initialMs;
  let basePerformance = performance.now();
  let currentMs = initialMs;
  let timer: ReturnType<typeof setInterval> | null = null;
  const read = () => baseMs + performance.now() - basePerformance;
  const tick = () => {
    currentMs = read();
    for (const listener of listeners) listener();
  };

  return {
    initialMs,
    now: () => currentMs,
    sync(serverMs) {
      if (!Number.isFinite(serverMs) || Math.abs(serverMs - read()) < RESYNC_THRESHOLD_MS) return;
      baseMs = serverMs;
      basePerformance = performance.now();
      tick();
    },
    subscribe(listener) {
      listeners.add(listener);
      timer ??= setInterval(tick, 1_000);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && timer) {
          clearInterval(timer);
          timer = null;
        }
      };
    },
  };
}

const KdsClockContext = createContext<KdsClock | null>(null);

export function useCreateKdsClock(initialMs: number, serverUpdatedAt: string) {
  const [clock] = useState(() => createKdsClock(initialMs));
  useEffect(() => clock.sync(new Date(serverUpdatedAt).getTime()), [clock, serverUpdatedAt]);
  return clock;
}

export function KdsClockProvider({ clock, children }: { clock: KdsClock; children: ReactNode }) {
  return <KdsClockContext value={clock}>{children}</KdsClockContext>;
}

/**
 * Lê algo que depende da hora e só redesenha quando o resultado muda. Devolva um valor
 * simples (texto, número, booleano): objeto novo a cada leitura redesenharia sempre.
 */
export function useKdsClockValue<T extends string | number | boolean | null>(
  select: (nowMs: number) => T,
): T {
  const clock = useContext(KdsClockContext);
  if (!clock) throw new Error('useKdsClockValue precisa de KdsClockProvider.');
  return useSyncExternalStore(
    clock.subscribe,
    () => select(clock.now()),
    () => select(clock.initialMs),
  );
}
