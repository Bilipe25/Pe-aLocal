import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useSyncExternalStore, type ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CartFab } from '@/components/storefront/cart-fab';
import { StorefrontCartBar } from '@/components/storefront/storefront-cart-bar';
import { StorefrontBottomNav } from '@/components/storefront/storefront-bottom-nav';
import { StorefrontCartWindow } from '@/components/storefront/storefront-cart-window';
import type { CartFulfillmentOptions } from '@/features/storefront/cart-fulfillment';
import { storefrontCartHref } from '@/features/storefront/cart-window';
import {
  dismissSentOrder,
  resetSentOrdersForTests,
  showSentOrder,
  type SentOrder,
} from '@/features/storefront/order-sent';
import type { EffectiveStoreAvailability } from '@/features/stores/availability';
import {
  closeCartWindow,
  openCartWindow,
  readCartWindowScroll,
} from '@/lib/navigation/cart-window';
import { useCartStore, type CartItem } from '@/stores/cart-store';
import type { PublicStoreSchedulingDto } from '@/types/storefront';

const mocks = vi.hoisted(() => ({ push: vi.fn(), fetchQuote: vi.fn(), pathname: '/loja' }));

const urlListeners = new Set<() => void>();
function subscribeToUrl(listener: () => void) {
  urlListeners.add(listener);
  return () => urlListeners.delete(listener);
}

// O Next acompanha pushState/replaceState e o voltar do navegador; o teste também.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, prefetch: vi.fn() }),
  usePathname: () => mocks.pathname,
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore(
        subscribeToUrl,
        () => window.location.search,
        () => '',
      ),
    ),
}));
vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({
    href,
    scroll,
    prefetch,
    ...props
  }: ComponentProps<'a'> & { scroll?: boolean; prefetch?: boolean }) => (
    <a href={href} data-scroll={String(scroll)} data-prefetch={String(prefetch)} {...props} />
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

const sentOrder: SentOrder = {
  kind: 'SENT',
  publicToken: 't',
  storeSlug: 'loja',
  orderPath: '/loja/order/t',
  menuPath: '/loja',
  orderNumber: 1,
  modality: 'PICKUP',
  when: null,
  scheduled: false,
  total: null,
};
const burger: CartItem = {
  id: 'burger',
  productId: 'burger',
  productName: 'X-Bacon',
  basePrice: 3000,
  quantity: 2,
  notes: '',
  selectedOptions: [],
  unitPrice: 3000,
};
const options: CartFulfillmentOptions = {
  deliveryEnabled: true,
  pickupEnabled: true,
  deliveryFeeMode: 'FIXED',
  deliveryZones: [],
  minDeliveryFee: 600,
  minOrderValue: 0,
  estimatedTime: '25–35 min',
  pickupAddress: 'Rua da loja, 100 · Centro',
  pickupMapHref: null,
};
const openStore: EffectiveStoreAvailability = {
  acceptingOrders: true,
  state: 'OPEN',
  reason: 'Aberta agora.',
  nextTransitionAt: null,
} as EffectiveStoreAvailability;
const closedStore = {
  ...openStore,
  acceptingOrders: false,
  state: 'CLOSED_BY_SCHEDULE',
  reason: 'Fechada agora. Abre às 18:00.',
} as EffectiveStoreAvailability;

let couponIsValid = true;
let fullSlots: string[] = [];
interface QuoteBody {
  scheduledFor?: string;
  couponCode?: string;
}
function respondQuote(body: QuoteBody) {
  const subtotal = useCartStore
    .getState()
    .items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const issues: Array<{ code: string; message: string }> = [];
  if (body.scheduledFor && fullSlots.includes(body.scheduledFor))
    issues.push({ code: 'SCHEDULE_UNAVAILABLE', message: 'Este horário acabou de lotar.' });
  if (body.couponCode && !couponIsValid)
    issues.push({ code: 'COUPON_INVALID', message: 'Cupom não encontrado.' });
  return {
    canCheckout: issues.length === 0,
    subtotal,
    automaticDiscount: 0,
    couponDiscount: 0,
    discount: 0,
    deliveryFee: 600,
    total: subtotal + 600,
    minOrderValue: 0,
    missingForMinimum: 0,
    lines: [],
    issues,
    adjustments: [],
    estimatedTime: null,
    deliveryZone: null,
  };
}

function Storefront({
  availability = openStore,
  scheduling = null,
  cartWindow = true,
}: {
  availability?: EffectiveStoreAvailability | null;
  scheduling?: PublicStoreSchedulingDto | null;
  cartWindow?: boolean;
}) {
  return (
    <>
      <div className="storefront-theme">
        <p>Cardápio da loja</p>
        {cartWindow && (
          <StorefrontCartWindow
            storeId="store"
            storeSlug="loja"
            storeName="Loja"
            availability={availability}
            scheduling={scheduling}
            fulfillmentOptions={options}
            offers={[]}
          />
        )}
        <StorefrontCartBar storeId="store" storeSlug="loja" />
        <StorefrontBottomNav storeId="store" storeSlug="loja" />
      </div>
      <div data-sonner-toaster="">
        <button type="button">Desfazer</button>
      </div>
    </>
  );
}

const cartTab = () =>
  document.querySelector<HTMLAnchorElement>('.storefront-bottom-nav [data-key="cart"]')!;
const cartWindow = () => screen.queryByRole('dialog', { name: 'Sua sacola' });

/** Toca na aba e devolve se o navegador seguiria o link. */
function tapCart() {
  let followed = true;
  act(() => {
    followed = fireEvent.click(cartTab());
  });
  return followed;
}

const realPush = window.history.pushState;
const realReplace = window.history.replaceState;
const notify = () => urlListeners.forEach((listener) => listener());

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pathname = '/loja';
  couponIsValid = true;
  fullSlots = [];
  mocks.fetchQuote.mockImplementation(async (_url: string, init: { body: string }) => ({
    ok: true,
    json: async () => respondQuote(JSON.parse(init.body) as QuoteBody),
  }));
  window.history.pushState = function (...args) {
    realPush.apply(window.history, args);
    notify();
  };
  window.history.replaceState = function (...args) {
    realReplace.apply(window.history, args);
    notify();
  };
  window.addEventListener('popstate', notify);
  realPush.call(window.history, null, '', '/loja');
  window.sessionStorage.clear();
  useCartStore.setState({
    storeId: 'store',
    storeSlug: 'loja',
    items: [burger],
    couponCode: null,
  });
});

