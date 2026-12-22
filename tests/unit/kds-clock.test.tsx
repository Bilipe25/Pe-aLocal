import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createKdsClock, KdsClockProvider, useKdsClockValue } from '@/components/kds/kds-clock';

const SERVER = new Date('2026-08-18T12:00:00.000Z').getTime();

beforeEach(() => {
  // O aparelho está três horas adiantado.
  vi.useFakeTimers({ now: SERVER + 3 * 3_600_000 });
});
afterEach(() => vi.useRealTimers());

it('conta pela hora do servidor, não pela do aparelho, e ignora demora pequena da rede', () => {
  const clock = createKdsClock(SERVER);
  const stop = clock.subscribe(() => undefined);
  vi.advanceTimersByTime(5_000);
  expect(clock.now()).toBe(SERVER + 5_000);

  clock.sync(SERVER + 4_000);
  expect(clock.now()).toBe(SERVER + 5_000);
  clock.sync(SERVER + 60_000);
  expect(clock.now()).toBe(SERVER + 60_000);
  stop();
  expect(vi.getTimerCount()).toBe(0);
});

it('só redesenha quem mudou, não a tela inteira a cada segundo', () => {
  const clock = createKdsClock(SERVER);
  const renders = { minute: 0, second: 0 };
  function Minute() {
    renders.minute += 1;
    return <>{useKdsClockValue((now) => Math.floor((now - SERVER) / 60_000))}</>;
  }
  function Second() {
    renders.second += 1;
    return <>{useKdsClockValue((now) => Math.floor((now - SERVER) / 1_000))}</>;
  }
  render(
    <KdsClockProvider clock={clock}>
      <Minute />
      <Second />
    </KdsClockProvider>,
  );
  const before = { ...renders };
  act(() => vi.advanceTimersByTime(1_000));
  act(() => vi.advanceTimersByTime(1_000));
  expect(renders).toEqual({ minute: before.minute, second: before.second + 2 });
});
