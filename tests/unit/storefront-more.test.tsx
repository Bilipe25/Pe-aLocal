import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorefrontFavorites } from '@/components/storefront/storefront-favorites';
import { StorefrontMore, type StorefrontMoreProps } from '@/components/storefront/storefront-more';
import { createDefaultCustomization } from '@/features/customization/domain/defaults';
import type { StoreWeekDay } from '@/features/stores/week-schedule';
import { useCartStore } from '@/stores/cart-store';
import { useFavoritesStore, writeFavorites } from '@/stores/favorites-store';

const mocks = vi.hoisted(() => ({
  routerPush: vi.fn(),
  share: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.routerPush }),
}));

vi.mock('sonner', () => ({
  toast: {
    error: mocks.toastError,
    success: mocks.toastSuccess,
  },
}));

const day = (name: string, hours: StoreWeekDay['hours'], isToday = false): StoreWeekDay => ({
  date: `2026-12-${name}`,
  name,
  hours,
  isToday,
  specialDate: null,
});

const baseProps: StorefrontMoreProps = {
  storeId: 'store-a',
  storeSlug: 'sabor-da-vila',
  storeName: 'Sabor da Vila',
  about: null,
  logoUrl: null,
  logoAssetId: null,
  coverUrl: null,
  coverAssetId: null,
  shareUrl: 'https://pedido.local/sabor-da-vila',
  phone: '(85) 99999-9999',
  whatsapp: '(85) 98888-7777',
  status: { tone: 'open', label: 'Aberta agora', detail: 'fecha à meia-noite' },
  week: [
    day('Sexta-feira', { open: '18:00', close: '02:00' }),
    day('Sábado', { open: '11:00', close: '00:00' }, true),
    day('Domingo', null),
  ],
  estimatedTime: '30–45 min',
  deliveryEnabled: true,
  pickupEnabled: true,
  minDeliveryFee: 500,
  minOrderValue: 2_500,
  address: {
    street: 'Rua das Flores',
    number: '123',
    complement: null,
    neighborhood: 'Centro',
    city: 'Fortaleza',
    state: 'CE',
    zipCode: '60000000',
  },
  payments: ['Pix', 'dinheiro', 'cartão no recebimento'],
};

const coupon = { code: 'VOLTA10', title: '10% de desconto', detail: 'Cupom válido até 31/12' };

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function resetFavoritesStorage() {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: createMemoryStorage(),
  });
  useFavoritesStore.setState({ storeId: null, productIds: [] });
}

function renderMore(props: Partial<StorefrontMoreProps> = {}) {
  return render(
    <div className="storefront-theme">
      <StorefrontMore {...baseProps} {...props} />
    </div>,
  );
}

const favoritesResponse = (count: number) =>
  Response.json({
    count,
    thumbnails: [{ id: 'product-1', name: 'X-Bacon', imageUrl: null, imageAssetId: null }],
  });

