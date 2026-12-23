import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PublicOrderHistory } from '@/components/storefront/public-order-history';
import {
  usePublicOrderHistoryStore,
  writePublicOrderHistory,
} from '@/stores/public-order-history-store';
import { usePublicOrderTrackingStore } from '@/stores/public-order-tracking-store';

const pushMock = vi.fn();
const toastMock = vi.hoisted(() =>
  Object.assign(vi.fn(), { success: vi.fn(), warning: vi.fn(), error: vi.fn() }),
);
vi.mock('sonner', () => ({ toast: toastMock }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

const storeProps = {
  storeId: 'store-a',
  storeSlug: 'loja-a',
  storeName: 'Loja A',
  timeZone: 'America/Sao_Paulo',
  whatsapp: '5511999990000',
  phone: '1133330000',
};

const TRACKING_TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => data.delete(key),
    setItem: (key, value) => data.set(key, value),
  };
}

const trackingState = {
  orderNumber: 42,
  modality: 'PICKUP' as const,
  status: 'PREPARING' as const,
  paymentStatus: 'PENDING' as const,
  version: 2,
  statusChangedAt: '2026-08-01T12:10:00.000Z',
  updatedAt: '2026-08-01T12:10:00.000Z',
  estimate: null,
  cancellationMessage: null,
};

