import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  NotificationsProvider,
  useNotifications,
} from '@/features/notifications/components/notifications-provider';

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, () => void>(),
  release: vi.fn(),
  summary: vi.fn(),
  opened: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard/orders',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/lib/pusher/client', () => ({ isPusherConfigured: () => true }));
vi.mock('@/lib/pusher/store-channel', () => ({
  subscribeStoreChannel: () => ({
    channel: {
      bind: (name: string, run: () => void) => mocks.handlers.set(name, run),
      unbind: (name: string) => mocks.handlers.delete(name),
    },
    release: mocks.release,
  }),
}));
vi.mock('@/features/notifications/client', async (original) => ({
  ...(await original<typeof import('@/features/notifications/client')>()),
  fetchNotificationSummary: mocks.summary,
  markOrderOpened: mocks.opened,
}));

function Probe() {
  const { orderOpened } = useNotifications()!;
  return <button onClick={() => orderOpened('o1')}>Abrir</button>;
}
function open() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NotificationsProvider storeId="loja" timeZone="America/Fortaleza" authorizationScope="ana">
        <Probe />
      </NotificationsProvider>
    </QueryClientProvider>,
  );
}

describe('central em tempo real', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    mocks.summary.mockResolvedValue({ unread: 0, pending: 0, news: 0, newOrders: [] });
  });

  it.each(['notifications-changed', 'new-order', 'order-updated', 'payment-updated'])(
    'relê com o sinal %s',
    async (signal) => {
      open();
      await waitFor(() => expect(mocks.summary).toHaveBeenCalledTimes(1));
      act(() => mocks.handlers.get(signal)!());
      await waitFor(() => expect(mocks.summary).toHaveBeenCalledTimes(2));
    },
  );

  it('vários sinais juntos fazem uma leitura só, e a volta da conexão também relê', async () => {
    const view = open();
    await waitFor(() => expect(mocks.summary).toHaveBeenCalledTimes(1));
    act(() => {
      mocks.handlers.get('pusher:subscription_succeeded')!();
      mocks.handlers.get('new-order')!();
      mocks.handlers.get('order-updated')!();
    });
    await waitFor(() => expect(mocks.summary).toHaveBeenCalledTimes(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(mocks.summary).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(mocks.handlers.size).toBe(0);
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it('abrir o pedido pela Central avisa o servidor e relê, mesmo com erro', async () => {
    open();
    await waitFor(() => expect(mocks.summary).toHaveBeenCalledTimes(1));
    mocks.opened.mockRejectedValue(new Error('sem internet'));
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(mocks.opened).toHaveBeenCalledWith('loja', 'o1');
    await waitFor(() => expect(mocks.summary).toHaveBeenCalledTimes(2));
  });
});
