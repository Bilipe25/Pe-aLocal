import { readVisitorMemory, clearVisitorMemory } from '@/lib/checkout/visitor-memory';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CartView } from '@/components/storefront/cart-view';
import type { CartFulfillmentOptions } from '@/features/storefront/cart-fulfillment';
import { readCheckoutDraft } from '@/lib/checkout/checkout-draft';
import { writeLastFulfillment } from '@/lib/checkout/last-fulfillment';
import { resetCartQuoteForTests } from '@/lib/checkout/quote-handoff';
import { writeSavedCustomer } from '@/lib/checkout/saved-customer';
import { useCartStore, type CartItem } from '@/stores/cart-store';

const mocks = vi.hoisted(() => ({ push: vi.fn(), fetchQuote: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('next/link', () => ({
  default: ({
    href,
    onClick,
    children,
    scroll,
    ...props
  }: ComponentProps<'a'> & { scroll?: boolean }) => (
    <a
      href={href}
      data-scroll={String(scroll)}
      onClick={(event) => {
        onClick?.(event);
        event.preventDefault();
      }}
      {...props}
    >
      {children}
    </a>
  ),
}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), info: vi.fn(), error: vi.fn() }),
}));
vi.mock('@/components/storefront/cart-recommendations', () => ({
  CartRecommendations: () => null,
}));
vi.mock('@/lib/checkout/fetch-quote', () => ({ fetchQuote: mocks.fetchQuote }));
vi.mock('@/stores/cart-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/stores/cart-store')>()),
  subscribeToCartStorage: () => () => undefined,
}));

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

const burger: CartItem = {
  id: 'burger',
  productId: 'burger',
  productName: 'X-Bacon',
  basePrice: 3000,
  quantity: 1,
  notes: '',
  selectedOptions: [],
  unitPrice: 3000,
};
const centro = { id: 'centro', name: 'Centro', fee: 500, estimatedTime: null, minOrderValue: null };
const longe = {
  id: 'longe',
  name: 'Outros bairros',
  fee: 800,
  estimatedTime: '40-50 min',
  minOrderValue: 5000,
};
const byZone: CartFulfillmentOptions = {
  deliveryEnabled: true,
  pickupEnabled: true,
  deliveryFeeMode: 'ZONES',
  deliveryZones: [longe, centro],
  minDeliveryFee: 500,
  minOrderValue: 0,
  estimatedTime: '25–35 min',
  pickupAddress: 'Rua da loja, 100 · Centro',
  pickupMapHref: 'https://www.google.com/maps/search/?api=1&query=loja',
};

interface QuoteBody {
  modality: string;
  deliveryZoneId?: string;
  deliveryPostalCode?: string;
  couponCode?: string;
}
let requests: QuoteBody[] = [];
let mode: 'ZONES' | 'FIXED' | 'DISTANCE' = 'ZONES';
let removedZones: string[] = [];
let freeDelivery = false;
let pickupDiscount = 0;

