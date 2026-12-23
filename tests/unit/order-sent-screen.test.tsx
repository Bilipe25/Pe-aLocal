import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  pathname: '/loja/checkout',
  replace: vi.fn(),
  tracking: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: mocks.replace, refresh: vi.fn() }),
  usePathname: () => mocks.pathname,
}));
vi.mock('@/hooks/use-customer-order-tracking', () => ({
  useCustomerOrderTracking: mocks.tracking,
}));

import { CustomerOrderTracking } from '@/components/storefront/customer-order-tracking';
import { OrderSentHost } from '@/components/storefront/order-sent-host';
import {
  announceOrderChanged,
  completeSentOrder,
  dismissSentOrder,
  readSentOrder,
  rememberOrderCustomer,
  resetSentOrdersForTests,
  showSentOrder,
  type SentOrder,
} from '@/features/storefront/order-sent';

const order: SentOrder = {
  kind: 'SENT',
  publicToken: 'token-1',
  storeSlug: 'loja',
  orderPath: '/loja/order/token-1',
  menuPath: '/loja',
  orderNumber: 128,
  firstName: 'Ana',
  storeName: 'Loja Um',
  modality: 'DELIVERY',
  when: '30–50 min',
  scheduled: false,
  total: 'R$ 48,90',
  paymentLabel: 'em dinheiro',
  publicVapidKey: `B${'A'.repeat(86)}`,
};
const whatsapp = { phone: '85999999999', details: '*Itens*\n1x Suco', payment: null };
const subscription = {
  endpoint: 'https://push.example/id',
  toJSON: () => ({ endpoint: 'https://push.example/id', keys: { p256dh: 'p', auth: 'a' } }),
};
const pushManager = { getSubscription: vi.fn(), subscribe: vi.fn() };

function supportPush(permission: NotificationPermission = 'default') {
  Object.defineProperty(window, 'PushManager', { configurable: true, value: class {} });
  Object.defineProperty(window, 'Notification', {
    configurable: true,
    value: { permission, requestPermission: vi.fn().mockResolvedValue('granted') },
  });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager }) },
  });
}

