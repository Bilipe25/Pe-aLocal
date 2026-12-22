import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  SOUND_BLOCKED_MESSAGE,
  useOrderNotificationSound,
} from '@/hooks/use-order-notification-sound';

/** Como no navegador: sem toque, `resume()` não resolve nem falha. */
const audio = vi.hoisted(() => ({ gesture: false, state: 'suspended', tones: 0 }));

class FakeAudioContext {
  currentTime = 0;
  destination = {};
  get state() {
    return audio.state;
  }
  resume() {
    if (!audio.gesture) return new Promise<void>(() => undefined);
    audio.state = 'running';
    return Promise.resolve();
  }
  createOscillator() {
    audio.tones += 1;
    return {
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
  }
  createGain() {
    return {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    };
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(audio, { gesture: false, state: 'suspended', tones: 0 });
  Object.defineProperty(window, 'AudioContext', { configurable: true, value: FakeAudioContext });
  const values = new Map([['pedidolocal:order-sound:v1:kds:a', 'enabled']]);
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
});
afterEach(() => vi.useRealTimers());

it('avisa do bloqueio ao abrir e o toque no botão liga o som em vez de desligar', async () => {
  const { result } = renderHook(() =>
    useOrderNotificationSound('kds:a', { warnWhenBlocked: true }),
  );
  await act(() => vi.advanceTimersByTimeAsync(1_500));
  expect(result.current.error).toBe(SOUND_BLOCKED_MESSAGE);
  expect(result.current.blocked).toBe(true);

  audio.gesture = true;
  await act(async () => {
    // Um toque no próprio botão: os três eventos chegam antes de o áudio liberar.
    window.dispatchEvent(new Event('pointerdown'));
    window.dispatchEvent(new Event('pointerup'));
    void result.current.toggle();
    await vi.advanceTimersByTimeAsync(50);
  });
  expect(result.current.blocked).toBe(false);
  expect(audio.tones).toBe(2);

  // O clique que completa o mesmo toque.
  await act(async () => result.current.toggle());
  expect(result.current.enabled).toBe(true);

  await act(() => vi.advanceTimersByTimeAsync(1_000));
  await act(async () => result.current.toggle());
  expect(result.current.enabled).toBe(false);
});

it('sem a conferência ao abrir, o pedido que chega ainda denuncia o bloqueio', async () => {
  const { result } = renderHook(() => useOrderNotificationSound('kds:a'));
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(result.current.blocked).toBe(false);

  let played: boolean | undefined;
  await act(async () => {
    void result.current.play().then((value) => (played = value));
    await vi.advanceTimersByTimeAsync(1_500);
  });
  expect(played).toBe(false);
  expect(result.current.blocked).toBe(true);
  expect(audio.tones).toBe(0);
});

it('usa o aviso forte só onde foi pedido', async () => {
  audio.gesture = true;
  const strong = renderHook(() => useOrderNotificationSound('kds:a', { strong: true }));
  await act(async () => void (await strong.result.current.play()));
  expect(audio.tones).toBe(6);

  const normal = renderHook(() => useOrderNotificationSound('kds:a'));
  await act(async () => void (await normal.result.current.play()));
  expect(audio.tones).toBe(8);
});
