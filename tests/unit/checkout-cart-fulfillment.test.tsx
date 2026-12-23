import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CheckoutForm } from '@/components/storefront/checkout-form';
import { readCheckoutDraft, writeCheckoutCartHandoff } from '@/lib/checkout/checkout-draft';
import { readLastFulfillment } from '@/lib/checkout/last-fulfillment';
import { clearPaymentReportToken } from '@/lib/orders/payment-report-token-memory';
import type { CartItem } from '@/stores/cart-store';
import { usePublicOrderHistoryStore } from '@/stores/public-order-history-store';
import type { CheckoutQuoteDto } from '@/types/storefront';

const PUBLIC_TOKEN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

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

const mocks = vi.hoisted(() => ({
  clearCart: vi.fn(),
  createOrderAction: vi.fn(),
  fetch: vi.fn(),
  push: vi.fn(),
  reportCheckoutAbandonment: vi.fn(),
  reportCheckoutConversionEvent: vi.fn(),
  reportCheckoutEvent: vi.fn(),
  setCouponCode: vi.fn(),
  setStore: vi.fn(),
  storageCleanup: vi.fn(),
  subscribeToCartStorage: vi.fn(),
}));

const cartItem: CartItem = {
  id: 'item-1',
  productId: 'd665460d-b4be-48e6-8cb2-33ab2e5cc8a1',
  productName: 'Produto',
  basePrice: 2_000,
  quantity: 1,
  notes: '',
  selectedOptions: [],
  unitPrice: 2_000,
};

const cartState = {
  items: [cartItem],
  storeId: 'store-1',
  couponCode: null as string | null,
  clearCart: mocks.clearCart,
  setCouponCode: mocks.setCouponCode,
  setStore: mocks.setStore,
};

const quote: CheckoutQuoteDto = {
  quoteFingerprint: 'a'.repeat(64),
  storeId: 'store-1',
  storeSlug: 'loja-1',
  lines: [
    {
      lineId: cartItem.id,
      productId: cartItem.productId,
      productName: cartItem.productName,
      imageUrl: null,
      imageAssetId: null,
      quantity: 1,
      notes: '',
      options: [],
      unitPrice: 2_000,
      itemTotal: 2_000,
    },
  ],
  subtotal: 2_000,
  discount: 0,
  deliveryFee: 500,
  total: 2_500,
  minOrderValue: 0,
  missingForMinimum: 0,
  deliveryZoneId: '4da03571-bffd-45ef-8c44-20686c487838',
  deliveryZoneName: 'Centro',
  estimatedMinMinutes: 30,
  estimatedMaxMinutes: 50,
  promisedFulfillmentMinAt: '2026-07-27T22:30:00.000Z',
  promisedFulfillmentMaxAt: '2026-07-27T22:50:00.000Z',
  coupon: null,
  issues: [],
  canCheckout: true,
};

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock('@/features/orders/actions', () => ({
  createOrderAction: mocks.createOrderAction,
}));
vi.mock('@/lib/checkout/telemetry', () => ({
  reportCheckoutAbandonment: mocks.reportCheckoutAbandonment,
  reportCheckoutConversionEvent: mocks.reportCheckoutConversionEvent,
  reportCheckoutEvent: mocks.reportCheckoutEvent,
}));
vi.mock('@/stores/cart-store', () => ({
  selectCartCouponCode: (state: typeof cartState) => state.couponCode,
  subscribeToCartStorage: mocks.subscribeToCartStorage,
  useCartStore: Object.assign(
    (selector: (state: typeof cartState) => unknown) => selector(cartState),
    { getState: () => cartState },
  ),
}));

const ZONE_ID = quote.deliveryZoneId!;
const OTHER_ID = 'b0d3b7a1-0000-4000-8000-000000000002';
const zone = (id: string, name: string, fee: number) => ({
  id,
  name,
  fee,
  estimatedTime: null,
  minOrderValue: null,
});

function renderCheckout(overrides: Partial<React.ComponentProps<typeof CheckoutForm>> = {}) {
  return render(
    <CheckoutForm
      storeId="store-1"
      storeSlug="loja-1"
      minOrderValue={0}
      deliveryEnabled
      pickupEnabled
      paymentConfig={{ methods: [{ method: 'PIX', processing: 'MANUAL' }] }}
      deliveryZones={[zone(ZONE_ID, 'Centro', 500), zone(OTHER_ID, 'Outros bairros', 800)]}
      cartFulfillment={{ pickupAddress: 'Rua da loja, 100', pickupMapHref: 'https://maps.test/' }}
      initialStep="fulfillment"
      storeCity="São Paulo"
      storeState="SP"
      {...overrides}
    />,
  );
}

const handOff = (modality: 'DELIVERY' | 'PICKUP', deliveryZoneId?: string) =>
  writeCheckoutCartHandoff(window.sessionStorage, 'store-1', { modality, deliveryZoneId });
const zoneSelect = () => screen.queryByRole('combobox', { name: 'Bairro ou região atendida' });
const modalityGroup = () => screen.queryByRole('group', { name: 'Modalidade de recebimento' });

