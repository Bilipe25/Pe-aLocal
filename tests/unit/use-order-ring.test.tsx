import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { shouldRing, useOrderRing } from '@/features/notifications/use-order-ring';

const orders = (...ids: string[]) =>
  ids.map((orderId, index) => ({
    notificationId: `n-${orderId}`,
    orderId,
    orderNumber: index + 1,
    firstName: null,
    totalCents: null,
    modality: null,
  }));

/** Trava de verdade: um de cada vez, na ordem de chegada. */
function fakeLocks() {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    request: (_name: string, run: () => Promise<void>) => {
      const next = tail.then(run);
      tail = next.catch(() => undefined);
      return next;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: fakeLocks() }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function openTab(ids: string[], { enabled = true, works = true } = {}) {
  const play = vi.fn(async () => works);
  const view = renderHook(
    (props: { ids: string[] }) => useOrderRing('loja', orders(...props.ids), { enabled, play }),
    { initialProps: { ids } },
  );
  return { play, show: (next: string[]) => view.rerender({ ids: next }), close: view.unmount };
}

describe('som do pedido novo', () => {
  it('toca na hora, repete a cada 20 s e para quando alguém abre', async () => {
    const tab = openTab(['a']);
    await pass(0);
    expect(tab.play).toHaveBeenCalledTimes(1);
    await pass(15_000);
    expect(tab.play).toHaveBeenCalledTimes(1);
    await pass(5_000);
    expect(tab.play).toHaveBeenCalledTimes(2);
    tab.show([]);
    await pass(60_000);
    expect(tab.play).toHaveBeenCalledTimes(2);
  });

  it('com duas abas abertas, só uma toca de cada vez', async () => {
    const first = openTab(['a']);
    const second = openTab(['a']);
    await pass(0);
    expect(first.play.mock.calls.length + second.play.mock.calls.length).toBe(1);
    await pass(20_000);
    expect(first.play.mock.calls.length + second.play.mock.calls.length).toBe(2);
  });

  it('aba com o áudio bloqueado deixa a outra tocar', async () => {
    const blocked = openTab(['a'], { works: false });
    const free = openTab(['a']);
    await pass(0);
    expect(blocked.play).toHaveBeenCalledTimes(1);
    expect(free.play).toHaveBeenCalledTimes(1);
  });

  it('outro pedido toca na hora; abrir um de dois não toca de novo antes da vez', async () => {
    const tab = openTab(['a']);
    await pass(3_000);
    tab.show(['a', 'b']);
    await pass(0);
    expect(tab.play).toHaveBeenCalledTimes(2);
    tab.show(['b']);
    await pass(0);
    expect(tab.play).toHaveBeenCalledTimes(2);
  });

  it('recarregar a página logo depois do toque não repete', async () => {
    const tab = openTab(['a']);
    await pass(0);
    tab.close();
    const reloaded = openTab(['a']);
    await pass(5_000);
    expect(reloaded.play).not.toHaveBeenCalled();
  });

  it('som desligado não toca', async () => {
    const tab = openTab(['a'], { enabled: false });
    await pass(60_000);
    expect(tab.play).not.toHaveBeenCalled();
  });

  it('relógio do aparelho que andou para trás não cala o som', () => {
    expect(shouldRing({ at: 10_000, orderIds: ['a'] }, ['a'], 5_000)).toBe(true);
  });
});