describe('PublicOrderHistory', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: createMemoryStorage(),
    });
    vi.stubGlobal('fetch', fetchMock);
    usePublicOrderHistoryStore.setState({ storeId: null, storeSlug: null, orders: [] });
    usePublicOrderTrackingStore.setState({ byToken: {}, receivedAt: 0, failed: false });
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ orders: [trackingState] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('mostra pedidos lembrados somente depois de validar o token', async () => {
    writePublicOrderHistory(window.localStorage, 'store-a', 'loja-a', [
      {
        trackingToken: TRACKING_TOKEN,
        storeId: 'store-a',
        storeSlug: 'loja-a',
        createdAt: new Date().toISOString(),
      },
    ]);

    render(<PublicOrderHistory {...storeProps} />);

    expect(await screen.findByRole('heading', { name: 'Em andamento' })).toBeVisible();
    expect(screen.getByText('Pedido #42')).toBeVisible();
    expect(screen.getByText(/Em preparo/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Abrir pedido 42' })).toHaveAttribute(
      'href',
      `/loja-a/order/${TRACKING_TOKEN}`,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/orders/history',
      expect.objectContaining({ method: 'POST', cache: 'no-store' }),
    );
  });

  it('remove tokens expirados e informa que não há pedido disponível', async () => {
    writePublicOrderHistory(window.localStorage, 'store-a', 'loja-a', [
      {
        trackingToken: TRACKING_TOKEN,
        storeId: 'store-a',
        storeSlug: 'loja-a',
        createdAt: new Date().toISOString(),
      },
    ]);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ orders: [null] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    render(<PublicOrderHistory {...storeProps} />);

    await waitFor(() => expect(usePublicOrderHistoryStore.getState().orders).toEqual([]));
    expect(screen.queryByText('Pedido #42')).not.toBeInTheDocument();
  });

  it('mostra o estado vazio quando não há histórico opt-in', () => {
    render(<PublicOrderHistory {...storeProps} />);

    expect(
      screen.getByRole('heading', { name: 'Nenhum pedido por aqui ainda' }),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('permite limpar o histórico e anuncia a remoção', async () => {
    writePublicOrderHistory(window.localStorage, 'store-a', 'loja-a', [
      {
        trackingToken: TRACKING_TOKEN,
        storeId: 'store-a',
        storeSlug: 'loja-a',
        createdAt: new Date().toISOString(),
      },
    ]);

    render(<PublicOrderHistory {...storeProps} />);

    await screen.findByRole('heading', { name: 'Em andamento' });
    fireEvent.click(screen.getByRole('button', { name: 'Limpar pedidos lembrados' }));

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Pedidos lembrados removidos deste aparelho.',
      ),
    );
    expect(toastMock).toHaveBeenCalledWith(
      'Histórico limpo neste aparelho.',
      expect.objectContaining({ action: expect.objectContaining({ label: 'Desfazer' }) }),
    );

    const undo = toastMock.mock.calls[0]?.[1]?.action?.onClick as () => void;
    undo();
    await waitFor(() => expect(usePublicOrderHistoryStore.getState().orders).toHaveLength(1));
  });

  it('separa pedidos em andamento dos anteriores e mostra a previsão', async () => {
    const second = '9b0f7c3e-1d2a-4e5f-8a6b-7c8d9e0f1a2b';
    writePublicOrderHistory(window.localStorage, 'store-a', 'loja-a', [
      {
        trackingToken: TRACKING_TOKEN,
        storeId: 'store-a',
        storeSlug: 'loja-a',
        createdAt: new Date().toISOString(),
      },
      {
        trackingToken: second,
        storeId: 'store-a',
        storeSlug: 'loja-a',
        createdAt: new Date(Date.now() - 60_000).toISOString(),
      },
    ]);
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          orders: [
            {
              ...trackingState,
              forecast: {
                minAt: '2026-08-01T12:30:00.000Z',
                maxAt: '2026-08-01T12:45:00.000Z',
                scheduled: false,
              },
            },
            { ...trackingState, orderNumber: 43, status: 'DELIVERED' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(<PublicOrderHistory {...storeProps} />);

    expect(await screen.findByRole('heading', { name: 'Em andamento' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Pedidos anteriores' })).toBeVisible();
    expect(screen.getByText('Pronto entre 09:30 e 09:45')).toBeVisible();
    expect(screen.getByRole('button', { name: /Pedir de novo: pedido 43/ })).toBeVisible();
  });

  it('permite pedir novamente um pedido concluído e redireciona para a vitrine', async () => {
    writePublicOrderHistory(window.localStorage, 'store-a', 'loja-a', [
      {
        trackingToken: TRACKING_TOKEN,
        storeId: 'store-a',
        storeSlug: 'loja-a',
        createdAt: new Date().toISOString(),
      },
    ]);
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ orders: [{ ...trackingState, status: 'DELIVERED' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            readyItems: [
              {
                productId: 'prod-1',
                productName: 'X-Salada',
                basePrice: 2500,
                unitPrice: 2500,
                quantity: 2,
                notes: '',
                imageUrl: null,
                imageAssetId: null,
                selectedOptions: [],
                priceChanged: false,
              },
            ],
            issues: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    render(<PublicOrderHistory {...storeProps} />);

    const reorderButton = await screen.findByRole('button', {
      name: /Pedir de novo: pedido 42/i,
    });
    fireEvent.click(reorderButton);

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/loja-a?sacola=1'));
  });

  function remember(...tokens: string[]) {
    writePublicOrderHistory(
      window.localStorage,
      'store-a',
      'loja-a',
      tokens.map((trackingToken, index) => ({
        trackingToken,
        storeId: 'store-a',
        storeSlug: 'loja-a',
        createdAt: new Date(Date.now() - index * 60_000).toISOString(),
      })),
    );
  }
  const reply = (...orders: unknown[]) =>
    new Response(JSON.stringify({ orders }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  const forecast = {
    minAt: '2026-08-01T12:30:00.000Z',
    maxAt: '2026-08-01T12:45:00.000Z',
    scheduled: false,
  };

  it('ao voltar para a aba mostra os pedidos na hora e atualiza por trás', async () => {
    remember(TRACKING_TOKEN);
    const first = render(<PublicOrderHistory {...storeProps} />);
    expect(screen.getByText('Carregando seus pedidos…')).toBeInTheDocument();
    await screen.findByText('Em preparo');
    first.unmount();

    fetchMock.mockResolvedValue(reply({ ...trackingState, status: 'READY' }));
    render(<PublicOrderHistory {...storeProps} />);
    expect(screen.getByText('Em preparo')).toBeVisible();
    expect(screen.queryByText('Carregando seus pedidos…')).toBeNull();
    expect(await screen.findByText('Pronto para retirar')).toBeVisible();
  });

  it('mantém os pedidos na tela quando a atualização falha', async () => {
    remember(TRACKING_TOKEN);
    const first = render(<PublicOrderHistory {...storeProps} />);
    await screen.findByText('Em preparo');
    first.unmount();

    fetchMock.mockRejectedValue(new Error('sem rede'));
    render(<PublicOrderHistory {...storeProps} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível atualizar agora');
    expect(screen.getByText('Em preparo')).toBeVisible();
  });

  it('avisa o atraso e leva o número do pedido para o WhatsApp ou o telefone', async () => {
    remember(TRACKING_TOKEN);
    fetchMock.mockImplementation(async () =>
      reply({ ...trackingState, modality: 'DELIVERY', forecast, delay: 'LATE' }),
    );
    const view = render(<PublicOrderHistory {...storeProps} />);

    expect(await screen.findByText('Passou da previsão')).toBeVisible();
    expect(screen.getByText(/Era para chegar até 09:45/)).toBeVisible();
    const link = screen.getByRole('link', { name: 'Falar com a loja' });
    expect(link.getAttribute('href')).toContain('wa.me/5511999990000');
    expect(decodeURIComponent(link.getAttribute('href')!)).toContain('#42');

    view.rerender(<PublicOrderHistory {...storeProps} whatsapp={null} />);
    expect(screen.getByRole('link', { name: 'Falar com a loja' })).toHaveAttribute(
      'href',
      'tel:1133330000',
    );
  });

  it('separa o pedido parado e mostra o cancelado como cancelado', async () => {
    remember(TRACKING_TOKEN, '9b0f7c3e-1d2a-4e5f-8a6b-7c8d9e0f1a2b');
    fetchMock.mockResolvedValue(
      reply(
        { ...trackingState, forecast, delay: 'STALE' },
        { ...trackingState, orderNumber: 43, status: 'CANCELLED' },
      ),
    );
    render(<PublicOrderHistory {...storeProps} />);

    const stale = (await screen.findByRole('heading', { name: 'Sem atualização da loja' }))
      .parentElement!;
    expect(within(stale).getByRole('link', { name: 'Ver pedido 42' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Em andamento' })).toBeNull();
    const previous = screen.getByRole('heading', { name: 'Pedidos anteriores' }).parentElement!;
    expect(previous).toHaveTextContent('Cancelado');
  });

  it('mostra o Pix pendente e vira acompanhamento quando o servidor confirma', async () => {
    remember(TRACKING_TOKEN);
    const pixOrder = {
      ...trackingState,
      status: 'AWAITING_PAYMENT',
      totalCents: 4_540,
      pix: { creationStatus: 'CREATED', qrCode: 'pix-de-teste', remainingSeconds: 600 },
    };
    fetchMock.mockResolvedValue(reply(pixOrder));
    render(<PublicOrderHistory {...storeProps} />);

    expect(await screen.findByText('Falta pagar')).toBeVisible();
    expect(screen.getByText(/^(10:00|9:59)$/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copiar código Pix' })).toBeVisible();
    expect(await screen.findByRole('img', { name: 'QR Code Pix' })).toBeVisible();

    fetchMock.mockResolvedValue(reply({ ...trackingState, paymentStatus: 'PAID' }));
    act(() => void window.dispatchEvent(new Event('online')));
    expect(await screen.findByText('Em preparo')).toBeVisible();
    expect(screen.queryByText('Falta pagar')).toBeNull();
  });

  it('esconde o código quando o Pix vence', async () => {
    remember(TRACKING_TOKEN);
    fetchMock.mockResolvedValue(
      reply({
        ...trackingState,
        status: 'AWAITING_PAYMENT',
        pix: { creationStatus: 'CREATED', qrCode: 'pix-de-teste', remainingSeconds: 0 },
      }),
    );
    render(<PublicOrderHistory {...storeProps} />);

    expect(await screen.findByText('O Pix expirou')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Copiar código Pix' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Pedir de novo' })).toBeEnabled();
  });
});