afterEach(() => {
  window.removeEventListener('popstate', notify);
  window.history.pushState = realPush;
  window.history.replaceState = realReplace;
});

describe('sacola em janela', () => {
  it('abre por cima do cardápio sem trocar de página', async () => {
    render(<Storefront />);
    expect(cartWindow()).toBeNull();

    expect(tapCart()).toBe(false);

    const dialog = await screen.findByRole('dialog', { name: 'Sua sacola' });
    expect(dialog).toHaveAccessibleDescription('2 itens · Loja');
    expect(window.location.search).toBe('?sacola=1');
    expect(screen.getByText('Cardápio da loja')).toBeInTheDocument();
    expect(await within(dialog).findByText('X-Bacon')).toBeVisible();
    // Um só título e nenhuma segunda região principal na página.
    expect(within(dialog).queryByRole('main')).toBeNull();
    expect(within(dialog).queryByRole('link', { name: /voltar/i })).toBeNull();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('o voltar do celular fecha a sacola e mantém o cliente no cardápio', async () => {
    render(<Storefront />);
    tapCart();
    await screen.findByRole('dialog');

    act(() => window.history.back());

    await waitFor(() => expect(cartWindow()).toBeNull());
    expect(window.location.pathname + window.location.search).toBe('/loja');
  });

  it('o X desfaz a abertura, sem deixar uma entrada a mais no histórico', async () => {
    render(<Storefront />);
    const back = vi.spyOn(window.history, 'back');
    tapCart();
    await screen.findByRole('dialog');

    const close = screen.getByRole('button', { name: 'Fechar sacola' });
    fireEvent.click(close);
    fireEvent.click(close);

    await waitFor(() => expect(cartWindow()).toBeNull());
    expect(back).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('');
    back.mockRestore();
  });

  it('por link direto já aparece aberta, e o X só limpa o endereço', async () => {
    realPush.call(window.history, null, '', '/loja?coupon=OI10&sacola=1');
    const back = vi.spyOn(window.history, 'back');
    render(<Storefront />);

    const dialog = await screen.findByRole('dialog', { name: 'Sua sacola' });
    expect(dialog).toHaveAttribute('data-instant', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Fechar sacola' }));

    await waitFor(() => expect(cartWindow()).toBeNull());
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname + window.location.search).toBe('/loja?coupon=OI10');
    back.mockRestore();
  });

  it('preserva o cupom da divulgação ao abrir', () => {
    realPush.call(window.history, null, '', '/loja?coupon=OI10');
    render(<Storefront />);
    tapCart();
    expect(new URLSearchParams(window.location.search).get('coupon')).toBe('OI10');
    expect(new URLSearchParams(window.location.search).get('sacola')).toBe('1');
  });

  it('Esc e "Adicionar mais itens" voltam ao cardápio', async () => {
    render(<Storefront />);
    tapCart();
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar mais itens' }));
    await waitFor(() => expect(cartWindow()).toBeNull());

    tapCart();
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(cartWindow()).toBeNull());
    expect(window.location.search).toBe('');
  });

  it('devolve o foco à aba que abriu a sacola', async () => {
    render(<Storefront />);
    cartTab().focus();
    tapCart();
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Fechar sacola' }));
    await waitFor(() => expect(cartTab()).toHaveFocus());
  });

  it('usar o "Desfazer" do aviso não fecha a sacola', async () => {
    render(<Storefront />);
    tapCart();
    await screen.findByRole('dialog');
    // O Radix só passa a ouvir toques de fora no ciclo seguinte.
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));

    const undo = screen.getByText('Desfazer');
    fireEvent.pointerDown(undo, { button: 0, pointerType: 'mouse' });
    fireEvent.click(undo);

    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(cartWindow()).toBeInTheDocument();
  });

  it('mostra a sacola vazia com a saída para o cardápio', async () => {
    useCartStore.setState({ items: [] });
    render(<Storefront />);
    tapCart();

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleDescription('Loja');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Explorar cardápio' }));
    await waitFor(() => expect(cartWindow()).toBeNull());
  });

  it('voltando de um pedido enviado, não mostra a sacola que ficou no histórico', async () => {
    showSentOrder(sentOrder);
    dismissSentOrder();
    useCartStore.getState().clearCart();
    window.history.replaceState(null, '', '/loja?sacola=1');
    render(<Storefront />);
    await waitFor(() => expect(cartWindow()).toBeNull());
    expect(window.location.search).toBe('');
    resetSentOrdersForTests();
  });

  it('continua avisando quando o cupom não vale', async () => {
    couponIsValid = false;
    useCartStore.setState({ couponCode: 'NADA' });
    render(<Storefront />);
    tapCart();
    expect(await screen.findByText(/Cupom não encontrado/)).toBeVisible();
  });

  it('espera o horário da loja antes de mostrar os itens', async () => {
    const { rerender } = render(<Storefront availability={null} />);
    tapCart();
    expect(await screen.findByText('Preparando sua sacola…')).toBeInTheDocument();
    expect(screen.queryByText('X-Bacon')).toBeNull();

    rerender(<Storefront />);
    expect(await screen.findByText('X-Bacon')).toBeVisible();
  });

  it('com a loja fechada pula os horários já lotados', async () => {
    const slots = ['18:00', '18:30', '19:00'].map((time) => ({
      startsAt: `2099-01-01T${time}:00.000Z`,
      endsAt: `2099-01-01T${time}:30.000Z`,
      localDate: '2099-01-01',
    }));
    fullSlots = [slots[0]!.startsAt, slots[1]!.startsAt];
    render(
      <Storefront
        availability={closedStore}
        scheduling={{ available: true, timeZone: 'America/Sao_Paulo', slotMinutes: 30, slots }}
      />,
    );
    tapCart();

    await waitFor(
      () =>
        expect(JSON.stringify(mocks.fetchQuote.mock.calls.at(-1))).toContain(slots[2]!.startsAt),
      { timeout: 4_000 },
    );
    await waitFor(() => expect(screen.queryByText(/acabou de lotar/)).toBeNull());
  });
});

