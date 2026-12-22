import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ query: vi.fn(), print: vi.fn() }));
vi.mock('@/features/orders/query-client', () => ({ runOrderQuery: mocks.query }));
vi.mock('@/features/printing/thermal-print', () => ({ printThermal: mocks.print }));

import { runAutoPrint } from '@/features/printing/auto-print-agent';
import { readPrintStation, rememberPrintStation } from '@/features/printing/print-station';

const ok = (data: unknown) => ({ success: true, data });
const finishes = () => mocks.query.mock.calls.filter(([name]) => name === 'printFinish');

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

describe('computador que imprime sozinho', () => {
  let claims: unknown[];
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    vi.stubGlobal('localStorage', memoryStorage());
    rememberPrintStation('store-1', 'station-1');
    mocks.print.mockResolvedValue(true);
    mocks.query.mockImplementation(async (name: string) =>
      name === 'printClaim' ? (claims.shift() ?? ok({ state: 'IDLE' })) : ok({ saved: true }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('espera a página assentar, imprime cada via uma vez e confirma cada uma', async () => {
    claims = [
      ok({
        state: 'PRINT',
        copies: ['KITCHEN', 'COURIER'],
        paperWidth: '58',
        ticket: { id: 'order-1', orderNumber: 7, delivery: {} },
      }),
    ];
    mocks.print.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const controller = new AbortController();
    const running = runAutoPrint('store-1', 'station-1', controller.signal);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(mocks.query).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(mocks.print).toHaveBeenCalledTimes(2);
    expect(mocks.print.mock.calls[0][1]).toBe('58');
    expect(finishes().map(([, input]) => [input.copy, input.printed])).toEqual([
      ['KITCHEN', true],
      ['COURIER', false],
    ]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mocks.print).toHaveBeenCalledTimes(2);
    controller.abort();
    await running;
  });

  it('para quando outro computador é escolhido', async () => {
    claims = [ok({ state: 'NOT_STATION' })];
    expect(readPrintStation('store-1')).toBe('station-1');
    const running = runAutoPrint('store-1', 'station-1', new AbortController().signal);
    await vi.advanceTimersByTimeAsync(7_000);
    await running;
    expect(readPrintStation('store-1')).toBeNull();
    expect(mocks.print).not.toHaveBeenCalled();
  });
});