describe('checkout com a escolha feita na sacola', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cartState.couponCode = null;
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      value: createMemoryStorage(),
    });
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: createMemoryStorage(),
    });
    vi.stubGlobal('fetch', mocks.fetch);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    window.scrollTo = vi.fn();
    clearPaymentReportToken(PUBLIC_TOKEN);
    usePublicOrderHistoryStore.setState({ storeId: 'store-1', storeSlug: 'loja-1', orders: [] });
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => quote,
    });
    mocks.createOrderAction.mockResolvedValue({
      success: true,
      data: {
        publicToken: PUBLIC_TOKEN,
        orderNumber: 1,
        paymentReportToken: null,
        onlinePaymentState: null,
      },
    });
    mocks.subscribeToCartStorage.mockReturnValue(mocks.storageCleanup);
  });

  it('mostra o bairro da sacola sem perguntar de novo e pede só o endereço', async () => {
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();

    expect(await screen.findByText('Centro')).toBeVisible();
    // Enquanto confirma, não mostra um total sem a taxa que a sacola já somou.
    expect(screen.getByText('Calculando…')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Entrega' })).toBeVisible();
    expect(modalityGroup()).toBeNull();
    expect(zoneSelect()).toBeNull();
    expect(screen.getByRole('textbox', { name: /CEP/ })).toBeVisible();
    expect(await screen.findByText(/Taxa de R\$\s5,00/)).toBeVisible();
    const body = JSON.parse(mocks.fetch.mock.calls.at(-1)![1].body as string);
    expect(body).toMatchObject({ modality: 'DELIVERY', deliveryZoneId: ZONE_ID });
  });

  it('a escolha da sacola vale mais que um endereço antigo do checkout', async () => {
    handOff('PICKUP', ZONE_ID);
    renderCheckout({ initialModality: 'DELIVERY' });

    expect(await screen.findByText('Rua da loja, 100')).toBeVisible();
    expect(screen.getByText(/Este pedido não será entregue/)).toBeVisible();
    expect(screen.getByRole('link', { name: /Ver mapa/ })).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Rua' })).toBeNull();
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalled());
    const body = JSON.parse(mocks.fetch.mock.calls.at(-1)![1].body as string);
    expect(body.modality).toBe('PICKUP');
    expect(body).not.toHaveProperty('deliveryZoneId');
  });

  it('"Trocar" abre as opções aqui mesmo, sem apagar o que foi digitado, e avisa a sacola', async () => {
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Rua' }), {
      target: { value: 'Rua das Flores' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Trocar entrega ou retirada' }));

    expect(modalityGroup()).toBeVisible();
    fireEvent.change(zoneSelect()!, { target: { value: OTHER_ID } });
    expect(zoneSelect()).toHaveValue(OTHER_ID);
    expect(screen.getByRole('textbox', { name: 'Rua' })).toHaveValue('Rua das Flores');
    await waitFor(() =>
      expect(readCheckoutDraft(window.sessionStorage, 'store-1')).toMatchObject({
        deliveryZoneId: OTHER_ID,
      }),
    );
  });

  it('pergunta aqui quando o bairro da sacola não existe mais', async () => {
    handOff('DELIVERY', 'regiao-removida');
    renderCheckout();
    await waitFor(() => expect(mocks.setStore).toHaveBeenCalled());
    expect(screen.getByRole('heading', { name: 'Como quer receber?' })).toBeVisible();
    expect(zoneSelect()).toHaveValue('');
  });

  it('com a chave desligada, continua perguntando como hoje', async () => {
    handOff('DELIVERY', ZONE_ID);
    renderCheckout({ cartFulfillment: undefined });
    await waitFor(() => expect(zoneSelect()).toHaveValue(ZONE_ID));
    expect(modalityGroup()).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Como quer receber?' })).toBeVisible();
  });

  it.each([
    ['ligada', true],
    ['desligada', false],
  ])('depois do pedido, chave %s: lembra o jeito de receber = %s', async (_name, on) => {
    handOff('PICKUP', ZONE_ID);
    renderCheckout({
      initialStep: 'identification',
      ...(on ? {} : { cartFulfillment: undefined }),
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome' }), {
      target: { value: 'Cliente Teste' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Celular' }), {
      target: { value: '11999999999' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Continuar/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Continuar para pagamento/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Revisar pedido/ }));
    const confirm = await screen.findByRole('button', { name: /Enviar pedido/ });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await waitFor(() => expect(mocks.createOrderAction).toHaveBeenCalledOnce());
    const payload = mocks.createOrderAction.mock.calls[0]![1];
    expect(payload.modality).toBe('PICKUP');
    expect(payload.deliveryZoneId).toBeUndefined();
    await screen.findByText(/Pedido #1 enviado/i);
    expect(readLastFulfillment('store-1')).toEqual(
      on ? { modality: 'PICKUP', deliveryZoneId: ZONE_ID } : null,
    );
  });
});
