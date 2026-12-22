import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { KDS_ALERT_REPEAT_MS, useKdsAlerts } from '@/hooks/use-kds-alerts';
import type { KdsLaneKey, KdsSnapshotDTO } from '@/types/kds';

function snapshot(ids: Partial<Record<KdsLaneKey, string[]>>): KdsSnapshotDTO {
  const lane = (key: KdsLaneKey) => ({
    key,
    items: (ids[key] ?? []).map((id) => ({ id })),
    total: ids[key]?.length ?? 0,
  });
  return {
    lanes: { TODO: lane('TODO'), MAKING: lane('MAKING'), READY: lane('READY') },
    cancelled: [],
  } as unknown as KdsSnapshotDTO;
}

const play = vi.fn();
function setup(initial: KdsSnapshotDTO) {
  return renderHook(
    ({ data }) => useKdsAlerts({ snapshot: data, play, onArrived: vi.fn(), onCancelled: vi.fn() }),
    {
      initialProps: { data: initial },
    },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  play.mockClear();
});
afterEach(() => vi.useRealTimers());

it('repete até alguém tocar na tela', () => {
  const { rerender } = setup(snapshot({ TODO: ['a'] }));
  vi.advanceTimersByTime(KDS_ALERT_REPEAT_MS);
  expect(play).not.toHaveBeenCalled();

  rerender({ data: snapshot({ TODO: ['a', 'b'] }) });
  vi.advanceTimersByTime(KDS_ALERT_REPEAT_MS * 2);
  expect(play).toHaveBeenCalledTimes(3);

  window.dispatchEvent(new Event('pointerdown'));
  vi.advanceTimersByTime(KDS_ALERT_REPEAT_MS * 2);
  expect(play).toHaveBeenCalledTimes(3);
});

it('para quando o pedido sai da fila e não insiste em pedido que voltou de etapa', () => {
  const { rerender } = setup(snapshot({}));
  rerender({ data: snapshot({ TODO: ['a'] }) });
  rerender({ data: snapshot({ MAKING: ['a'] }) });
  vi.advanceTimersByTime(KDS_ALERT_REPEAT_MS);
  expect(play).toHaveBeenCalledTimes(1);

  rerender({ data: snapshot({ TODO: ['a'] }) });
  vi.advanceTimersByTime(KDS_ALERT_REPEAT_MS);
  expect(play).toHaveBeenCalledTimes(2);
});
