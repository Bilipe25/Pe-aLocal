import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CheckoutForm } from '@/components/storefront/checkout-form';
import type { CartFulfillmentOptions } from '@/features/storefront/cart-fulfillment';
import { readCheckoutDraft, writeCheckoutCartHandoff } from '@/lib/checkout/checkout-draft';
import { clearPaymentReportToken } from '@/lib/orders/payment-report-token-memory';
import type { CartItem } from '@/stores/cart-store';
import { usePublicOrderHistoryStore } from '@/stores/public-order-history-store';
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
      cartFulfillment={{ pickupAddress: OPTIONS.pickupAddress, pickupMapHref: null }}
      onePage={OPTIONS}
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

describe('checkout em uma página', () => {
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
    expect(screen.queryByRole('navigation', { name: 'Etapas do checkout' })).toBeNull();
    fillCustomer();
    fillAddress();
    await readyToSend(/25,00/);
    expect(screen.getByText('Entrega em Rua das Flores, 120')).toBeVisible();

    fireEvent.click(sendButton());
    fireEvent.click(sendButton());
    await waitFor(() => expect(mocks.createOrderAction).toHaveBeenCalled());
    await screen.findByText(/Pedido #1 enviado/);
    expect(mocks.createOrderAction).toHaveBeenCalledOnce();
    expect(mocks.createOrderAction.mock.calls[0]![1]).toMatchObject({
      identityMode: 'VISITOR',
      customerName: 'Cliente Teste',
      modality: 'DELIVERY',
      deliveryZoneId: ZONE_ID,
      deliveryAddress: { postalCode: '80000000', street: 'Rua das Flores', number: '120' },
      saveCustomerData: false,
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
    renderCheckout({ onePage: options, deliveryFeeMode: 'DISTANCE', deliveryZones: [] });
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

  it('com a chave desligada, continuam as quatro etapas', async () => {
    handOff('DELIVERY', ZONE_ID);
    renderCheckout({ onePage: null });
    expect(screen.getByRole('navigation', { name: 'Etapas do checkout' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Celular' })).toBeVisible();
    await waitFor(() => expect(calls('/quote', 'POST')).not.toHaveLength(0));
  });
});
