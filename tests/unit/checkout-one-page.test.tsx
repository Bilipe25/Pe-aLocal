import { clearVisitorMemory } from '@/lib/checkout/visitor-memory';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { readSentOrder, resetSentOrdersForTests } from '@/features/storefront/order-sent';
import { OrderSentHost } from '@/components/storefront/order-sent-host';
import { CheckoutForm } from '@/components/storefront/checkout-form';
import type { CartFulfillmentOptions } from '@/features/storefront/cart-fulfillment';
import {
  readCheckoutDraft,
  writeCheckoutCartHandoff,
  writeCheckoutDraft,
} from '@/lib/checkout/checkout-draft';
import { readLastFulfillment } from '@/lib/checkout/last-fulfillment';
import { resetCartQuoteForTests } from '@/lib/checkout/quote-handoff';
import {
  readSavedCustomer,
  SAVED_CUSTOMER_TTL_MS,
  writeSavedCustomer,
} from '@/lib/checkout/saved-customer';
import {
  clearPaymentReportToken,
  readPaymentReportToken,
} from '@/lib/orders/payment-report-token-memory';
import type { CartItem } from '@/stores/cart-store';
import {
  readPublicOrderHistory,
  usePublicOrderHistoryStore,
} from '@/stores/public-order-history-store';
import type { CustomerRecognitionResult } from '@/types/customer-recognition';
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
  replace: vi.fn(),
  pathname: '/loja-1/checkout',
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
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
  usePathname: () => mocks.pathname,
}));
vi.mock('@/lib/checkout/send-order', () => ({ sendOrder: mocks.createOrderAction }));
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

const OPTIONS: CartFulfillmentOptions = {
  deliveryEnabled: true,
  pickupEnabled: true,
  deliveryFeeMode: 'ZONES',
  deliveryZones: [zone(ZONE_ID, 'Centro', 500), zone(OTHER_ID, 'Batel', 800)],
  minDeliveryFee: 500,
  minOrderValue: 0,
  estimatedTime: '30–50 min',
  pickupAddress: 'Rua da loja, 100',
  pickupMapHref: null,
};

type Recognized = Extract<CustomerRecognitionResult, { recognized: true }>;
const REFERENCE = 'r'.repeat(43);
const known: Recognized = {
  recognized: true,
  maskedName: 'Marina S***',
  maskedPhone: '(11) *****-**51',
  maskedAddresses: [
    {
      opaqueReference: REFERENCE,
      label: 'Casa',
      maskedAddress: 'Rua D*** F***, nº *** — Centro',
      isDefault: true,
      requiresDeliveryZoneSelection: false,
    },
  ],
};

/** Região que o servidor diz atender o endereço salvo. */
let savedZone: { id: string; name: string; fee: number };
let changeQuote: (next: CheckoutQuoteDto, body: Record<string, unknown>) => CheckoutQuoteDto;
let byDevice: Promise<CustomerRecognitionResult>;
let byPhone: CustomerRecognitionResult;

function answerQuote(body: Record<string, unknown>) {
  const pickup = body.modality === 'PICKUP';
  const chosen = body.savedAddressReference
    ? savedZone
    : OPTIONS.deliveryZones.find((candidate) => candidate.id === body.deliveryZoneId);
  const deliveryFee = pickup ? 0 : (chosen?.fee ?? 0);
  return changeQuote(
    {
      ...quote,
      deliveryFee,
      deliveryZoneId: pickup ? null : (chosen?.id ?? null),
      deliveryZoneName: pickup ? null : (chosen?.name ?? null),
      total: quote.subtotal + deliveryFee,
    },
    body,
  );
}

async function answer(url: string, init: RequestInit = {}) {
  const json = (value: unknown) => ({ ok: true, json: async () => value });
  if (url.includes('/recognition')) {
    if (init.method === 'POST') return json(byPhone);
    if (init.method === 'DELETE') return json({ invalidated: true });
    if (init.method === 'PATCH') {
      const patch = JSON.parse(init.body as string);
      return json(
        patch.action === 'CONFIRM_ADDRESS'
          ? { confirmed: true, mode: 'SAVED_ADDRESS', opaqueReference: patch.opaqueReference }
          : { confirmed: true, mode: 'NEW_ADDRESS' },
      );
    }
    return json(await byDevice);
  }
  return json(answerQuote(JSON.parse(init.body as string)));
}

const calls = (part: string, method: string) =>
  mocks.fetch.mock.calls.filter(
    ([url, init]) => String(url).includes(part) && (init?.method ?? 'GET') === method,
  );
const lastQuote = () => JSON.parse(calls('/quote', 'POST').at(-1)![1].body as string);

function renderCheckout(overrides: Partial<React.ComponentProps<typeof CheckoutForm>> = {}) {
  return render(
    <CheckoutForm
      storeId="store-1"
      storeSlug="loja-1"
      minOrderValue={0}
      deliveryEnabled
      pickupEnabled
      paymentConfig={{
        methods: [
          { method: 'PIX', processing: 'MANUAL' },
          { method: 'CASH', processing: 'MANUAL' },
        ],
      }}
      deliveryZones={OPTIONS.deliveryZones}
      fulfillmentOptions={OPTIONS}
      storeCity="São Paulo"
      storeState="SP"
      {...overrides}
    />,
  );
}

const handOff = (modality: 'DELIVERY' | 'PICKUP', deliveryZoneId?: string) =>
  writeCheckoutCartHandoff(window.sessionStorage, 'store-1', { modality, deliveryZoneId });