describe('caminhos até a sacola', () => {
  it('nas outras abas o link leva ao cardápio com a sacola aberta', () => {
    mocks.pathname = '/loja/orders';
    render(<StorefrontBottomNav storeId="store" storeSlug="loja" />);
    expect(cartTab()).toHaveAttribute('href', '/loja?sacola=1');
    expect(cartTab()).not.toHaveAttribute('aria-haspopup');
    const url = window.location.href;
    // Sem cardápio na tela não há janela para abrir: segue o link.
    cartTab().addEventListener('click', (event) => {
      expect(event.defaultPrevented).toBe(false);
      event.preventDefault();
    });
    fireEvent.click(cartTab());
    expect(window.location.href).toBe(url);
  });

  it('a barra flutuante abre a janela no cardápio e devolve o foco ao fechar', async () => {
    render(<Storefront />);
    const bar = screen.getByRole('link', { name: /^Ver sacola com 2 itens, total/ });
    expect(bar).toHaveAttribute('aria-haspopup', 'dialog');
    bar.focus();
    expect(fireEvent.click(bar)).toBe(false);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar sacola' }));
    await waitFor(() => expect(cartWindow()).toBeNull());
    await waitFor(() => expect(bar).toHaveFocus());
  });

  it('nas outras abas a barra leva ao cardápio com a sacola aberta e some em /cart', () => {
    mocks.pathname = '/loja/orders';
    const { rerender } = render(<StorefrontCartBar storeId="store" storeSlug="loja" />);
    const bar = screen.getByRole('link', { name: /^Ver sacola/ });
    expect(bar).toHaveAttribute('href', '/loja?sacola=1');
    expect(bar).not.toHaveAttribute('aria-haspopup');

    mocks.pathname = '/loja/cart';
    rerender(<StorefrontCartBar storeId="store" storeSlug="loja" />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('abrir em outra guia continua sendo do navegador', () => {
    render(<Storefront />);
    fireEvent.click(cartTab(), { ctrlKey: true });
    expect(window.location.search).toBe('');
  });

  it('a barra "Ver sacola" usa a mesma janela', () => {
    const onOpen = vi.fn((event: React.MouseEvent) => event.preventDefault());
    render(<CartFab storeId="store" href="/loja?sacola=1" onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('link'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('sem a janela na tela, o toque segue o link para a sacola no cardápio', () => {
    render(<Storefront cartWindow={false} />);
    expect(cartTab()).toHaveAttribute('href', '/loja?sacola=1');
    expect(openCartWindow()).toBe(false);
    expect(storefrontCartHref('loja')).toBe('/loja?sacola=1');
  });

  it('guarda o ponto do cardápio para a volta do checkout', () => {
    render(<Storefront />);
    vi.stubGlobal('scrollY', 712);
    expect(openCartWindow()).toBe(true);
    vi.unstubAllGlobals();
    expect(readCartWindowScroll()).toBe(712);

    // Outra loja, ou o cardápio sem a sacola, começa do topo.
    realReplace.call(window.history, null, '', '/outra?sacola=1');
    expect(readCartWindowScroll()).toBe(0);
    realReplace.call(window.history, null, '', '/loja');
    expect(readCartWindowScroll()).toBe(0);
  });

  it('fechar sem janela aberta não sai da página', () => {
    const back = vi.spyOn(window.history, 'back');
    closeCartWindow();
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/loja');
    back.mockRestore();
  });
});
