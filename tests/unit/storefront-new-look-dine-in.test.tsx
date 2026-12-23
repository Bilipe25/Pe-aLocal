import { cleanup, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  session: vi.fn(),
  order: vi.fn(),
  store: vi.fn(),
  quote: vi.fn(),
  cartQuote: vi.fn(),
  visit: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/server/services/dine-in-storefront.service', () => ({
  getDineInStorefrontContext: mocks.context,
}));
vi.mock('@/server/services/dining-table-session.service', () => ({
  getPublicDiningSession: mocks.session,
}));
vi.mock('@/server/queries/public-store', () => ({
  getPublicStoreShellBySlug: mocks.store,
  getPublicStoreBySlug: mocks.store,
}));
vi.mock('@/server/repositories/order.repository', () => ({ getOrderByPublicToken: mocks.order }));
vi.mock('@/lib/pusher/customer-channel', () => ({ privateCustomerOrderChannel: async () => 'c' }));
vi.mock('@/lib/web-push/config', () => ({ getPublicVapidKey: () => null }));
vi.mock('@/components/storefront/customer-order-tracking', () => ({
  CustomerOrderTracking: (props: { paymentShownAbove?: boolean }) => (
    <div data-testid="andamento" data-payment-above={String(Boolean(props.paymentShownAbove))} />
  ),
}));
vi.mock('@/components/storefront/online-pix-payment', () => ({
  OnlinePixPayment: () => <div data-testid="pix" />,
}));
vi.mock('@/features/orders/actions', () => ({ createDineInOrderAction: vi.fn() }));
vi.mock('@/features/dining-room/actions', () => ({
  getDiningVisitAction: mocks.visit,
  requestDiningServiceAction: vi.fn(),
}));
vi.mock('@/hooks/use-checkout-quote', () => ({ useCheckoutQuote: mocks.quote }));
vi.mock('@/components/storefront/mercado-pago-device-script', () => ({
  MercadoPagoDeviceScript: () => null,
}));

import DineInLayout from '@/app/q/[tableToken]/layout';
import DineInOrderPage from '@/app/q/[tableToken]/order/[token]/page';
import SessionPage from '@/app/q/s/[sessionToken]/page';
import { DineInCheckout } from '@/components/storefront/dine-in-checkout';
import { DineInUnavailable } from '@/components/storefront/dine-in-unavailable';
import { StorefrontThemeShell } from '@/components/storefront/storefront-theme-shell';
import { createDefaultCustomization } from '@/features/customization/domain/defaults';
import { getStorefrontThemeStyle, storefrontThemeClass } from '@/features/customization/theme';
import { useCartStore } from '@/stores/cart-store';

const config = createDefaultCustomization();
const store = {
  id: 'loja-1',
  slug: 'loja',
  name: 'Loja Teste',
  logoUrl: null,
  customization: { config, assets: {} },
};

const bill = {
  totalCents: 9_580,
  paidCents: 4_790,
  pendingCents: 4_790,
  orders: [
    { id: 'a', orderNumber: 41, status: 'DELIVERED', paid: true, totalCents: 4_790 },
    { id: 'b', orderNumber: 42, status: 'PREPARING', paid: false, totalCents: 4_790 },
  ],
};

function useLook(on: boolean) {
  vi.stubEnv('STOREFRONT_NEW_LOOK_SLUGS', on ? 'loja' : '');
}

const layout = (children: ReactNode = <p>conteúdo</p>) =>
  DineInLayout({ children, params: Promise.resolve({ tableToken: 'mesa' }) });

async function openSession(overrides: object = {}) {
  mocks.session.mockResolvedValue({
    state: 'OPEN',
    tableLabel: 'Mesa 04',
    storeName: 'Loja Teste',
    storeSlug: 'loja',
    continueOrderingHref: '/q/s/x/menu',
    publicOperationsEnabled: true,
    bill,
    ...overrides,
  });
  const page = await SessionPage({ params: Promise.resolve({ sessionToken: 'x' }) });
  // SessionTheme é assíncrono: resolve antes de montar.
  const element = page as React.ReactElement<object>;
  const type = element.type as unknown;
  return render(
    typeof type === 'function'
      ? await (type as (props: object) => Promise<ReactNode>)(element.props)
      : page,
  );
}

async function openOrder(pendingPix: boolean) {
  mocks.context.mockResolvedValue({ state: 'READY', store, table: { id: 't1', label: 'Mesa 04' } });
  mocks.order.mockResolvedValue({
    id: 'pedido',
    publicToken: 'token',
    orderNumber: 42,
    modality: 'DINE_IN',
    status: pendingPix ? 'AWAITING_PAYMENT' : 'PREPARING',
    diningTableId: 't1',
    diningTableLabelSnapshot: 'Mesa 04',
    diningTableSession: null,
    paymentStatus: 'PENDING',
    payment: pendingPix ? { provider: 'MERCADO_PAGO' } : null,
    mercadoPagoPayment: pendingPix
      ? { creationStatus: 'CREATED', qrCode: 'x', ticketUrl: null, expiresAt: null }
      : null,
    total: 4_790,
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    statusChangedAt: new Date(),
    store: { slug: 'loja', name: 'Loja Teste', timeZone: 'America/Sao_Paulo', settings: null },
  });
  return render(
    await DineInOrderPage({ params: Promise.resolve({ tableToken: 'mesa', token: 'token' }) }),
  );
}

