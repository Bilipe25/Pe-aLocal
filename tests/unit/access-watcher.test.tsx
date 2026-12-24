import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DashboardError from '@/app/(dashboard)/dashboard/error';
import ReportsError from '@/app/(dashboard)/dashboard/reports/error';
import { AccessWatcher } from '@/features/team/components/access-watcher';
import { AuthorizationError } from '@/server/errors';

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
const toast = vi.hoisted(() => ({ info: vi.fn() }));
const realtime = vi.hoisted(() => {
  const handlers = new Map<string, () => void>();
  return {
    handlers,
    subscribe: vi.fn(() => ({
      bind: (event: string, handler: () => void) => handlers.set(event, handler),
      unbind: (event: string) => handlers.delete(event),
    })),
    unsubscribe: vi.fn(),
  };
});
vi.mock('next/navigation', () => ({ useRouter: () => nav }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/pusher/client', () => ({
  isPusherConfigured: () => true,
  getPusherClient: () => realtime,
}));

const replace = vi.fn();
const fetchMock = vi.fn();
const answer = (status: number, body: unknown = {}) =>
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }));

async function announce(ms = 0) {
  await act(async () => {
    realtime.handlers.get('access-changed')!();
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('painel aberto quando o acesso muda', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('location', { pathname: '/dashboard/orders', search: '?a=1', replace });
    render(<AccessWatcher tenantId="t1" userId="u1" scope="u1:ATTENDANT" />);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('escuta só o canal da própria pessoa', () => {
    expect(realtime.subscribe).toHaveBeenCalledWith('private-team-access-t1.u1');
  });

  it('cobre a tela e sai quando a sessão acabou', async () => {
    answer(401);
    await announce(1_000);
    expect(screen.getByRole('alert')).toHaveTextContent('Saindo do painel');
    expect(replace).toHaveBeenCalledWith('/login?redirect=%2Fdashboard%2Forders%3Fa%3D1');
  });

  it('não derruba ninguém por uma falha passageira', async () => {
    answer(200, { tenantId: 't1', scope: 'u1:ATTENDANT' });
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 401 }));
    await announce(1_000);
    answer(500);
    await announce();
    fetchMock.mockRejectedValue(new Error('sem rede'));
    await announce();
    expect(replace).not.toHaveBeenCalled();
    expect(nav.refresh).not.toHaveBeenCalled();
  });

  it('sai da loja quando a pessoa com e-mail foi pausada ou removida', async () => {
    answer(403);
    await announce();
    expect(replace).toHaveBeenCalledWith('/access-pending');
  });

  it('com outras permissões, atualiza a tela e avisa uma vez', async () => {
    answer(200, { tenantId: 't1', scope: 'u1:ATTENDANT:orders=0' });
    await announce();
    await announce();
    expect(nav.refresh).toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledOnce();
    expect(replace).not.toHaveBeenCalled();
  });

  it('sem tempo real, percebe em até um minuto', async () => {
    answer(403);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(replace).toHaveBeenCalledWith('/access-pending');
  });
});

it('a tela sem permissão explica o motivo em vez de mostrar um erro', () => {
  const reset = vi.fn();
  render(<DashboardError error={new AuthorizationError()} reset={reset} />);
  expect(screen.getByText('Seu acesso não inclui esta tela')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();

  // Permissão devolvida com a tela aberta.
  act(() => void window.dispatchEvent(new Event('pedidolocal:access-changed')));
  expect(reset).toHaveBeenCalledOnce();
});

it('os relatórios também explicam a falta de acesso', () => {
  render(<ReportsError error={new AuthorizationError()} reset={vi.fn()} />);
  expect(screen.getByText('Seu acesso não inclui esta tela')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
});