describe('aba Loja', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetFavoritesStorage();
    useCartStore.setState({ items: [], couponCode: null });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => favoritesResponse(url.split('%2C').length)),
    );
    Object.defineProperty(navigator, 'share', { configurable: true, value: mocks.share });
    mocks.share.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('apresenta a loja, os contatos e as informações', () => {
    renderMore();

    expect(screen.getByRole('heading', { name: 'Sabor da Vila', level: 1 })).toBeVisible();
    expect(screen.getByText('Aberta agora')).toBeVisible();
    expect(screen.getByText(/fecha à meia-noite/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute(
      'href',
      'https://wa.me/5585988887777',
    );
    expect(screen.getByRole('link', { name: 'Ligar' })).toHaveAttribute(
      'href',
      'tel:+5585999999999',
    );
    expect(screen.getByRole('link', { name: 'Mapa' })).toHaveAttribute(
      'href',
      expect.stringContaining('query=Rua%20das%20Flores'),
    );
    expect(screen.getByText('30–45 min')).toBeVisible();
    expect(screen.getByText('Entrega a partir de')).toBeVisible();
    expect(screen.getByText('Rua das Flores, 123')).toBeVisible();
    expect(screen.getByText('Retirada no local disponível')).toBeVisible();
    expect(screen.getByText('Pix, dinheiro ou cartão no recebimento')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Privacidade e seus dados' })).toHaveAttribute(
      'href',
      '/sabor-da-vila/privacidade',
    );
  });

  it('esconde o que a loja não cadastrou', () => {
    renderMore({
      phone: null,
      whatsapp: null,
      // A loja prefere não publicar a rua: bairro e cidade ficam, o mapa some.
      address: { neighborhood: 'Centro', city: 'Fortaleza', state: 'CE' },
      minOrderValue: 0,
      deliveryEnabled: false,
      payments: [],
    });

    expect(screen.queryByRole('link', { name: 'WhatsApp' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Ligar' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Mapa' })).toBeNull();
    expect(screen.getByText('Centro, Fortaleza - CE')).toBeVisible();
    expect(screen.queryByText('Pedido mínimo')).toBeNull();
    expect(screen.queryByText(/^Entrega/)).toBeNull();
    expect(screen.queryByText('Pagamento')).toBeNull();
    expect(screen.getByRole('button', { name: 'Compartilhar loja Sabor da Vila' })).toBeVisible();
  });

  it('cliente novo não vê fidelidade, cupom nem "Entrar"', async () => {
    renderMore();

    expect(screen.queryByText(/Falta/)).toBeNull();
    expect(screen.queryByRole('button', { name: /cupom/i })).toBeNull();
    expect(screen.queryByText(/Entrar|Em breve/)).toBeNull();
    expect(await screen.findByText('Toque no coração de um lanche para salvar aqui')).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('abre a semana no lugar, com o dia de hoje em destaque', () => {
    renderMore();
    const trigger = screen.getByRole('button', { name: /Horário/ });

    expect(trigger).toHaveTextContent('Hoje, das 11:00 às 00:00');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: 'Horários da semana' })).toBeNull();

    fireEvent.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const days = within(screen.getByRole('list', { name: 'Horários da semana' })).getAllByRole(
      'listitem',
    );
    expect(days).toHaveLength(3);
    expect(days[1]).toHaveTextContent('SábadoHoje11:00 às 00:00');
    expect(days[1]).toHaveAttribute('data-today');
    expect(days[2]).toHaveTextContent('DomingoFechada');
  });

  it('mostra bolinhas até 10 pedidos e barra acima disso', () => {
    const loyalty = (progress: number, requiredOrders: number) => ({
      cycle: { progress, requiredOrders, rewardLabel: 'X-Bacon grátis' },
      availableRewards: 0,
      nearestExpiryLabel: null,
    });
    const { container, unmount } = renderMore({ loyalty: loyalty(8, 10) });
    const link = screen.getByRole('link', { name: /Faltam 2 pedidos para X-Bacon grátis/ });
    expect(link).toHaveAttribute('href', '/sabor-da-vila/loyalty');
    expect(link).toHaveTextContent('8 de 10');
    expect(container.querySelectorAll('.storefront-shop-stamps > span')).toHaveLength(10);
    expect(container.querySelectorAll('[data-earned]')).toHaveLength(8);
    unmount();

    const long = renderMore({ loyalty: loyalty(11, 12) });
    expect(screen.getByRole('link', { name: /Falta 1 pedido para/ })).toBeVisible();
    expect(long.container.querySelector('.storefront-shop-stamps')).toBeNull();
    expect(long.container.querySelector('.storefront-shop-progress')).not.toBeNull();
  });

  it('avisa do prêmio pronto mesmo com o programa pausado', () => {
    renderMore({
      loyalty: { cycle: null, availableRewards: 1, nearestExpiryLabel: '3 de jan.' },
    });

    expect(screen.getByRole('link', { name: /Você ganhou um prêmio/ })).toHaveTextContent(
      'até 3 de jan.',
    );
    expect(screen.queryByText(/Falta/)).toBeNull();
  });

  it('"Usar" coloca o cupom na sacola uma vez só', () => {
    renderMore({ coupons: [coupon] });

    fireEvent.click(
      screen.getByRole('button', { name: 'Usar cupom de 10% de desconto na sacola' }),
    );

    expect(useCartStore.getState().couponCode).toBe('VOLTA10');
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      'Cupom guardado. Agora é só escolher seus itens.',
    );
    const applied = screen.getByRole('button', { name: /já está na sacola/ });
    fireEvent.click(applied);
    expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
  });

  it.each([1, 10])('mostra a contagem de %i favorito(s) com fotos', async (count) => {
    writeFavorites(
      window.localStorage,
      'store-a',
      Array.from({ length: count }, (_, index) => `product-${index + 1}`),
    );
    const { container } = renderMore();

    const link = await screen.findByRole('link', {
      name: count === 1 ? /1 produto salvo/ : /10 produtos salvos/,
    });
    expect(link).toHaveAttribute('href', '/sabor-da-vila/favorites');
    await waitFor(() => expect(container.querySelector('.storefront-shop-thumbs')).not.toBeNull());
  });

  it('não conta favorito que saiu do cardápio nem de outra loja', async () => {
    writeFavorites(window.localStorage, 'store-b', ['product-b']);
    writeFavorites(window.localStorage, 'store-a', ['product-1', 'removido']);
    vi.mocked(fetch).mockResolvedValue(favoritesResponse(1));
    renderMore();

    expect(await screen.findByRole('link', { name: /1 produto salvo/ })).toBeVisible();
  });

  it('leva à conta só quando ela funciona', () => {
    const { unmount } = renderMore({ account: 'available' });
    expect(screen.getByRole('link', { name: 'Entrar na minha conta' })).toHaveAttribute(
      'href',
      '/sabor-da-vila/orders#entrar',
    );
    unmount();
    renderMore({ account: 'verified' });
    expect(screen.getByRole('link', { name: 'Minha conta' })).toHaveAttribute(
      'href',
      '/sabor-da-vila/account',
    );
  });

  it('compartilha a URL canônica da loja', async () => {
    renderMore();

    fireEvent.click(screen.getByRole('button', { name: 'Compartilhar loja Sabor da Vila' }));

    await waitFor(() =>
      expect(mocks.share).toHaveBeenCalledWith({
        title: 'Sabor da Vila',
        text: 'Confira o cardápio de Sabor da Vila',
        url: 'https://pedido.local/sabor-da-vila',
      }),
    );
  });
});

describe('favoritos do storefront', () => {
  beforeEach(() => {
    resetFavoritesStorage();
  });

  it('mostra o estado vazio com retorno ao cardápio', async () => {
    render(
      <StorefrontFavorites
        storeId="store-a"
        storeSlug="sabor-da-vila"
        categories={[]}
        customization={createDefaultCustomization()}
      />,
    );

    expect(await screen.findByRole('heading', { name: 'Nenhum favorito ainda' })).toBeVisible();
    expect(screen.getByText(/Toque no coração de um produto/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver cardápio' })).toHaveAttribute(
      'href',
      '/sabor-da-vila',
    );
  });

  it('ignora produto removido sem quebrar a página', async () => {
    writeFavorites(window.localStorage, 'store-a', ['product-removed']);
    render(
      <StorefrontFavorites
        storeId="store-a"
        storeSlug="sabor-da-vila"
        categories={[]}
        customization={createDefaultCustomization()}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: 'Nenhum favorito disponível agora' }),
    ).toBeVisible();
  });
});