function openCheckout(blocked = false) {
  mocks.quote.mockReturnValue({
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    quote: {
      canCheckout: !blocked,
      total: 4_790,
      issues: blocked ? [{ code: 'X', message: 'A loja está fechada agora.' }] : [],
      quoteFingerprint: 'f',
    },
  });
  useCartStore.getState().setStore('mesa-escopo', 'loja');
  useCartStore.getState().clearCart();
  for (const [productName, unitPrice] of [
    ['X-Bacon Artesanal', 2_990],
    ['Batata Frita Grande', 1_800],
  ] as const) {
    useCartStore.getState().addItem({
      productId: productName,
      productName,
      basePrice: unitPrice,
      unitPrice,
      quantity: 1,
      notes: '',
      selectedOptions: [],
    });
  }
  return render(
    <StorefrontThemeShell storeSlug="loja" config={config}>
      <DineInCheckout
        tableToken="mesa"
        tableLabel="Mesa 04"
        storeSlug="loja"
        storeName="Loja Teste"
        cartScopeId="mesa-escopo"
        paymentMethods={[
          { method: 'PIX', processing: 'ONLINE', publicKey: 'TEST' } as never,
          { method: 'CASH', processing: 'MANUAL' } as never,
          { method: 'CARD_IN_PERSON', processing: 'MANUAL' } as never,
        ]}
      />
    </StorefrontThemeShell>,
  );
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useLook(true);
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  mocks.store.mockResolvedValue(store);
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('visual novo na mesa', () => {
  it('liga o tema novo pela mesma chave da loja', async () => {
    mocks.context.mockResolvedValue({ state: 'READY', store });
    const { container } = render(await layout());
    const theme = container.querySelector('.storefront-theme')!;
    expect(theme).toHaveAttribute('data-store-look', 'new');
    expect(theme).toHaveAttribute('data-dine-in-context', 'true');
  });

  it('deixa a mesa das outras lojas exatamente como era', async () => {
    useLook(false);
    mocks.context.mockResolvedValue({ state: 'READY', store });
    const before = renderToStaticMarkup(
      <div
        className={`storefront-theme ${storefrontThemeClass(config)} storefront-button-${config.typography.buttonStyle} storefront-cart-${config.layout.cartPresentation.toLowerCase()} min-h-screen`}
        style={getStorefrontThemeStyle(config)}
        data-dine-in-context="true"
      >
        <p>conteúdo</p>
      </div>,
    );
    expect(renderToStaticMarkup(await layout())).toBe(before);
  });

  it('veste o aviso de mesa pausada só no visual novo', async () => {
    const warning = <DineInUnavailable state="DISABLED" storeName="Loja Teste" />;
    mocks.context.mockResolvedValue({ state: 'DISABLED', store });
    expect(render(await layout(warning)).container.querySelector('[data-store-look]')).toBeTruthy();
    cleanup();
    useLook(false);
    expect(render(await layout(warning)).container.querySelector('.storefront-theme')).toBeNull();
    cleanup();
    useLook(true);
    mocks.context.mockResolvedValue({ state: 'INVALID' });
    expect(render(await layout(warning)).container.querySelector('.storefront-theme')).toBeNull();
  });

  it('põe o Pix antes do andamento enquanto falta pagar', async () => {
    const { container } = await openOrder(true);
    const order = [...container.querySelectorAll('[data-testid]')].map((node) =>
      node.getAttribute('data-testid'),
    );
    expect(order).toEqual(['pix', 'andamento']);
    expect(container.querySelector('.storefront-page-bottom-safe')).toHaveClass(
      'storefront-order-page',
    );
    expect(screen.getByTestId('andamento')).toHaveAttribute('data-payment-above', 'true');
  });

  it('mantém a ordem antiga do pedido com a chave desligada', async () => {
    useLook(false);
    const { container } = await openOrder(true);
    const order = [...container.querySelectorAll('[data-testid]')].map((node) =>
      node.getAttribute('data-testid'),
    );
    expect(order).toEqual(['andamento', 'pix']);
    expect(container.querySelector('.storefront-order-page')).toBeNull();
    expect(screen.getByTestId('andamento')).toHaveAttribute('data-payment-above', 'false');
  });

  it('mostra a conta da mesa no tema da loja', async () => {
    const { container } = await openSession();
    expect(container.querySelector('[data-store-look="new"]')).toBeTruthy();
    expect(screen.getByText('Falta pagar')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Pedir a conta' })).toBeEnabled();
  });

  it('não busca a loja nem veste a conta com a chave desligada', async () => {
    useLook(false);
    const { container } = await openSession();
    expect(container.querySelector('.storefront-theme')).toBeNull();
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it('mantém o motivo do bloqueio ao finalizar na mesa', () => {
    openCheckout(true);
    expect(screen.getByText('A loja está fechada agora.')).toBeVisible();
    expect(screen.getByRole('button', { name: /Confirmar pedido/ })).toBeDisabled();
  });
});