describe('pedido enviado', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSentOrdersForTests();
    mocks.pathname = '/loja/checkout';
    pushManager.getSubscription.mockResolvedValue(null);
    pushManager.subscribe.mockResolvedValue(subscription);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ enabled: true }))),
    );
  });
  afterEach(() => {
    Reflect.deleteProperty(window, 'PushManager');
    Reflect.deleteProperty(window, 'Notification');
    vi.unstubAllGlobals();
  });

  it('não ocupa a tela sem pedido e aparece uma vez por pedido', async () => {
    render(<OrderSentHost />);
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => showSentOrder(order));
    expect(await screen.findByRole('dialog', { name: 'Valeu, Ana! Pedido enviado' })).toBeVisible();
    act(() => dismissSentOrder());
    act(() => showSentOrder({ ...order, kind: 'PAID' }));
    expect(readSentOrder()).toBeNull();
  });

  it('liga os avisos só depois do toque e confirma na própria linha', async () => {
    supportPush();
    render(<OrderSentHost />);
    act(() => showSentOrder(order));
    const enable = await screen.findByRole('button', { name: 'Ativar' });
    expect(screen.getByText('Saiba quando o pedido sair')).toBeVisible();
    expect(window.Notification.requestPermission).not.toHaveBeenCalled();
    fireEvent.click(enable);
    expect(await screen.findByText('Pronto, avisaremos neste aparelho')).toBeVisible();
    expect(fetch).toHaveBeenCalledWith(
      '/api/orders/track/token-1/push-subscription?storeSlug=loja',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it.each([
    ['sem suporte no aparelho', null],
    ['com avisos bloqueados', 'denied' as const],
  ])('não oferece avisos %s', async (_, permission) => {
    if (permission) supportPush(permission);
    render(<OrderSentHost />);
    act(() => showSentOrder(order));
    await screen.findByRole('dialog');
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByRole('button', { name: 'Ativar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Acompanhar pedido' })).toBeVisible();
  });

  it('o voltar do celular fecha a confirmação e fica no pedido', async () => {
    window.history.replaceState(null, '', '/loja/order/token-1');
    const { rerender } = render(<OrderSentHost />);
    act(() => showSentOrder(order));
    await screen.findByRole('dialog');
    mocks.pathname = '/loja/order/token-1';
    rerender(<OrderSentHost key="pedido" />);
    await screen.findByRole('dialog');
    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.pathname).toBe('/loja/order/token-1');
  });

  it('oferece mandar o pedido no WhatsApp da loja assim que os dados chegam', async () => {
    render(<OrderSentHost />);
    act(() => {
      rememberOrderCustomer('token-1', 'Ana Souza');
      showSentOrder({ ...order, whatsapp: 'LOADING' });
    });
    const link = await screen.findByRole('link', { name: 'Enviar pedido no WhatsApp' });
    expect(link).toHaveAttribute('aria-disabled', 'true');
    expect(link).not.toHaveAttribute('href');

    act(() => completeSentOrder('outro', whatsapp));
    expect(link).not.toHaveAttribute('href');
    act(() => completeSentOrder('token-1', whatsapp));
    expect(link).not.toHaveAttribute('aria-disabled');
    const url = new URL(link.getAttribute('href')!);
    expect(url.pathname).toBe('/5585999999999');
    expect(url.searchParams.get('text')).toContain('*Cliente:* Ana Souza');
  });

  it('loja sem WhatsApp não mostra o botão', async () => {
    render(<OrderSentHost />);
    act(() => showSentOrder(order));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
  });

  it('explica o agendado e o Pix que a loja ainda confere', async () => {
    render(<OrderSentHost />);
    act(() => showSentOrder({ ...order, scheduled: true, when: 'Sexta, 19:00 às 19:30' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Agendado paraSexta, 19:00 às 19:30');
    expect(dialog).toHaveTextContent('pode confirmar mais perto do horário');
    act(() => dismissSentOrder());
    act(() =>
      showSentOrder({ ...order, publicToken: 'token-2', kind: 'PIX_REPORTED', firstName: null }),
    );
    expect(await screen.findByRole('dialog', { name: 'Pedido enviado!' })).toHaveTextContent(
      'Loja Um vai conferir o Pix do pedido #128 antes de preparar.',
    );
  });
});

describe('Pix pago com o acompanhamento aberto', () => {
  const refresh = vi.fn();
  const state = {
    orderNumber: 128,
    modality: 'PICKUP' as const,
    status: 'AWAITING_PAYMENT' as string,
    paymentStatus: 'PENDING' as string,
    version: 1,
    statusChangedAt: '2026-07-22T12:05:00.000Z',
    updatedAt: '2026-07-22T12:06:00.000Z',
    estimate: null as null | { label: string; minAt: string; maxAt: string },
    cancellationMessage: null,
  };
  const paid = {
    ...state,
    status: 'PENDING',
    paymentStatus: 'PAID',
    estimate: {
      label: 'Previsão para retirada',
      minAt: '2026-07-22T12:35:00.000Z',
      maxAt: '2026-07-22T12:55:00.000Z',
    },
  };
  const page = (initial: typeof state | typeof paid, automatic = true) => (
    <>
      <CustomerOrderTracking
        publicToken="token-1"
        storeSlug="loja"
        storeName="Loja Um"
        channelName="canal"
        timeZone="America/Fortaleza"
        initialState={initial as never}
        automaticPayment={automatic}
        total={4890}
        whatsapp={whatsapp}
      />
      <OrderSentHost />
    </>
  );
  const answer = (value: unknown) =>
    mocks.tracking.mockReturnValue({
      state: value,
      expired: false,
      connection: 'connected',
      error: null,
      isRefreshing: false,
      refresh,
    });

  beforeEach(() => {
    vi.clearAllMocks();
    resetSentOrdersForTests();
    mocks.pathname = '/loja/order/token-1';
  });

  it('confirma quando o pagamento entra, com previsão e total', async () => {
    answer(state);
    const { rerender } = render(page(state));
    expect(readSentOrder()).toBeNull();
    act(() => announceOrderChanged('token-1'));
    expect(refresh).toHaveBeenCalledOnce();
    act(() => announceOrderChanged('outro'));
    expect(refresh).toHaveBeenCalledOnce();

    answer(paid);
    rerender(page(state));
    const dialog = await screen.findByRole('dialog', { name: 'Pagamento confirmado!' });
    expect(dialog).toHaveTextContent('Retirada09:35 – 09:55');
    expect(dialog).toHaveTextContent(/R\$\s48,90no Pix/);
    const link = screen.getByRole('link', { name: 'Enviar pedido no WhatsApp' });
    expect(decodeURIComponent(link.getAttribute('href')!)).toContain('Pix, pago pelo site');
  });

  it('não repete a confirmação para quem abre um pedido já pago', () => {
    answer(paid);
    render(page(paid));
    expect(readSentOrder()).toBeNull();
  });

  it('no Pix da loja, confirma ao informar, mas não quando a loja dá baixa depois', () => {
    answer(state);
    const { rerender } = render(page(state, false));
    answer({ ...paid, paymentStatus: 'PAID' });
    rerender(page(state, false));
    expect(readSentOrder()).toBeNull();

    resetSentOrdersForTests();
    answer(state);
    rerender(page(state, false));
    answer({ ...paid, paymentStatus: 'CUSTOMER_REPORTED_PAID' });
    rerender(page(state, false));
    expect(readSentOrder()).toMatchObject({ kind: 'PIX_REPORTED', total: expect.any(String) });
  });
});
