import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMutableActionQueue } from 'next/dist/client/components/app-router-instance';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { OrdersPanel } from '@/components/dashboard/orders-panel';

/*
 * Usa a fila real do Next: uma navegação descarta a server action em andamento e, até a
 * navegação terminar, a próxima ação fica presa atrás da descartada e nunca é enviada.
 */
type Payload = { type: 'server-action' | 'navigate' | 'restore'; name?: string };
type Queue = {
  action: (state: unknown, payload: Payload) => Promise<unknown>;
  dispatch: (payload: Payload, setState: () => void) => void;
};

// Só o empacotador do Next acha este módulo, que lê respostas da rede; a fila não precisa dele.
await vi.hoisted(async () => {
  const { default: Module } = await import('node:module');
  const loader = Module as unknown as {
    _resolveFilename: (id: string, ...rest: unknown[]) => string;
  };
  const resolve = loader._resolveFilename;
  loader._resolveFilename = (id, ...rest) =>
    resolve(id === 'react-server-dom-webpack/client' ? 'react' : id, ...rest);
});
const next = vi.hoisted(() => ({
  router: { push: vi.fn(), refresh: vi.fn(), replace: vi.fn() },
  searchParams: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard/orders',
  useRouter: () => next.router,
  useSearchParams: () => next.searchParams,
}));
vi.mock('@/hooks/use-orders', async (original) => ({
  ...(await original<object>()),
  useOrderBoard: () => ({ isPending: true, refetch: vi.fn() }),
  useOrderBoardTemporalSummary: () => ({}),
  useOrderNotificationSignals: () => undefined,
}));
vi.mock('@/hooks/use-order-realtime', () => ({ useOrderRealtime: () => 'connected' }));
vi.mock('@/hooks/use-order-notification-sound', () => ({
  useOrderNotificationSound: () => ({ enabled: true, isActivating: false }),
}));
vi.mock('@/features/printing/print-alerts', () => ({ PrintAlerts: () => null }));

let queue: Queue | undefined;
const sent: string[] = [];
const finish = new Map<string, () => void>();
const replaceState = window.history.replaceState;

function send(payload: Payload) {
  queue!.dispatch(payload, () => undefined);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  sent.length = 0;
  finish.clear();
  // O Next só aceita criar a fila uma vez por página.
  queue ??= createMutableActionQueue({} as never, null) as unknown as Queue;
  queue.action = async (state, { type, name }) => {
    if (type === 'restore') return state;
    const key = name ?? type;
    sent.push(key);
    await new Promise<void>((resolve) => finish.set(key, resolve));
    return state;
  };
  replaceState.call(window.history, null, '', '/dashboard/orders');
  next.router.replace.mockImplementation(() => send({ type: 'navigate' }));
  window.history.replaceState = (...args) => {
    send({ type: 'restore' });
    replaceState.apply(window.history, args);
  };
});

afterEach(async () => {
  for (const done of finish.values()) done();
  await vi.advanceTimersByTimeAsync(0);
  window.history.replaceState = replaceState;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function panel() {
  const props = {
    storeId: 'store-1',
    storeName: 'Loja Teste',
    schedule: { timeZone: 'America/Sao_Paulo', openingHours: [], scheduleExceptions: [] },
    initialLocalDate: '2026-12-28',
    authorizationScope: 'escopo',
    notificationBaseline: {},
    initialBoard: {},
  } as unknown as ComponentProps<typeof OrdersPanel>;
  return (
    <QueryClientProvider client={new QueryClient()}>
      <OrdersPanel {...props} />
    </QueryClientProvider>
  );
}

it('envia a ação tocada enquanto a página abre com outra leitura em andamento', async () => {
  send({ type: 'server-action', name: 'leitura' });
  render(panel());
  await act(() => vi.advanceTimersByTimeAsync(0));

  send({ type: 'server-action', name: 'aceitar' });
  for (const key of ['navigate', 'leitura']) {
    finish.get(key)?.();
    await act(() => vi.advanceTimersByTimeAsync(0));
  }

  expect(sent).toContain('aceitar');
  expect(window.location.search).toBe('?date=2026-12-28');
});

it('não mexe na fila quando o endereço já está certo', async () => {
  replaceState.call(window.history, null, '', '/dashboard/orders?date=2026-12-28');
  const patched = vi.spyOn(window.history, 'replaceState');
  render(panel());
  await act(() => vi.advanceTimersByTimeAsync(0));

  expect(patched).not.toHaveBeenCalled();
  expect(next.router.replace).not.toHaveBeenCalled();
});