/** Mesmas regras do cálculo real para taxa, mínimo, cupom e frete grátis. */
function respondQuote(body: QuoteBody) {
  const { items } = useCartStore.getState();
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const issues: Array<{ code: string; message: string }> = [];
  const adjustments: Array<{ type: string; amount: number }> = [];
  let deliveryFee = 0;
  let minOrderValue = 0;
  let zoneId: string | null = null;
  if (body.modality === 'DELIVERY') {
    const zone = [centro, longe].find((candidate) => candidate.id === body.deliveryZoneId);
    if (mode === 'FIXED') deliveryFee = 600;
    else if (mode === 'DISTANCE' && body.deliveryPostalCode === '01001000') deliveryFee = 700;
    else if (mode === 'DISTANCE' && body.deliveryPostalCode)
      issues.push({ code: 'OUTSIDE_DELIVERY_AREA', message: 'Longe demais.' });
    else if (mode === 'DISTANCE' || !zone)
      issues.push({ code: 'DELIVERY_ZONE_REQUIRED', message: 'Informe o CEP.' });
    else if (removedZones.includes(zone.id))
      issues.push({ code: 'OUTSIDE_DELIVERY_AREA', message: 'A região não está disponível.' });
    else {
      zoneId = zone.id;
      deliveryFee = zone.fee;
      minOrderValue = zone.minOrderValue ?? 0;
    }
    if (freeDelivery && deliveryFee > 0)
      adjustments.push({ type: 'FREE_DELIVERY', amount: deliveryFee });
  } else if (pickupDiscount) {
    adjustments.push({ type: 'CART_DISCOUNT', amount: pickupDiscount });
  }
  const automaticDiscount = adjustments.reduce((sum, { amount }) => sum + amount, 0);
  const missingForMinimum = Math.max(0, minOrderValue - subtotal);
  if (missingForMinimum) issues.push({ code: 'MIN_ORDER_NOT_REACHED', message: 'Falta.' });
  const couponDiscount = body.couponCode === 'OK' ? 300 : 0;
  if (body.couponCode && !couponDiscount)
    issues.push({ code: 'COUPON_INVALID', message: 'Cupom não encontrado.' });
  const discount = automaticDiscount + couponDiscount;
  return {
    canCheckout: issues.length === 0,
    subtotal,
    automaticDiscount,
    couponDiscount,
    discount,
    adjustments,
    deliveryFee,
    deliveryZoneId: zoneId,
    total: subtotal - discount + deliveryFee,
    coupon: couponDiscount ? { code: 'OK', discount: couponDiscount } : null,
    minOrderValue,
    missingForMinimum,
    issues,
    lines: items.map((item) => ({
      lineId: item.id,
      productName: item.productName,
      quantity: item.quantity,
      imageUrl: null,
      imageAssetId: null,
      options: [],
      unitPrice: item.unitPrice,
      itemTotal: item.unitPrice * item.quantity,
    })),
  };
}

beforeEach(() => {
  clearVisitorMemory();
  resetCartQuoteForTests();
  vi.clearAllMocks();
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('localStorage', memoryStorage());
  requests = [];
  mode = 'ZONES';
  removedZones = [];
  freeDelivery = false;
  pickupDiscount = 0;
  mocks.fetchQuote.mockImplementation(async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as QuoteBody;
    requests.push(body);
    return { ok: true, json: async () => respondQuote(body) };
  });
  useCartStore.setState({ storeId: 'store', storeSlug: 'loja', items: [burger], couponCode: null });
});
afterEach(() => vi.unstubAllGlobals());

function open(
  fulfillmentOptions: CartFulfillmentOptions | null = byZone,
  props: Partial<ComponentProps<typeof CartView>> = {},
) {
  return render(
    <CartView
      storeId="store"
      storeSlug="loja"
      acceptingOrders
      unavailableReason=""
      deliveryEnabled
      pickupEnabled
      fulfillmentOptions={fulfillmentOptions}
      {...props}
    />,
  );
}

const totalRow = () => document.querySelector('.is-total')?.textContent?.replace(/\s/g, ' ');
const settled = (text: RegExp) => waitFor(() => expect(totalRow()).toMatch(text));
const draft = () => readCheckoutDraft(window.sessionStorage, 'store');
const press = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
async function chooseZone(name: RegExp) {
  press(/Escolha seu bairro|Trocar/);
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }));
}