const field = (name: string | RegExp) => screen.getByRole('textbox', { name });
const type = (name: string | RegExp, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const sendButton = () => screen.getByRole('button', { name: /^Enviar pedido/ });
const readyToSend = (total: RegExp) =>
  waitFor(() => {
    expect(sendButton()).toHaveTextContent(total);
    expect(sendButton()).toBeEnabled();
  });
function fillCustomer() {
  type('Nome', 'Cliente Teste');
  type('WhatsApp', '11999999951');
}
function fillAddress() {
  type('CEP', '80000000');
  type('Rua', 'Rua das Flores');
  type('Número', '120');
}

async function readyToSendAfterName() {
  fillCustomer();
  await readyToSend(/20,00/);
}

describe('finalizar pedido', () => {
  beforeEach(() => {
    clearVisitorMemory();
    resetCartQuoteForTests();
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
    resetSentOrdersForTests();
    usePublicOrderHistoryStore.setState({ storeId: 'store-1', storeSlug: 'loja-1', orders: [] });
    savedZone = { id: ZONE_ID, name: 'Centro', fee: 500 };
    changeQuote = (next) => next;
    byDevice = Promise.resolve({ recognized: false, message: '' });
    byPhone = { recognized: false, message: '' };
    mocks.fetch.mockImplementation(answer);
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

  it('primeiro pedido: preenche tudo na mesma tela e envia uma vez só', async () => {
    handOff('DELIVERY', ZONE_ID);
    const url = window.location.href;
    renderCheckout();
    fillCustomer();
    fillAddress();
    await readyToSend(/25,00/);
    expect(screen.getByText('Entrega em Rua das Flores, 120')).toBeVisible();

    fireEvent.click(sendButton());
    fireEvent.click(sendButton());
    await waitFor(() => expect(mocks.createOrderAction).toHaveBeenCalled());
    await screen.findByText('Abrindo o Pix…');
    expect(mocks.createOrderAction).toHaveBeenCalledOnce();
    expect(mocks.createOrderAction.mock.calls[0]![1]).toMatchObject({
      identityMode: 'VISITOR',
      customerName: 'Cliente Teste',
      modality: 'DELIVERY',
      deliveryZoneId: ZONE_ID,
      deliveryAddress: { postalCode: '80000000', street: 'Rua das Flores', number: '120' },
      saveCustomerData: true,
      paymentMethod: 'PIX',
    });
    expect(window.location.href).toBe(url);
  });

  it('diz o que falta, marca os campos e leva até o primeiro, sem enviar', async () => {
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();
    expect(await screen.findByText('Faltam nome, WhatsApp e endereço.')).toBeVisible();
    fireEvent.click(sendButton());

    expect(await screen.findByText('Falta: nome, WhatsApp, endereço.')).toBeVisible();
    expect(field('Nome')).toHaveAttribute('aria-invalid', 'true');
    expect(field('Rua')).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(field('Nome')).toHaveFocus());
    expect(mocks.createOrderAction).not.toHaveBeenCalled();
  });

  it('o rodapé tem só o botão de envio: o pagamento se troca no próprio cartão', async () => {
    const { container } = renderCheckout();
    await screen.findByRole('button', { name: /Enviar pedido/ });
    expect(container.querySelectorAll('.storefront-finish-bar button')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: /Dinheiro/ })).toBeInTheDocument();
  });

  it('Enter em um campo não envia o pedido', async () => {
    handOff('PICKUP');
    const { container } = renderCheckout();
    fillCustomer();
    await readyToSend(/20,00/);
    fireEvent.submit(container.querySelector('form')!);
    expect(mocks.createOrderAction).not.toHaveBeenCalled();
  });

  it('CEP pela metade não esconde o total nem vai para a cotação', async () => {
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();
    await readyToSend(/25,00/);
    type('CEP', '80000');
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(sendButton()).toHaveTextContent(/25,00/);
    expect(lastQuote()).not.toHaveProperty('deliveryPostalCode');
  });

  it('CEP fora da área aparece no próprio campo e impede o envio', async () => {
    const message = 'O CEP informado não pertence à região escolhida.';
    changeQuote = (next, body) =>
      body.deliveryPostalCode
        ? {
            ...next,
            deliveryFee: 0,
            deliveryZoneId: null,
            total: next.subtotal,
            canCheckout: false,
            issues: [{ code: 'OUTSIDE_DELIVERY_AREA', message }],
          }
        : next;
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();
    fillCustomer();
    fillAddress();
    expect(await screen.findByText(message)).toBeVisible();
    expect(field('CEP')).toHaveAttribute('aria-invalid', 'true');
    // Sem entrega confirmada, o botão não promete um total.
    expect(sendButton()).toHaveTextContent(/^Enviar pedido$/);
    expect(screen.getByText('Confira o CEP da entrega.')).toBeVisible();
    fireEvent.click(sendButton());
    await waitFor(() => expect(field('CEP')).toHaveFocus());
    expect(mocks.createOrderAction).not.toHaveBeenCalled();
  });

  it('trocar para retirada não apaga o que foi digitado e avisa a sacola', async () => {
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();
    fillAddress();
    fireEvent.click(screen.getByRole('button', { name: /^Trocar/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Retirada/ }));
    expect(screen.getByText('Você vai retirar na loja')).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Rua' })).toBeNull();
    await waitFor(() =>
      expect(readCheckoutDraft(window.sessionStorage, 'store-1')).toMatchObject({
        modality: 'PICKUP',
        deliveryZoneId: ZONE_ID,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Entrega' }));
    expect(field('Rua')).toHaveValue('Rua das Flores');
  });

  it('mantém o preenchimento só na aba ao voltar da sacola', async () => {
    handOff('DELIVERY', ZONE_ID);
    const first = renderCheckout();
    fillCustomer();
    fillAddress();
    first.unmount();
    renderCheckout();
    await waitFor(() => expect(field('Nome')).toHaveValue('Cliente Teste'));
    expect(field('Rua')).toHaveValue('Rua das Flores');
    expect(field('Número')).toHaveValue('120');
    expect(field('CEP')).toHaveValue('80000-000');
    expect(field('WhatsApp')).toHaveValue('(11) 99999-9951');
  });

  it('quem desliga "Lembrar meus dados" continua com ele desligado e nada é salvo', async () => {
    const remember = () => screen.getByRole('switch', { name: /Lembrar meus dados/ });
    handOff('PICKUP');
    const first = renderCheckout();
    fillCustomer();
    expect(remember()).toBeChecked();
    fireEvent.click(remember());
    first.unmount();

    renderCheckout();
    await waitFor(() => expect(field('Nome')).toHaveValue('Cliente Teste'));
    expect(remember()).not.toBeChecked();
    await readyToSend(/20,00/);
    fireEvent.click(sendButton());
    await waitFor(() => expect(mocks.createOrderAction).toHaveBeenCalledOnce());
    expect(mocks.createOrderAction.mock.calls[0]![1]).toMatchObject({ saveCustomerData: false });
    expect(readSavedCustomer('store-1')).toBeNull();
  });

  describe('dados guardados no celular', () => {
    const saved = {
      name: 'Ana Lima',
      phone: '(11) 99999-9951',
      address: {
        zoneId: ZONE_ID,
        postalCode: '80000000',
        street: 'Rua das Flores',
        number: '120',
        neighborhood: '',
        complement: 'Apto 3',
        reference: '',
      },
    };

    it('ficam depois do envio, só nesta loja e por 90 dias', async () => {
      handOff('DELIVERY', ZONE_ID);
      renderCheckout();
      fillCustomer();
      fillAddress();
      await readyToSend(/25,00/);
      expect(readSavedCustomer('store-1')).toBeNull();
      fireEvent.click(sendButton());
      await screen.findByText('Abrindo o Pix…');
      expect(readSavedCustomer('store-1')).toEqual({
        name: 'Cliente Teste',
        phone: '(11) 99999-9951',
        address: { ...saved.address, complement: '' },
      });
      expect(readSavedCustomer('outra')).toBeNull();
      expect(readSavedCustomer('store-1', Date.now() + SAVED_CUSTOMER_TTL_MS + 1)).toBeNull();
    });

    it('no pedido seguinte é só conferir e enviar, sem consultar o reconhecimento', async () => {
      writeSavedCustomer('store-1', saved);
      handOff('DELIVERY', ZONE_ID);
      renderCheckout({ expectsDeviceRecognition: true });
      await readyToSend(/25,00/);
      expect(screen.getByText('Ana Lima')).toBeVisible();
      expect(screen.getByRole('heading', { name: 'Rua das Flores, 120' })).toBeVisible();
      expect(screen.queryByRole('textbox', { name: 'CEP' })).toBeNull();
      expect(screen.queryByRole('switch')).toBeNull();
      expect(calls('/recognition', 'GET')).toHaveLength(0);

      fireEvent.click(sendButton());
      await waitFor(() => expect(mocks.createOrderAction).toHaveBeenCalledOnce());
      expect(mocks.createOrderAction.mock.calls[0]![1]).toMatchObject({
        identityMode: 'VISITOR',
        customerName: 'Ana Lima',
        customerPhone: '(11) 99999-9951',
        deliveryAddress: { postalCode: '80000000', street: 'Rua das Flores', complement: 'Apto 3' },
      });
    });

    it('dá para alterar o nome e o endereço, já preenchidos', async () => {
      writeSavedCustomer('store-1', saved);
      handOff('DELIVERY', ZONE_ID);
      renderCheckout();
      fireEvent.click(await screen.findByRole('button', { name: /^Alterar/ }));
      expect(field('Nome')).toHaveValue('Ana Lima');
      fireEvent.click(screen.getByRole('button', { name: /^Trocar/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Alterar o endereço' }));
      expect(field('CEP')).toHaveValue('80000-000');
      expect(field('Rua')).toHaveValue('Rua das Flores');
      type('Número', '99');
      expect(screen.getByRole('switch', { name: /Salvar este endereço/ })).toBeChecked();
    });

    it('com outro bairro na sacola, pede o endereço e mantém o nome', async () => {
      writeSavedCustomer('store-1', saved);
      handOff('DELIVERY', OTHER_ID);
      renderCheckout();
      expect(await screen.findByText('Ana Lima')).toBeVisible();
      expect(field('CEP')).toHaveValue('');
      expect(field('Rua')).toHaveValue('');
    });

    it('CEP que a loja deixou de atender abre o campo para corrigir', async () => {
      changeQuote = (next) => ({
        ...next,
        canCheckout: false,
        issues: [{ code: 'OUTSIDE_DELIVERY_AREA', message: 'Fora da área.' }],
      });
      writeSavedCustomer('store-1', saved);
      handOff('DELIVERY', ZONE_ID);
      renderCheckout();
      expect(await screen.findByText('Fora da área.')).toBeVisible();
      expect(field('CEP')).toHaveValue('80000-000');
    });

    it('retirada não apaga o endereço guardado', async () => {
      writeSavedCustomer('store-1', saved);
      handOff('PICKUP');
      renderCheckout();
      await readyToSend(/20,00/);
      fireEvent.click(sendButton());
      await screen.findByText('Abrindo o Pix…');
      expect(readSavedCustomer('store-1')).toEqual(saved);
    });

    it('"Esquecer" apaga do celular e da tela', async () => {
      writeSavedCustomer('store-1', saved);
      handOff('DELIVERY', ZONE_ID);
      renderCheckout();
      fireEvent.click(await screen.findByRole('button', { name: /^Esquecer/ }));
      await waitFor(() => expect(field('Nome')).toHaveValue(''));
      expect(field('Rua')).toHaveValue('');
      expect(field('CEP')).toHaveValue('');
      expect(readSavedCustomer('store-1')).toBeNull();
      expect(screen.getByRole('switch', { name: /Lembrar meus dados/ })).not.toBeChecked();
    });

    it('quem entra com a conta usa os dados dela, e os do celular saem', async () => {
      writeSavedCustomer('store-1', saved);
      handOff('PICKUP');
      renderCheckout({
        initialAuthenticatedCustomer: { name: 'Bia Souza', phone: '(11) 98888-7777' } as never,
      });
      expect(await screen.findByText('Bia Souza')).toBeVisible();
      expect(readSavedCustomer('store-1')).toBeNull();
    });
  });

  it('apagar o complemento não fecha o campo em uso', async () => {
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();
    const complement = document.getElementById('complement')!;
    const extra = complement.closest('details')!;
    expect(extra.open).toBe(false);
    extra.open = true;
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
    fireEvent.change(complement, { target: { value: 'Apto 1' } });
    fireEvent.change(complement, { target: { value: '' } });
    expect(extra.open).toBe(true);
  });

  it('dinheiro: sugere as próximas notas e exige uma resposta', async () => {
    handOff('PICKUP');
    renderCheckout();
    fillCustomer();
    fireEvent.click(screen.getByRole('radio', { name: 'Dinheiro na retirada' }));
    await readyToSend(/20,00/);
    expect(screen.getByText('Falta troco.')).toBeVisible();
    fireEvent.click(sendButton());
    expect(await screen.findByText('Falta: troco.')).toBeVisible();
    expect(mocks.createOrderAction).not.toHaveBeenCalled();

    expect(screen.getByRole('button', { name: 'R$ 30' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'R$ 50' }));
    expect(screen.getByRole('button', { name: 'R$ 50' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(sendButton());
    await waitFor(() => expect(mocks.createOrderAction).toHaveBeenCalledOnce());
    expect(mocks.createOrderAction.mock.calls[0]![1]).toMatchObject({
      paymentMethod: 'CASH',
      changeFor: 5_000,
    });
  });

  it('Pix automático pede o e-mail', async () => {
    handOff('PICKUP');
    renderCheckout({
      paymentConfig: {
        methods: [
          {
            method: 'PIX',
            processing: 'ONLINE',
            provider: 'MERCADO_PAGO',
            requiresEmail: true,
            environment: 'PRODUCTION',
            publicKey: 'chave-de-teste',
          },
        ],
      },
    });
    fillCustomer();
    expect(await screen.findByText('Falta e-mail do Pix.')).toBeVisible();
    type('E-mail', 'cliente@example.com');
    await readyToSend(/20,00/);
    expect(screen.queryByText(/Teste Pix/)).toBeNull();
  });

  it('entrega por distância: a taxa só aparece depois do CEP', async () => {
    const options = { ...OPTIONS, deliveryFeeMode: 'DISTANCE' as const, deliveryZones: [] };
    changeQuote = (next) => ({
      ...next,
      deliveryFeeMode: 'DISTANCE',
      deliveryFee: 700,
      total: 2_700,
    });
    handOff('DELIVERY');
    renderCheckout({ fulfillmentOptions: options, deliveryFeeMode: 'DISTANCE', deliveryZones: [] });
    expect(screen.getByText(/taxa calculada pelo CEP/)).toBeVisible();
    expect(sendButton()).toHaveTextContent(/^Enviar pedido$/);
    fillCustomer();
    fillAddress();
    expect(screen.getByText('Falta bairro.')).toBeVisible();
    type('Bairro', 'Centro');
    await readyToSend(/27,00/);
    expect(screen.getByText(/taxa R\$\s7,00/)).toBeVisible();
  });

  it('cliente com conta: dados prontos e opção de pedir para outra pessoa', async () => {
    handOff('DELIVERY', ZONE_ID);
    renderCheckout({
      expectsDeviceRecognition: true,
      initialAuthenticatedCustomer: {
        name: 'Ana Conta',
        phone: '(11) 99999-9944',
        address: {
          street: 'Rua Salva',
          number: '9',
          complement: null,
          reference: null,
          zipCode: '80000000',
        },
      },
    });
    expect(screen.getByText('Ana Conta')).toBeVisible();
    expect(field('Rua')).toHaveValue('Rua Salva');
    await readyToSend(/25,00/);
    fireEvent.click(screen.getByRole('button', { name: 'Pedir para outra pessoa' }));
    expect(field('Nome')).toHaveValue('');
    expect(field('Rua')).toHaveValue('');
  });

  describe('cliente conhecido', () => {
    beforeEach(() => {
      byDevice = Promise.resolve(known);
    });

    it('usa o endereço salvo mascarado, sem janela e sem pedir nada', async () => {
      handOff('DELIVERY', ZONE_ID);
      renderCheckout({ expectsDeviceRecognition: true });
      expect(await screen.findByText('Marina S***')).toBeVisible();
      expect(screen.getByText('WhatsApp terminado em 51')).toBeVisible();
      expect(screen.getByText('Rua D*** F***, nº *** — Centro')).toBeVisible();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Rua' })).toBeNull();

      await readyToSend(/25,00/);
      fireEvent.click(sendButton());
      await waitFor(() => expect(mocks.createOrderAction).toHaveBeenCalledOnce());
      const payload = mocks.createOrderAction.mock.calls[0]![1];
      expect(payload).toMatchObject({
        identityMode: 'RECOGNIZED',
        savedAddressReference: REFERENCE,
      });
      expect(payload).not.toHaveProperty('customerName');
      expect(payload.deliveryAddress).toBeUndefined();
    });

    it('não usa em silêncio um endereço de outro bairro', async () => {
      savedZone = { id: OTHER_ID, name: 'Batel', fee: 800 };
      handOff('DELIVERY', ZONE_ID);
      renderCheckout({ expectsDeviceRecognition: true });
      const warning = (await screen.findByText(/não fica no bairro da sacola/)).closest('div')!;
      expect(warning).toHaveTextContent(/Batel, taxa R\$\s8,00/);
      fireEvent.click(sendButton());
      await act(async () => undefined);
      expect(mocks.createOrderAction).not.toHaveBeenCalled();

      fireEvent.click(within(warning).getByRole('button', { name: 'Usar o endereço salvo' }));
      expect(screen.queryByText(/não fica no bairro da sacola/)).toBeNull();
      await readyToSend(/28,00/);
      fireEvent.click(sendButton());
      await waitFor(() => expect(mocks.createOrderAction).toHaveBeenCalledOnce());
    });

    it('informar outro endereço volta para o bairro da sacola', async () => {
      savedZone = { id: OTHER_ID, name: 'Batel', fee: 800 };
      handOff('DELIVERY', ZONE_ID);
      renderCheckout({ expectsDeviceRecognition: true });
      fireEvent.click(await screen.findByRole('button', { name: 'Informar outro' }));
      expect(await screen.findByRole('textbox', { name: 'Rua' })).toBeVisible();
      await readyToSend(/25,00/);
      expect(lastQuote()).toMatchObject({ deliveryZoneId: ZONE_ID });
      expect(lastQuote()).not.toHaveProperty('savedAddressReference');
      expect(screen.getByText('Marina S***')).toBeVisible();
    });

    it('"Não é você?" esquece o aparelho e pede os dados', async () => {
      handOff('DELIVERY', ZONE_ID);
      renderCheckout({ expectsDeviceRecognition: true });
      fireEvent.click(await screen.findByRole('button', { name: 'Não é você?' }));
      await waitFor(() => expect(field('Nome')).toHaveValue(''));
      // Acabou de pedir para esquecer: não volta a guardar por conta própria.
      expect(screen.getByRole('switch', { name: /Lembrar meus dados/ })).not.toBeChecked();
      expect(screen.queryByText('Marina S***')).toBeNull();
      expect(calls('forgetDevice=1', 'DELETE')).toHaveLength(1);
      await readyToSend(/25,00/);
    });

    it('não apaga o que o cliente já começou a digitar', async () => {
      let arrive: (value: CustomerRecognitionResult) => void = () => undefined;
      byDevice = new Promise((resolve) => (arrive = resolve));
      handOff('DELIVERY', ZONE_ID);
      renderCheckout();
      type('Nome', 'Outra Pessoa');
      await act(async () => arrive(known));
      expect(field('Nome')).toHaveValue('Outra Pessoa');
      expect(screen.getByRole('button', { name: /Usar endereço salvo/ })).toBeVisible();
      expect(calls('/recognition', 'PATCH')).toHaveLength(0);
    });
  });

  it('procura endereço por nome e WhatsApp só quando o cliente pede', async () => {
    byPhone = known;
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();
    fillCustomer();
    fireEvent.blur(field('WhatsApp'));
    expect(calls('/recognition', 'POST')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Usar endereço salvo/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sim, continuar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Rua D*** F***, nº *** — Centro')).toBeVisible();
    await readyToSend(/25,00/);
  });

  it('preço novo: mostra a mudança e só envia depois do aceite', async () => {
    handOff('PICKUP');
    renderCheckout();
    fillCustomer();
    await readyToSend(/20,00/);
    const next = { ...quote, deliveryFee: 0, subtotal: 2_300, total: 2_300 };
    mocks.createOrderAction.mockResolvedValueOnce({
      success: false,
      error: {
        code: 'QUOTE_CHANGED',
        message: 'x',
        details: [{ quote: { ...next, quoteFingerprint: 'b'.repeat(64) } }],
      },
    });
    fireEvent.click(sendButton());
    expect(await screen.findByText('O pedido mudou antes do envio.')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Confira o novo valor' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /^Aceitar/ }));
    await readyToSend(/23,00/);
    fireEvent.click(sendButton());
    await waitFor(() => expect(mocks.createOrderAction).toHaveBeenCalledTimes(2));
    expect(mocks.createOrderAction.mock.calls[1]![1].expectedQuoteFingerprint).toBe('b'.repeat(64));
  });

  it('só o prazo mudou: mostra o novo prazo e não fala em novo valor', async () => {
    handOff('PICKUP');
    renderCheckout();
    fillCustomer();
    await readyToSend(/20,00/);
    const next = {
      ...quote,
      deliveryFee: 0,
      subtotal: 2_000,
      total: 2_000,
      estimatedMinMinutes: 60,
      estimatedMaxMinutes: 70,
      quoteFingerprint: 'c'.repeat(64),
    };
    mocks.createOrderAction.mockResolvedValueOnce({
      success: false,
      error: { code: 'QUOTE_CHANGED', message: 'x', details: [{ quote: next }] },
    });
    fireEvent.click(sendButton());
    expect(await screen.findByText('Prazo estimado atualizado para 60–70 min.')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Confira o novo prazo' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Aceitar novo prazo' }));
    await readyToSend(/20,00/);
  });

  it('cupom inválido não some: oferece continuar sem ele', async () => {
    cartState.couponCode = 'NAOEXISTE';
    changeQuote = (next, body) =>
      body.couponCode
        ? {
            ...next,
            canCheckout: false,
            issues: [{ code: 'COUPON_INVALID', message: 'Cupom não encontrado.' }],
          }
        : next;
    handOff('PICKUP');
    renderCheckout();
    expect(await screen.findByText(/Cupom não encontrado/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar sem o cupom' }));
    await waitFor(() => expect(screen.queryByText(/Cupom não encontrado/)).toBeNull());
    expect(mocks.setCouponCode).toHaveBeenCalledWith(null);
  });

  it('usa a escolha da sacola e pergunta de novo se o bairro não existe mais', async () => {
    handOff('DELIVERY', ZONE_ID);
    const { unmount } = renderCheckout();
    expect(await screen.findByText(/^Centro · /)).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Entrega ou retirada' })).toBeNull();
    unmount();

    handOff('DELIVERY', 'regiao-removida');
    renderCheckout();
    expect(await screen.findByRole('group', { name: 'Entrega ou retirada' })).toBeVisible();
    expect(screen.getByRole('button', { name: /Escolha seu bairro/ })).toBeVisible();
  });

  it('a escolha da sacola vale mais que um endereço antigo do checkout', async () => {
    handOff('PICKUP', ZONE_ID);
    renderCheckout({
      initialModality: 'DELIVERY',
      fulfillmentOptions: { ...OPTIONS, pickupMapHref: 'https://maps.test/' },
    });
    expect(screen.getByText('Rua da loja, 100')).toBeVisible();
    expect(screen.getByRole('link', { name: /Ver mapa/ })).toBeVisible();
    await readyToSendAfterName();
    expect(lastQuote().modality).toBe('PICKUP');
    expect(lastQuote()).not.toHaveProperty('deliveryZoneId');
  });

  it('mascara o WhatsApp e registra o início uma vez, sem dados pessoais', async () => {
    handOff('PICKUP');
    renderCheckout();
    type('WhatsApp', '+55 11 99999-9999');
    expect(field('WhatsApp')).toHaveValue('(11) 99999-9999');
    expect(mocks.reportCheckoutEvent.mock.calls).toEqual([
      ['loja-1', { event: 'checkout_started', step: 'identification' }],
      ['loja-1', { event: 'checkout_step_viewed', step: 'identification' }],
    ]);
  });

  it('usa o reconhecimento já iniciado pela página, sem consultar de novo', async () => {
    handOff('DELIVERY', ZONE_ID);
    renderCheckout({
      expectsDeviceRecognition: true,
      automaticRecognitionManaged: true,
      automaticRecognitionBootstrap: { storeSlug: 'loja-1', request: Promise.resolve(known) },
    });
    expect(await screen.findByText('Marina S***')).toBeVisible();
    expect(calls('/recognition', 'GET')).toHaveLength(0);
  });

  it('cliente conhecido sem endereço salvo segue sem abrir janela vazia', async () => {
    byPhone = { ...known, maskedAddresses: [] };
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();
    fillCustomer();
    fireEvent.click(screen.getByRole('button', { name: /Usar endereço salvo/ }));
    await waitFor(() => expect(calls('/recognition', 'PATCH')).toHaveLength(1));
    expect(calls('/recognition', 'PATCH')[0]![1].body).toContain('USE_NEW_ADDRESS');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(field('Rua')).toBeVisible();
  });

  it('fechar a janela de endereços não confirma nada e devolve o foco', async () => {
    byPhone = known;
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();
    fillCustomer();
    const open = () => screen.getByRole('button', { name: /Usar endereço salvo/ });
    fireEvent.click(open());
    await screen.findByRole('dialog');
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(open()).toHaveFocus());

    fireEvent.click(open());
    await screen.findByRole('dialog');
    const overlay = document.querySelector('.customer-recognition-overlay')!;
    fireEvent.pointerDown(overlay);
    fireEvent.click(overlay);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls('/recognition', 'PATCH')).toHaveLength(0);
  });

  it('não ressuscita um cupom removido de um rascunho antigo', async () => {
    writeCheckoutDraft(window.sessionStorage, 'store-1', {
      modality: 'DELIVERY',
      paymentMethod: 'PIX',
      deliveryZoneId: ZONE_ID,
      couponCode: 'BEMVINDO10',
    });
    renderCheckout();
    await waitFor(() => expect(mocks.setCouponCode).toHaveBeenCalledWith(''));
    expect(mocks.setCouponCode).not.toHaveBeenCalledWith('BEMVINDO10');
    await waitFor(() => expect(lastQuote()).toMatchObject({ deliveryZoneId: ZONE_ID }));
  });

  it('erro ao calcular aparece como é, sem culpar o endereço, e dá para tentar de novo', async () => {
    const message = 'Não foi possível validar a cotação agora. Tente novamente.';
    let failing = true;
    mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) =>
      failing && url.includes('/quote')
        ? { ok: false, json: async () => ({ code: 'RATE_LIMITED', message }) }
        : answer(url, init),
    );
    handOff('DELIVERY', ZONE_ID);
    renderCheckout();
    fillCustomer();
    fillAddress();
    expect(await screen.findByText(message, undefined, { timeout: 5_000 })).toBeVisible();
    expect(field('CEP')).not.toHaveAttribute('aria-invalid', 'true');
    failing = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await readyToSend(/25,00/);
    expect(mocks.createOrderAction).not.toHaveBeenCalled();
  });

  it.each([
    [
      'Complemento',
      /Complemento/,
      'A'.repeat(121),
      'complement-error',
      'Use no máximo 120 caracteres.',
    ],
    [
      'Referência',
      /Referência/,
      'B'.repeat(201),
      'reference-error',
      'Use no máximo 200 caracteres.',
    ],
  ])(
    '%s longo demais: marca, explica e leva até o campo',
    async (_name, label, value, id, text) => {
      handOff('DELIVERY', ZONE_ID);
      renderCheckout();
      fillCustomer();
      fillAddress();
      // O número não pode receber o complemento do preenchimento automático.
      expect(field('Número')).toHaveAttribute('autocomplete', 'off');
      type(label, value);
      await readyToSend(/25,00/);
      fireEvent.click(sendButton());
      expect(await screen.findByText(text)).toHaveAttribute('id', id);
      expect(field(label)).toHaveAttribute('aria-invalid', 'true');
      expect(field(label)).toHaveAttribute('aria-describedby', id);
      await waitFor(() => expect(field(label)).toHaveFocus());
      expect(mocks.createOrderAction).not.toHaveBeenCalled();
    },
  );

  const reward = {
    id: 'reward-best',
    type: 'FIXED_DISCOUNT' as const,
    title: 'R$ 10,00 de desconto',
    savings: 1_000,
    eligible: true,
    reason: null,
    expiresAt: null,
    freeProductId: null,
    recommended: true,
  };

  it('oferece a fidelidade e destaca a melhor opção', async () => {
    changeQuote = (next) => ({
      ...next,
      loyaltyBenefits: [
        reward,
        {
          ...reward,
          id: 'reward-other',
          title: '10% de desconto',
          savings: 200,
          recommended: false,
        },
      ],
      recommendedLoyaltyRewardId: 'reward-best',
    });
    handOff('PICKUP');
    renderCheckout({ loyaltyAdvancedEnabled: true });
    expect(await screen.findByRole('group', { name: 'Benefício de fidelidade' })).toBeVisible();
    expect(screen.getByText('Melhor para este pedido')).toBeVisible();
    expect(screen.getByText('Ver outros benefícios (1)')).toBeVisible();
  });

  it('troca o cupom pela fidelidade sem voltar à sacola', async () => {
    changeQuote = (next, body) => ({
      ...next,
      ...(body.couponCode ? { coupon: { code: 'BEMVINDO10', discount: 200 } } : {}),
      loyaltyBenefits: [
        {
          ...reward,
          savings: 0,
          eligible: false,
          recommended: false,
          reason: 'Remova o cupom para usar seu benefício de fidelidade.',
        },
      ],
    });
    handOff('PICKUP');
    renderCheckout({ initialCouponCode: 'BEMVINDO10' });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Usar fidelidade no lugar do cupom' }),
    );
    expect(mocks.setCouponCode).toHaveBeenCalledWith(null);
  });

  it('o cupom da sacola aparece só como desconto; salvar os dados começa ligado', async () => {
    cartState.couponCode = 'CART10';
    changeQuote = (next, body) =>
      body.couponCode
        ? {
            ...next,
            discount: 150,
            total: next.total - 150,
            coupon: { code: 'CART10', discount: 150 },
          }
        : next;
    handOff('PICKUP');
    renderCheckout();
    expect((await screen.findAllByText('Desconto CART10')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('textbox', { name: 'Cupom' })).toBeNull();
    expect(screen.getByRole('switch', { name: /Lembrar meus dados/ })).toBeChecked();
  });

  it('retirada com Pix: guarda o pedido, limpa a sacola e abre o acompanhamento', async () => {
    mocks.createOrderAction.mockResolvedValue({
      success: true,
      data: { publicToken: PUBLIC_TOKEN, orderNumber: 1, paymentReportToken: 'report-token-a' },
    });
    handOff('PICKUP', ZONE_ID);
    renderCheckout();
    await readyToSendAfterName();
    fireEvent.click(sendButton());
    expect(await screen.findByRole('button', { name: 'Abrindo o Pix…' })).toBeDisabled();
    expect(readSentOrder()).toBeNull();
    expect(mocks.clearCart).toHaveBeenCalledOnce();
    expect(mocks.reportCheckoutEvent).toHaveBeenCalledWith('loja-1', {
      event: 'checkout_completed',
      step: 'review',
    });
    expect(mocks.createOrderAction.mock.calls[0]![1].deliveryZoneId).toBeUndefined();
    expect(readLastFulfillment('store-1')).toEqual({
      modality: 'PICKUP',
      deliveryZoneId: ZONE_ID,
    });
    expect(readPaymentReportToken(PUBLIC_TOKEN)).toBe('report-token-a');
    expect(readPublicOrderHistory(window.localStorage, 'store-1', 'loja-1')).toHaveLength(1);
    expect(window.sessionStorage.getItem(`payment-report:${PUBLIC_TOKEN}`)).toBeNull();
    expect(window.localStorage.getItem(`payment-report:${PUBLIC_TOKEN}`)).toBeNull();
    // Troca o checkout no histórico: voltar não reabre um pedido já enviado.
    expect(mocks.replace).toHaveBeenCalledWith(`/loja-1/order/${PUBLIC_TOKEN}`);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('dinheiro: confirma na hora, por cima do checkout, e já abre o pedido por baixo', async () => {
    changeQuote = (next) => ({ ...next, estimatedMinMinutes: 20, estimatedMaxMinutes: 30 });
    handOff('PICKUP');
    renderCheckout({ storeName: 'Loja Um' });
    render(<OrderSentHost />);
    await readyToSendAfterName();
    fireEvent.click(screen.getByRole('radio', { name: 'Dinheiro na retirada' }));
    fireEvent.click(screen.getByRole('button', { name: 'Não preciso' }));
    fireEvent.click(sendButton());

    const sent = await screen.findByRole('dialog', { name: 'Valeu, Cliente! Pedido enviado' });
    expect(sent).toHaveTextContent('Loja Um já está com o seu pedido #1.');
    expect(sent).toHaveTextContent(/Retirada20–30 min/);
    expect(sent).toHaveTextContent(/TotalR\$\s20,00em dinheiro/);
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(`/loja-1/order/${PUBLIC_TOKEN}`);
    // Some só quando o cliente escolhe.
    fireEvent.click(within(sent).getByRole('button', { name: 'Voltar ao cardápio' }));
    expect(mocks.replace).toHaveBeenLastCalledWith('/loja-1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  const onlinePix = (environment: 'PRODUCTION' | 'SANDBOX') => ({
    methods: [
      {
        method: 'PIX' as const,
        processing: 'ONLINE' as const,
        provider: 'MERCADO_PAGO' as const,
        requiresEmail: true as const,
        environment,
        publicKey: 'chave-de-teste',
      },
      { method: 'CASH' as const, processing: 'MANUAL' as const },
    ],
  });

  it.each([
    ['PENDING', []],
    ['READY', ['checkout_completed', 'pix_created']],
  ] as const)('separa as métricas quando o Pix termina em %s', async (state, events) => {
    mocks.createOrderAction.mockResolvedValue({
      success: true,
      data: {
        publicToken: PUBLIC_TOKEN,
        orderNumber: 2,
        paymentReportToken: null,
        onlinePayment: true,
        onlinePaymentState: state,
      },
    });
    handOff('PICKUP');
    renderCheckout({ paymentConfig: onlinePix('PRODUCTION') });
    type('E-mail', 'cliente@example.com');
    await readyToSendAfterName();
    fireEvent.click(sendButton());
    expect(await screen.findByRole('button', { name: 'Abrindo o Pix…' })).toBeDisabled();
    expect(readSentOrder()).toBeNull();
    expect(mocks.reportCheckoutEvent).not.toHaveBeenCalledWith(
      'loja-1',
      expect.objectContaining({ event: 'checkout_completed' }),
    );
    expect(mocks.reportCheckoutConversionEvent.mock.calls).toEqual(
      events.map((event) => ['loja-1', PUBLIC_TOKEN, event]),
    );
  });

  it('Pix de teste: avisa o valor exigido e não cria o pedido com outro total', async () => {
    handOff('PICKUP');
    renderCheckout({ paymentConfig: onlinePix('SANDBOX') });
    expect(field('E-mail do teste Pix')).toHaveValue('test_payer@example.com');
    await readyToSendAfterName();
    expect(screen.getByRole('note')).toHaveTextContent(/Este pedido está em R\$\s20,00/);
    fireEvent.click(sendButton());
    await waitFor(() =>
      expect(document.querySelector('#paymentMethod-error')).toHaveTextContent(
        'total exato de R$ 50,00',
      ),
    );
    expect(mocks.createOrderAction).not.toHaveBeenCalled();
  });

  it('Pix recusado: explica, preserva a sacola e deixa trocar o pagamento', async () => {
    mocks.createOrderAction.mockResolvedValue({
      success: false,
      error: {
        code: 'PAYMENT_CREATION_FAILED',
        message: 'Não foi possível gerar o Pix. Escolha outra forma de pagamento.',
        details: [{ code: 'invalid_email_for_sandbox' }],
      },
    });
    handOff('PICKUP');
    renderCheckout({ paymentConfig: onlinePix('PRODUCTION') });
    type('E-mail', 'cliente@example.com');
    await readyToSendAfterName();
    fireEvent.click(sendButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível gerar o Pix');
    expect(mocks.clearCart).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: 'Dinheiro na retirada' }));
    expect(screen.getByRole('button', { name: 'Não preciso' })).toBeVisible();
  });

  it('assina a sincronização entre abas e remove ao sair', () => {
    const { unmount } = renderCheckout();
    expect(mocks.subscribeToCartStorage).toHaveBeenCalledWith('store-1', 'loja-1');
    unmount();
    expect(mocks.storageCleanup).toHaveBeenCalledOnce();
  });
});
