import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  consumer: vi.fn(),
  scope: vi.fn(),
  loyalty: vi.fn(),
  verificationReady: vi.fn(),
  push: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sessao' }) }) }));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  redirect: vi.fn(),
  usePathname: () => '/loja',
  useRouter: () => ({ push: mocks.push, replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/server/queries/public-store', () => ({
  getPublicStoreShellBySlug: async () => ({
    id: 'loja-1',
    tenantId: 'tenant-1',
    slug: 'loja',
    name: 'Loja Teste',
    timeZone: 'America/Sao_Paulo',
    logoUrl: null,
    customization: { assets: {} },
  }),
}));
vi.mock('@/server/services/consumer-auth.service', () => ({
  CONSUMER_SESSION_COOKIE: 'cliente',
  requireConsumerForStore: mocks.consumer,
  getConsumerStoreScope: mocks.scope,
}));
vi.mock('@/server/consumer-verification/provider', () => ({
  isConsumerVerificationReady: mocks.verificationReady,
  getConsumerVerificationMethod: () => 'email',
}));
vi.mock('@/server/services/loyalty.service', () => ({ getConsumerLoyaltyState: mocks.loyalty }));

import AccountPage from '@/app/[storeSlug]/(tabs)/account/page';
import LoyaltyPage from '@/app/[storeSlug]/(tabs)/loyalty/page';
import { ConsumerAuthPanel } from '@/components/storefront/consumer-auth-panel';
import { ConsumerOrderHistory } from '@/components/storefront/consumer-order-history';
import { PublicOrderHistory } from '@/components/storefront/public-order-history';
import { StorefrontBottomNav } from '@/components/storefront/storefront-bottom-nav';
import { StorefrontFavorites } from '@/components/storefront/storefront-favorites';
import { StorefrontLookProvider } from '@/components/storefront/storefront-look-context';
import { StorefrontMore } from '@/components/storefront/storefront-more';
import { createDefaultCustomization } from '@/features/customization/domain/defaults';
import { useCartStore } from '@/stores/cart-store';
import { useFavoritesStore } from '@/stores/favorites-store';
import { usePublicOrderHistoryStore } from '@/stores/public-order-history-store';
import type { PublicStorefrontCategoryDto } from '@/types/storefront';
import { AuthenticationError } from '@/server/errors';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

function inTheme(children: ReactNode, newLook = true) {
  return render(
    <div className="storefront-theme" data-store-look={newLook ? 'new' : undefined}>
      <StorefrontLookProvider newLook={newLook}>{children}</StorefrontLookProvider>
    </div>,
  );
}