describe('entrega, retirada e bairro na sacola', () => {
  it('busca a zona pelo CEP e entrega o dado ao checkout apenas em memória', async () => {
    open();
    await settled(/Total a partir de.*35,00/);
    press(/Escolher o bairro/);
    const input = await screen.findByLabelText('CEP da entrega');
    fireEvent.change(input, { target: { value: '01001000' } });
    mocks.fetchQuote.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ deliveryZoneId: centro.id }),
    });
    press(/^Buscar$/);
    await waitFor(() => expect(draft()?.deliveryZoneId).toBe(centro.id));
    expect(readVisitorMemory('store')?.deliveryPostalCode).toBe('01001-000');
    expect(readVisitorMemory('outra')).toBeUndefined();
    expect(JSON.stringify(draft())).not.toContain('01001');
    act(() => {
      useCartStore.getState().clearCart();
    });
    expect(readVisitorMemory('store')).toBeUndefined();
  });
  it('no primeiro pedido começa em entrega e só libera depois do bairro', async () => {
    open();
    await settled(/Total a partir de.*35,00/);
    expect(screen.getByRole('button', { name: 'Entrega' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Entrega · falta o bairro')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Continuar/ })).toBeNull();

    press(/Escolher o bairro/);
    const sheet = await screen.findByRole('dialog', { name: 'Onde vamos entregar?' });
    expect(within(sheet).getByRole('button', { name: /Outros bairros/ })).toHaveTextContent(
      /40-50 min · pedido mínimo R\$\s50,00.*R\$\s8,00/,
    );
    fireEvent.click(within(sheet).getByRole('button', { name: /Outros bairros/ }));
    // O total já muda no toque, antes de o servidor responder.
    expect(totalRow()).toMatch(/^TotalR\$ 38,00/);
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-cart-place'));
    await chooseZone(/Centro/);

    await settled(/^TotalR\$ 35,00/);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Entrega · Centro').nextSibling).toHaveTextContent('5,00');
    expect(
      screen.getByRole('link', { name: /Continuar.*Entrega no seu bairro.*35,00/ }),
    ).toHaveAttribute('href', '/loja/checkout');
    expect(draft()).toMatchObject({ modality: 'DELIVERY', deliveryZoneId: 'centro' });
  });

  it('muda taxa e total ao trocar de modo e não perde o bairro', async () => {
    open();
    await settled(/35,00/);
    await chooseZone(/Centro/);
    press(/Retirada/);
    await settled(/^TotalR\$ 30,00/);
    expect(screen.getByText('Sem taxa')).toBeInTheDocument();
    expect(screen.getByText('Rua da loja, 100 · Centro')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ver mapa/ })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: /Continuar.*Retirada na loja/ })).toBeInTheDocument();
    expect(requests.at(-1)).toMatchObject({ modality: 'PICKUP' });
    expect(requests.at(-1)).not.toHaveProperty('deliveryZoneId');
    expect(draft()).toMatchObject({ modality: 'PICKUP', deliveryZoneId: 'centro' });

    press(/^Entrega$/);
    await settled(/^TotalR\$ 35,00/);
    expect(screen.getByText('Entrega · Centro')).toBeInTheDocument();
  });

  it('não mostra um total chutado enquanto troca de entrega para retirada', async () => {
    pickupDiscount = 700;
    open();
    await settled(/35,00/);
    press(/Retirada/);
    expect(totalRow()).toMatch(/Calculando/);
    await settled(/23,00/);
  });

  it('sem ofertas por modo, o total da troca aparece no toque', async () => {
    mode = 'FIXED';
    open({
      ...byZone,
      deliveryFeeMode: 'FIXED',
      deliveryZones: [],
      minDeliveryFee: 600,
      offersDependOnModality: false,
    });
    await settled(/^TotalR\$ 36,00/);
    press(/Retirada/);
    expect(totalRow()).toMatch(/^TotalR\$ 30,00/);
    await waitFor(() => expect(requests).toHaveLength(2));
    press(/^Entrega$/);
    expect(totalRow()).toMatch(/^TotalR\$ 36,00/);
    expect(screen.getByText('Entrega', { selector: 'dt' }).nextSibling).toHaveTextContent('6,00');
  });

  it('retoma a escolha ao voltar do checkout', async () => {
    const first = open();
    await settled(/35,00/);
    await chooseZone(/Centro/);
    await settled(/^TotalR\$ 35,00/);
    first.unmount();
    open();
    await settled(/^TotalR\$ 35,00/);
    expect(screen.getByRole('link', { name: /Continuar/ })).toBeInTheDocument();
  });

  it('começa como no último pedido de quem já comprou', async () => {
    writeLastFulfillment('store', { modality: 'PICKUP', deliveryZoneId: null });
    open();
    await settled(/^TotalR\$ 30,00/);
    expect(screen.getByRole('button', { name: /Retirada/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('grava a escolha ao continuar, mesmo sem ter tocado em nada', async () => {
    mode = 'FIXED';
    open({ ...byZone, deliveryFeeMode: 'FIXED', deliveryZones: [], minDeliveryFee: 600 });
    await settled(/^TotalR\$ 36,00/);
    expect(draft()).toBeNull();
    expect(screen.queryByText('Escolha seu bairro')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: /Continuar.*Entrega no seu endereço/ }));
    expect(draft()).toMatchObject({ modality: 'DELIVERY' });
  });

  it('por distância deixa seguir e avisa que a taxa sai pelo CEP', async () => {
    mode = 'DISTANCE';
    open({ ...byZone, deliveryFeeMode: 'DISTANCE', deliveryZones: [], minDeliveryFee: 300 });
    await settled(/Total sem a entrega.*30,00/);
    expect(screen.getByText('Entrega · falta o CEP')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('link', { name: /Continuar.*taxa sai pelo CEP/ })).toBeInTheDocument();
  });

  describe('com os dados guardados no celular', () => {
    const save = (zoneId: string | null, postalCode = '01001000') =>
      writeSavedCustomer('store', {
        name: 'Ana Lima',
        phone: '(11) 99999-0000',
        address: {
          zoneId,
          postalCode,
          street: 'Rua das Flores',
          number: '120',
          neighborhood: 'Centro',
          complement: '',
          reference: '',
        },
      });
    const byDistance: CartFulfillmentOptions = {
      ...byZone,
      deliveryFeeMode: 'DISTANCE',
      deliveryZones: [],
      minDeliveryFee: 300,
    };

    it('mostra o endereço, já calcula com ele e deixa o CEP preenchido', async () => {
      save('centro');
      writeLastFulfillment('store', { modality: 'DELIVERY', deliveryZoneId: 'centro' });
      open();
      await settled(/^TotalR\$ 35,00/);
      expect(screen.getByRole('button', { name: /Rua das Flores, 120.*Trocar/ })).toBeVisible();
      expect(requests).toEqual([
        expect.objectContaining({ deliveryZoneId: 'centro', deliveryPostalCode: '01001000' }),
      ]);
      press(/Trocar/);
      expect(await screen.findByLabelText('CEP da entrega')).toHaveValue('01001-000');
    });

    it('outro bairro não leva o endereço antigo junto', async () => {
      save('centro');
      writeLastFulfillment('store', { modality: 'DELIVERY', deliveryZoneId: 'centro' });
      open();
      await settled(/^TotalR\$ 35,00/);
      await chooseZone(/Outros bairros/);
      await waitFor(() => expect(requests.at(-1)?.deliveryZoneId).toBe('longe'));
      expect(requests.at(-1)).not.toHaveProperty('deliveryPostalCode');
      expect(screen.queryByText('Rua das Flores, 120')).toBeNull();
    });

    it('por distância, a taxa certa já sai na sacola', async () => {
      mode = 'DISTANCE';
      save(null);
      const answer = mocks.fetchQuote.getMockImplementation()!;
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      mocks.fetchQuote.mockImplementation(async (...args: unknown[]) => {
        await held;
        return answer(...args);
      });
      open(byDistance);
      // Sem a taxa, não promete um total.
      await settled(/Calculando/);
      release();
      await settled(/^TotalR\$ 37,00/);
      expect(screen.getByText('Rua das Flores, 120')).toBeVisible();
    });

    it('por distância, um CEP recusado não prende o cliente na sacola', async () => {
      mode = 'DISTANCE';
      save(null, '99999999');
      open(byDistance);
      await settled(/Total sem a entrega.*30,00/);
      expect(screen.getByRole('link', { name: /Continuar/ })).toBeInTheDocument();
    });
  });

  it('cobra o pedido mínimo do bairro só depois de escolhido', async () => {
    open();
    await settled(/35,00/);
    expect(screen.queryByText(/pedido mínimo/)).toBeNull();
    await chooseZone(/Outros bairros/);
    expect(await screen.findByText(/Faltam R\$\s20,00 para o pedido mínimo/)).toBeInTheDocument();
    expect(screen.getByText(/Pedido mínimo em Outros bairros/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Continuar/ })).toBeNull();
  });

  it('mantém o cupom ao trocar e segue barrando cupom inválido', async () => {
    useCartStore.setState({ couponCode: 'OK' });
    open();
    await settled(/Total a partir de.*32,00/);
    await chooseZone(/Centro/);
    await settled(/^TotalR\$ 32,00/);
    press(/Retirada/);
    await settled(/27,00/);

    act(() => useCartStore.setState({ couponCode: 'RUIM' }));
    expect(await screen.findByRole('button', { name: 'Revise o cupom' })).toBeDisabled();
    expect(screen.getByText('Cupom não encontrado.')).toBeInTheDocument();
  });

  it('mostra frete grátis na linha da entrega, sem repetir como economia', async () => {
    freeDelivery = true;
    open();
    await settled(/Total a partir de.*30,00/);
    await chooseZone(/Centro/);
    await settled(/^TotalR\$ 30,00/);
    expect(screen.getByText('Entrega · Centro').nextSibling).toHaveTextContent('Grátis');
    expect(screen.queryByText('Economia automática')).toBeNull();
  });

  it('pede outro bairro quando a loja deixa de atender o escolhido', async () => {
    removedZones = ['centro'];
    open();
    await settled(/Total a partir de.*35,00/);
    await chooseZone(/Centro/);
    fireEvent.click(await screen.findByRole('button', { name: /Escolher outro bairro/ }));
    expect(screen.getByText('Sem entrega neste bairro agora')).toBeInTheDocument();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('A região não está disponível.')).toBeInTheDocument();
  });

  it('oferece a retirada para quem não achou o bairro', async () => {
    open();
    await settled(/35,00/);
    press(/Escolha seu bairro/);
    await screen.findByRole('dialog');
    press(/Retirar na loja/);
    await settled(/^TotalR\$ 30,00/);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('esconde o seletor quando a loja só tem um modo', async () => {
    const { unmount } = open({ ...byZone, deliveryEnabled: false, deliveryZones: [] });
    await settled(/^TotalR\$ 30,00/);
    expect(screen.queryByRole('group', { name: 'Entrega ou retirada' })).toBeNull();
    expect(screen.getByText('Você busca na loja · sem taxa')).toBeInTheDocument();
    unmount();

    open({ ...byZone, pickupEnabled: false });
    await settled(/Total a partir de/);
    expect(screen.queryByRole('group', { name: 'Entrega ou retirada' })).toBeNull();
    press(/Escolha seu bairro/);
    await screen.findByRole('dialog');
    expect(screen.queryByText('Seu bairro não está na lista?')).toBeNull();
  });

  it('sem opções de entrega, a sacola não pergunta nem grava nada', async () => {
    open(null);
    await settled(/30,00/);
    expect(document.querySelector('.storefront-cart-fulfillment')).toBeNull();
    expect(requests[0]).toMatchObject({ modality: 'PICKUP' });
    fireEvent.click(await screen.findByRole('link', { name: /Continuar|Fechar pedido/ }));
    expect(draft()).toBeNull();
  });
});
