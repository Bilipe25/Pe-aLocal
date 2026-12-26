import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OPEN_ORDER_EVENT } from '@/features/notifications/client';
import { NotificationBell } from '@/features/notifications/components/notification-bell';
import { NotificationList } from '@/features/notifications/components/notification-list';
import { NotificationsProvider } from '@/features/notifications/components/notifications-provider';
import type {
  NewOrderHighlight,
  NotificationItem,
  NotificationPage,
  NotificationSummary,
} from '@/features/notifications/types';

const mocks = vi.hoisted(() => ({
  pathname: '/dashboard',
  push: vi.fn(),
  summary: vi.fn(),
  page: vi.fn(),
  open: vi.fn(),
  read: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock('@/lib/pusher/client', () => ({
  isPusherConfigured: () => false,
  getPusherClient: vi.fn(),
}));
vi.mock('@/features/notifications/client', async (original) => ({
  ...(await original<typeof import('@/features/notifications/client')>()),
  fetchNotificationSummary: mocks.summary,
  fetchNotificationPage: mocks.page,
  openNotificationById: mocks.open,
  markNotificationsRead: mocks.read,
}));

const order = (orderNumber: number): NewOrderHighlight => ({
  notificationId: `n${orderNumber}`,
  orderId: `o${orderNumber}`,
  orderNumber,
  firstName: 'Ana',
  totalCents: 4990,
  modality: 'DELIVERY',
});
const summary = (value: Partial<NotificationSummary> = {}): NotificationSummary => ({
  unread: 0,
  pending: 0,
  news: 0,
  newOrders: [],
  banner: null,
  ...value,
});
const item = (value: Partial<NotificationItem>): NotificationItem => ({
  id: 'n1',
  kind: 'NEW_ORDER',
  title: 'Pedido #1052 esperando',
  body: null,
  occurredAt: new Date().toISOString(),
  read: false,
  resolved: false,
  needsAction: true,
  action: 'Ver pedido',
  href: '/dashboard/orders?order=o1',
  ...value,
});
const page = (value: Partial<NotificationPage> = {}): NotificationPage => ({
  pending: [],
  items: [],
  nextCursor: null,
  readAt: '2026-12-26T12:00:00.000Z',
  ...value,
});

let client: QueryClient;
function renderPanel(children = <NotificationBell />) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <NotificationsProvider storeId="loja" timeZone="America/Fortaleza" authorizationScope="ana">
        {children}
      </NotificationsProvider>
    </QueryClientProvider>,
  );
}
async function receive(value: NotificationSummary) {
  mocks.summary.mockResolvedValue(value);
  await act(() => client.invalidateQueries({ queryKey: ['notifications'] }));
}
const loaded = () =>
  waitFor(() => expect(client.getQueryData(['notifications', 'loja', 'summary'])).toBeDefined());
const hot = (container: HTMLElement) => container.querySelectorAll('.bell-face[data-hot]').length;
const swinging = (container: HTMLElement) =>
  container.querySelectorAll('.bell-face[data-arrived]').length;
const card = (name: string | RegExp) => screen.queryByRole('group', { name });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pathname = '/dashboard';
  mocks.summary.mockResolvedValue(summary());
  mocks.page.mockResolvedValue(page());
  mocks.open.mockResolvedValue({ state: 'open', href: null });
  mocks.read.mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

describe('sininho', () => {
  it('sem a central ligada, não aparece', () => {
    const { container } = render(<NotificationBell />);
    expect(container).toBeEmptyDOMElement();
  });

  it('diz quantas não lidas há e mostra até 9+', async () => {
    mocks.summary.mockResolvedValue(summary({ unread: 12 }));
    renderPanel();
    expect(await screen.findByRole('link', { name: 'Notificações, 12 não lidas' })).toHaveAttribute(
      'href',
      '/dashboard/notifications',
    );
    expect(screen.getAllByText('9+').length).toBeGreaterThan(0);
  });

  it('abre a janela e fecha com Esc', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /Notificações/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Notificações' });
    expect(await within(dialog).findByText('Tudo em dia')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('destaque de pedido novo', () => {
  it('ao recarregar volta laranja, sem repetir a entrada nem o cartão', async () => {
    mocks.summary.mockResolvedValue(summary({ unread: 1, newOrders: [order(1)] }));
    const { container } = renderPanel();
    await waitFor(() => expect(hot(container)).toBe(2));
    expect(swinging(container)).toBe(0);
    expect(card(/Pedido novo/)).toBeNull();
  });

  it('fatura e avaliação não acionam', async () => {
    const { container } = renderPanel();
    await loaded();
    await receive(summary({ unread: 3, pending: 1 }));
    expect(await screen.findByRole('link', { name: /3 não lidas/ })).toBeInTheDocument();
    expect(hot(container)).toBe(0);
    expect(card(/Pedido novo/)).toBeNull();
  });

  it('anima na chegada, anuncia uma vez e não tira o foco', async () => {
    const { container } = renderPanel(
      <>
        <NotificationBell />
        <input aria-label="Busca do PDV" />
      </>,
    );
    await loaded();
    await screen.findByRole('link', { name: /nenhuma não lida/ });
    screen.getByLabelText('Busca do PDV').focus();
    await receive(summary({ unread: 1, newOrders: [order(1)] }));

    const shown = await screen.findByRole('group', { name: 'Pedido novo #1' });
    expect(shown).toHaveTextContent(/Ana · R\$\s49,90 · Entrega/);
    expect(swinging(container)).toBe(2);
    expect(screen.getAllByRole('status').map((node) => node.textContent)).toEqual(['Pedido novo']);
    expect(screen.getByLabelText('Busca do PDV')).toHaveFocus();
  });

  it('vários em seguida viram um cartão só, sem reiniciar o balanço', async () => {
    const { container } = renderPanel();
    await loaded();
    await receive(summary({ newOrders: [order(1)] }));
    await screen.findByRole('group', { name: 'Pedido novo #1' });
    const face = container.querySelector('.bell-face');
    await receive(summary({ newOrders: [order(1), order(2), order(3)] }));
    const shown = await screen.findByRole('group', { name: '3 pedidos novos' });
    expect(screen.getAllByRole('group')).toHaveLength(1);
    expect(container.querySelector('.bell-face')).toBe(face);
    fireEvent.click(within(shown).getByRole('button', { name: 'Ver' }));
    expect(mocks.push).toHaveBeenCalledWith('/dashboard/orders');
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it('aberto em outro aparelho, para aqui; se houver outro pedido, continua', async () => {
    const { container } = renderPanel();
    await loaded();
    await receive(summary({ newOrders: [order(1), order(2)] }));
    await screen.findByRole('group', { name: '2 pedidos novos' });
    await receive(summary({ newOrders: [order(2)] }));
    await screen.findByRole('group', { name: 'Pedido novo #2' });
    expect(hot(container)).toBe(2);
    await receive(summary());
    await waitFor(() => expect(hot(container)).toBe(0));
    expect(card(/novo/)).toBeNull();
  });

  it('some em 6 segundos, mas espera quem está com o mouse nele', async () => {
    renderPanel();
    await loaded();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mocks.summary.mockResolvedValue(summary({ newOrders: [order(1)] }));
    await act(async () => {
      const refreshed = client.invalidateQueries({ queryKey: ['notifications'] });
      await vi.advanceTimersByTimeAsync(50);
      await refreshed;
      await vi.advanceTimersByTimeAsync(50);
    });
    const shown = card('Pedido novo #1')!;
    fireEvent.pointerEnter(shown);
    act(() => void vi.advanceTimersByTime(20_000));
    expect(card('Pedido novo #1')).not.toBeNull();
    fireEvent.pointerLeave(shown);
    act(() => void vi.advanceTimersByTime(5_900));
    expect(card('Pedido novo #1')).not.toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(card('Pedido novo #1')).toBeNull();
  });

  it('"Ver" na Central abre o pedido ali mesmo', async () => {
    mocks.pathname = '/dashboard/orders';
    const opened = vi.fn();
    window.addEventListener(OPEN_ORDER_EVENT, opened);
    renderPanel();
    await loaded();
    await receive(summary({ newOrders: [order(7)] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ver' }));
    expect(opened).toHaveBeenCalledOnce();
    expect((opened.mock.calls[0]![0] as CustomEvent).detail).toBe('o7');
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.open).toHaveBeenCalledWith('loja', 'n7');
    window.removeEventListener(OPEN_ORDER_EVENT, opened);
  });
});

describe('lista', () => {
  const list = <NotificationList surface="page" />;

  it('pendências em cima; ao abrir, leva ao lugar certo', async () => {
    mocks.summary.mockResolvedValue(summary({ unread: 2, pending: 1 }));
    mocks.page.mockResolvedValue(
      page({
        pending: [item({})],
        items: [
          item({
            id: 'n2',
            kind: 'REVIEW',
            title: 'Paulo deu nota 5',
            needsAction: false,
            action: null,
          }),
        ],
      }),
    );
    mocks.open.mockResolvedValue({ state: 'open', href: '/dashboard/orders?order=o1' });
    renderPanel(list);
    await screen.findByText('Paulo deu nota 5');
    expect(screen.getAllByRole('region').map((node) => node.getAttribute('aria-label'))).toEqual([
      'Precisam de você',
      'Hoje',
    ]);
    fireEvent.click(screen.getByRole('button', { name: /^Ver pedido/ }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/dashboard/orders?order=o1'));
  });

  it('explica quando outra pessoa já resolveu, sem sair da tela', async () => {
    mocks.page.mockResolvedValue(page({ pending: [item({})] }));
    mocks.open.mockResolvedValue({
      state: 'resolved',
      href: '/dashboard/orders?order=o1',
      message: 'Alguém da loja já resolveu este aviso.',
    });
    renderPanel(list);
    fireEvent.click(await screen.findByRole('button', { name: /^Ver pedido/ }));
    expect(await screen.findByText(/já resolveu/)).toBeInTheDocument();
    expect(mocks.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ver mesmo assim' }));
    expect(mocks.push).toHaveBeenCalledOnce();
  });

  it('marca lidas só até o que está na tela', async () => {
    mocks.summary.mockResolvedValue(summary({ unread: 1 }));
    mocks.page.mockResolvedValue(page({ pending: [item({})] }));
    renderPanel(list);
    await screen.findByText('Pedido #1052 esperando');
    const button = screen.getByRole('button', { name: 'Marcar lidas' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() =>
      expect(mocks.read).toHaveBeenCalledWith('loja', '2026-12-26T12:00:00.000Z'),
    );
  });

  it('mostra erro com nova tentativa', async () => {
    mocks.page.mockRejectedValue(new Error('x'));
    renderPanel(list);
    expect(
      await screen.findByRole('button', { name: 'Tentar de novo' }, { timeout: 4_000 }),
    ).toBeInTheDocument();
  });
});
