import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { callWaiter, WaiterOfflineError } from '@/features/waiter/client';

/** Servidor que nunca responde: só termina quando o aparelho desiste. */
function stubHangingServer() {
  const signals: AbortSignal[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init: RequestInit) => {
      const signal = init.signal!;
      signals.push(signal);
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    }),
  );
  return signals;
}

describe('espera do aparelho do garçom', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('desiste cedo de uma leitura', async () => {
    const signals = stubHangingServer();
    const call = expect(callWaiter('store', 'snapshot')).rejects.toBeInstanceOf(WaiterOfflineError);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(signals[0]!.aborted).toBe(true);
    await call;
  });

  it('não repete um envio enquanto o servidor ainda pode estar gravando', async () => {
    const signals = stubHangingServer();
    const call = expect(callWaiter('store', 'send')).rejects.toBeInstanceOf(WaiterOfflineError);
    await vi.advanceTimersByTimeAsync(44_000);
    expect(signals[0]!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(signals[0]!.aborted).toBe(true);
    await call;
  });
});