const token = (index: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, '0')}`;

function tracking(orderNumber: number, status: string, overrides: object = {}) {
  return {
    orderNumber,
    modality: 'DELIVERY',
    status,
    paymentStatus: 'PENDING',
    version: 1,
    statusChangedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    estimate: null,
    cancellationMessage: null,
    totalCents: 4_790,
    itemsSummary: '1× X-Bacon Artesanal, 1× Refrigerante Lata',
    ...overrides,
  };
}

/** Pedidos lembrados no aparelho, com a resposta do servidor simulada. */
function openDeviceOrders(orders: (object | null)[] | 'erro' | 'carregando', newLook = true) {
  const count = Array.isArray(orders) ? orders.length : 1;
  usePublicOrderHistoryStore.setState({
    storeId: 'loja-1',
    storeSlug: 'loja',
    orders: Array.from({ length: count }, (_, index) => ({
      trackingToken: token(index),
      storeId: 'loja-1',
      storeSlug: 'loja',
      createdAt: new Date(Date.now() - index * 86_400_000).toISOString(),
    })),
  });
  // Mantém a lista acima: sem isto a tela relê o armazenamento vazio.
  usePublicOrderHistoryStore.setState({ setStore: vi.fn() });
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      orders === 'carregando'
        ? new Promise(() => {})
        : orders === 'erro'
          ? Promise.reject(new Error('sem rede'))
          : Promise.resolve({ ok: true, json: async () => ({ orders }) }),
    ),
  );
  return inTheme(<PublicOrderHistory storeId="loja-1" storeSlug="loja" />, newLook);
}

const accountOrder = {
  id: 'pedido-1',
  orderNumber: 41,
  status: 'DELIVERED',
  paymentStatus: 'PAID',
  modality: 'DINE_IN',
  total: 6_200,
  createdAt: '2026-12-10T22:00:00.000Z',
  trackingToken: token(9),
  items: [
    { productName: 'X-Salada', quantity: 2 },
    { productName: 'Batata Frita', quantity: 1 },
  ],
  _count: { items: 3 },
};

function openAccountOrders(newLook = true, linked = true) {
  return inTheme(
    <ConsumerOrderHistory
      storeId="loja-1"
      storeSlug="loja"
      linked={linked}
      customerName="Cliente Teste"
      active={
        linked
          ? [{ ...accountOrder, id: 'pedido-2', orderNumber: 42, status: 'OUT_FOR_DELIVERY' }]
          : []
      }
      previous={
        linked
          ? [accountOrder, { ...accountOrder, id: 'p3', orderNumber: 40, status: 'CANCELLED' }]
          : []
      }
      hasMore={linked}
      page={1}
    />,
    newLook,
  );
}

const storeInfo = {
  name: 'Loja Teste',
  description: null,
  slogan: null,
  aboutText: null,
  logoUrl: null,
  logoAssetId: null,
  availability: {
    acceptingOrders: true,
    state: 'OPEN' as const,
    reason: 'Aberta agora.',
    nextTransitionAt: null,
  },
  estimatedTime: null,
  minOrderValue: null,
  deliveryEnabled: true,
  pickupEnabled: true,
  minDeliveryFee: null,
  openingHours: [],
  address: null,
  acceptsPix: true,
  acceptsCash: true,
  acceptsCardOnDelivery: true,
  phone: '11999990000',
  whatsapp: '11999990000',
  shareUrl: 'https://pedido.local/loja',
};

function openMore(props: Partial<Parameters<typeof StorefrontMore>[0]> = {}, newLook = true) {
  return inTheme(
    <StorefrontMore
      storeId="loja-1"
      storeSlug="loja"
      storeName="Loja Teste"
      logoUrl={null}
      logoAssetId={null}
      shareUrl="https://pedido.local/loja"
      offerCount={2}
      hasVerifiedConsumer={false}
      storeInfo={storeInfo}
      {...props}
    />,
    newLook,
  );
}

const product = (id: string, name: string) => ({
  id,
  name,
  description: 'Pão, carne 160 g, queijo e molho da casa',
  basePrice: 2_990,
  startingPrice: 2_990,
  isFeatured: false,
  highlight: null,
  isSoldOut: false,
  tags: [],
  servesPeople: null,
  imageUrl: null,
  imageAssetId: null,
});

function openFavorites(ids: string[], newLook = true) {
  useFavoritesStore.setState({ storeId: 'loja-1', productIds: ids, setStore: vi.fn() });
  const categories = [
    { id: 'c', products: [product('p1', 'X-Bacon Artesanal'), product('p2', 'X-Salada')] },
  ] as unknown as PublicStorefrontCategoryDto[];
  return inTheme(
    <StorefrontFavorites
      storeId="loja-1"
      storeSlug="loja"
      categories={categories}
      customization={createDefaultCustomization()}
    />,
    newLook,
  );
}

const program = {
  requiredOrders: 8,
  minimumOrderValue: 3_000,
  rewardType: 'FREE_PRODUCT',
  rewardValue: null,
  percentageBasisPoints: null,
  maximumDiscountValue: null,
  freeProductNameSnapshot: 'Batata Frita',
};
const reward = {
  id: 'r1',
  ...program,
  rewardType: 'FIXED_DISCOUNT',
  value: 1_500,
  expiresAt: new Date('2027-01-20T12:00:00.000Z'),
};

async function openLoyalty(state: object, signedIn = true, newLook = true) {
  if (!signedIn) mocks.consumer.mockRejectedValue(new AuthenticationError('sem conta'));
  mocks.loyalty.mockResolvedValue({
    program,
    cycle: { ...program, progress: 5 },
    rewards: [],
    programActive: true,
    ...state,
  });
  return inTheme(await LoyaltyPage({ params: Promise.resolve({ storeSlug: 'loja' }) }), newLook);
}

async function openAccount() {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        sessions: [
          { id: 's1', deviceLabel: 'Chrome no Android', lastUsedAt: '2026-12-20', current: true },
          { id: 's2', deviceLabel: 'Safari no iPhone', lastUsedAt: '2026-12-11', current: false },
        ],
      }),
    }),
  );
  return inTheme(await AccountPage({ params: Promise.resolve({ storeSlug: 'loja' }) }));
}

const setHistoryStore = usePublicOrderHistoryStore.getState().setStore;
const setFavoritesStore = useFavoritesStore.getState().setStore;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', 'loja');
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  mocks.verificationReady.mockReturnValue(true);
  mocks.scope.mockResolvedValue({ entitlement: { consumerIdentityEnabled: true } });
  mocks.consumer.mockResolvedValue({
    consumer: {
      identityId: 'cliente-1',
      emailNormalized: 'cliente@exemplo.com',
      customer: { name: 'Cliente Teste' },
    },
    scope: { entitlement: { consumerConvenienceV2Enabled: true } },
  });
});

afterEach(() => {
  cleanup();
  usePublicOrderHistoryStore.setState({ setStore: setHistoryStore, orders: [] });
  useFavoritesStore.setState({ setStore: setFavoritesStore, productIds: [] });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('visual novo: pedidos', () => {
  it('mostra situação, previsão e um botão claro no pedido em andamento', async () => {
    openDeviceOrders([
      tracking(12, 'PREPARING', {
        estimate: {
          label: 'Chega',
          minAt: '2026-12-22T22:00:00.000Z',
          maxAt: '2026-12-22T22:20:00.000Z',
        },
      }),
      tracking(11, 'DELIVERED'),
    ]);

    const current = (await screen.findByText('Pedido #12')).closest('li')!;
    expect(current).toHaveTextContent('Em preparo');
    expect(current).toHaveTextContent(/Chega: \d{2}:00–\d{2}:20/);
    expect(within(current).getByRole('link', { name: 'Acompanhar pedido 12' })).toHaveAttribute(
      'href',
      `/loja/order/${token(0)}`,
    );
    const previous = screen.getByText('Pedido #11').closest('li')!;
    expect(within(previous).getByRole('button', { name: /Detalhes/ })).toBeVisible();
    expect(
      within(previous).getByRole('button', { name: 'Pedir de novo: pedido 11' }),
    ).toBeVisible();
  });

  it('chama para pagar quando falta o Pix e identifica o pedido da mesa', async () => {
    openDeviceOrders([tracking(15, 'AWAITING_PAYMENT', { modality: 'DINE_IN' })]);

    expect(await screen.findByRole('link', { name: 'Pagar pedido 15' })).toHaveTextContent(
      'Pagar pedido',
    );
    expect(screen.getByText(/· Mesa$/)).toBeVisible();
  });

  it('abre os detalhes dentro do tema da loja, para herdar cores e fontes', async () => {
    const { container } = openDeviceOrders([tracking(11, 'CANCELLED')]);
    fireEvent.click(await screen.findByRole('button', { name: /Detalhes do pedido 11/ }));

    const dialog = await screen.findByRole('dialog');
    expect(container.querySelector('.storefront-theme')).toContainElement(dialog);
  });

  it('usa o mesmo cartão para quem entrou na conta', () => {
    openAccountOrders();

    expect(screen.getByRole('link', { name: 'Acompanhar pedido 42' })).toBeVisible();
    const previous = screen.getByText('Pedido #41').closest('li')!;
    expect(previous).toHaveClass('storefront-order-card');
    expect(previous).toHaveTextContent('2× X-Salada, 1× Batata Frita, mais 1 item');
    expect(previous).toHaveTextContent('Mesa');
    expect(within(previous).getByRole('link', { name: 'Detalhes do pedido 41' })).toBeVisible();
  });

  it('abre a janela de entrar dentro do tema', async () => {
    const { container } = inTheme(
      <ConsumerAuthPanel storeSlug="loja" storeName="Loja Teste" verificationMethod="email" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ver todo meu histórico' }));
    expect(container.querySelector('.storefront-theme')).toContainElement(
      await screen.findByRole('dialog'),
    );
  });

  it('não muda a lista nem as janelas com a chave desligada', async () => {
    const { container } = openDeviceOrders([tracking(11, 'DELIVERED')], false);
    fireEvent.click(await screen.findByRole('button', { name: /Ver detalhes do pedido 11/ }));

    expect(container.querySelector('.storefront-order-card')).toBeNull();
    expect(container.querySelector('.storefront-public-order-history-item')).not.toBeNull();
    expect(container).not.toContainElement(await screen.findByRole('dialog'));
  });
});

describe('visual novo: favoritos', () => {
  it('troca "Opções" pelo "+" e mantém o coração para tirar da lista', () => {
    openFavorites(['p1']);
    expect(screen.queryByText('Opções')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar X-Bacon Artesanal à sacola' }));
    expect(mocks.push).toHaveBeenCalledWith('/loja#product-p1');
    expect(
      screen.getByRole('button', { name: 'Remover X-Bacon Artesanal dos favoritos' }),
    ).toBeVisible();
  });

  it('mantém "Opções" com a chave desligada', () => {
    openFavorites(['p1'], false);
    expect(screen.getByText('Opções')).toBeVisible();
  });
});

describe('visual novo: Mais, conta e fidelidade', () => {
  it('avisa que a entrada chega em breve sem oferecer um link que não funciona', () => {
    openMore({ consumerAccountPending: true });
    const row = screen.getByText('Entrar').closest('.storefront-more-row')!;
    expect(row).toHaveTextContent('Em breve');
    expect(row.closest('a')).toBeNull();
    expect(row).toHaveTextContent('Seus pedidos ficam guardados neste aparelho');
  });

  it('não promete conta em loja que não oferece, nem com a chave desligada', () => {
    const { unmount } = openMore({ consumerAccountPending: false });
    expect(screen.queryByText('Em breve')).toBeNull();
    unmount();
    openMore({ consumerAccountPending: true }, false);
    expect(screen.queryByText('Em breve')).toBeNull();
  });

  it('marca a fidelidade como "Em breve" só enquanto não dá para entrar', () => {
    const loyaltyState = { progress: 0, requiredOrders: 8, availableRewards: 0 };
    const { unmount } = openMore({ loyaltyState });
    expect(screen.getByRole('link', { name: /Fidelidade/ })).toHaveTextContent('Em breve');
    unmount();
    openMore({ loyaltyState, consumerAccountAvailable: true });
    expect(screen.getByRole('link', { name: /Fidelidade/ })).not.toHaveTextContent('Em breve');
  });

  it('leva quem já entrou à conta', () => {
    openMore({ hasVerifiedConsumer: true });
    expect(screen.getByRole('link', { name: /Minha conta/ })).toHaveAttribute(
      'href',
      '/loja/account',
    );
  });

  it('mostra a promessa da fidelidade com "Em breve" quando não dá para entrar', async () => {
    mocks.verificationReady.mockReturnValue(false);
    await openLoyalty({ cycle: null }, false);
    expect(screen.getByText('Em breve')).toBeVisible();
    expect(screen.getByText(/A cada 8 pedidos/)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Entrar' })).toBeNull();
  });

  it('mostra o benefício pronto para usar antes do progresso', async () => {
    const { container } = await openLoyalty({ rewards: [reward] });
    expect(screen.getByText(/R\$\s15,00 de desconto/)).toBeVisible();
    expect(container.textContent!.indexOf('Você ganhou!')).toBeLessThan(
      container.textContent!.indexOf('Seu progresso'),
    );
  });

  it('continua oferecendo a entrada quando ela funciona ou a chave está desligada', async () => {
    const { unmount } = await openLoyalty({ cycle: null }, false);
    expect(screen.getByRole('link', { name: 'Entrar' })).toBeVisible();
    unmount();
    vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', '');
    mocks.verificationReady.mockReturnValue(false);
    await openLoyalty({ cycle: null }, false, false);
    expect(screen.getByRole('link', { name: 'Entrar' })).toBeVisible();
  });

  it('marca só os pedidos já feitos no cartão de fidelidade', async () => {
    const { container } = await openLoyalty({});
    expect(container.querySelectorAll('.storefront-loyalty-stamps > span')).toHaveLength(8);
    expect(container.querySelectorAll('[data-earned]')).toHaveLength(5);
    expect(screen.getByText(/Faltam 3 pedidos/)).toBeVisible();
  });

  it('abre a conta com aparelhos conectados', async () => {
    await openAccount();
    await waitFor(() => expect(screen.getByText('Safari no iPhone')).toBeVisible());
    expect(screen.getByRole('navigation', { name: 'Opções da conta' })).toBeVisible();
  });
});

describe('visual novo: total na barra de baixo', () => {
  function openNav(couponCode: string | null, newLook = true) {
    useCartStore.getState().setStore('loja-1', 'loja');
    useCartStore.getState().clearCart();
    useCartStore.getState().addItem({
      productId: 'p1',
      productName: 'X-Bacon',
      basePrice: 2_990,
      unitPrice: 2_990,
      quantity: 1,
      notes: '',
      selectedOptions: [],
    });
    useCartStore.getState().setCouponCode(couponCode);
    inTheme(<StorefrontBottomNav storeId="loja-1" storeSlug="loja" />, newLook);
    return screen.getByRole('link', { name: /^Sacola/ });
  }

  it('mostra o total sem cupom e some com ele quando há cupom', () => {
    expect(openNav(null)).toHaveTextContent('29,90');
    cleanup();
    const link = openNav('ZE10');
    expect(link).toHaveTextContent('Sacola');
    expect(link).not.toHaveTextContent('29,90');
    expect(link).not.toHaveAccessibleName(/29,90/);
    cleanup();
    expect(openNav('ZE10', false)).toHaveTextContent('29,90');
  });
});
