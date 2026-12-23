import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CartView } from '@/components/storefront/cart-view';
import { ComboConfigurator } from '@/components/storefront/storefront-offers';
import { StorefrontLookProvider } from '@/components/storefront/storefront-look-context';
import { useCartStore, type CartItem } from '@/stores/cart-store';

const mocks = vi.hoisted(() => ({ push: vi.fn(), fetchQuote: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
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

const burger: CartItem = {
  id: 'burger',
  productId: 'burger',
  productName: 'X-Bacon',
  basePrice: 3000,
  quantity: 1,
  notes: '',
  selectedOptions: [{ id: 'medium', name: 'Ao ponto', price: 0 }],
  unitPrice: 3000,
};
const soda: CartItem = {
  ...burger,
  id: 'soda',
  productId: 'soda',
  productName: 'Refrigerante',
  basePrice: 500,
  selectedOptions: [],
  unitPrice: 500,
};

let respond: Array<() => void> = [];
let minOrderValue = 0;

/** O servidor só responde quando o teste chama `answer()`. */
function answer() {
  return act(async () => {
    respond.splice(0).forEach((resolve) => resolve());
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  respond = [];
  minOrderValue = 0;
  mocks.fetchQuote.mockImplementation((_url: string, init: { body: string }) => {
    const { couponCode } = JSON.parse(init.body) as { couponCode?: string };
    const { items } = useCartStore.getState();
    const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const missingForMinimum = Math.max(0, minOrderValue - subtotal);
    const discount = couponCode === 'OK' ? 300 : 0;
    const invalid = Boolean(couponCode) && couponCode !== 'OK';
    const payload = {
      canCheckout: !invalid && missingForMinimum === 0,
      subtotal,
      discount,
      couponDiscount: discount,
      deliveryFee: 0,
      total: subtotal - discount,
      coupon: discount ? { code: 'OK', discount } : null,
      minOrderValue,
      missingForMinimum,
      issues: invalid ? [{ code: 'COUPON_INVALID', message: 'Cupom não encontrado.' }] : [],
      lines: items.map((item) => ({
        lineId: item.id,
        productName: item.productName,
        quantity: item.quantity,
        imageUrl: null,
        imageAssetId: null,
        options: item.selectedOptions,
        unitPrice: item.unitPrice,
        itemTotal: item.unitPrice * item.quantity,
      })),
    };
    return new Promise((resolve) => {
      respond.push(() => resolve({ ok: true, json: async () => payload }));
    });
  });
  useCartStore.setState({
    storeId: 'store',
    storeSlug: 'loja',
    items: [burger, soda],
    couponCode: null,
  });
});

async function renderCart(
  couponCode: string | null = null,
  props: Partial<ComponentProps<typeof CartView>> = {},
) {
  useCartStore.setState({ couponCode });
  render(
    <StorefrontLookProvider newLook>
      <CartView
        storeId="store"
        storeSlug="loja"
        storeName="Burger do Zé"
        acceptingOrders
        unavailableReason=""
        deliveryEnabled
        {...props}
      />
    </StorefrontLookProvider>,
  );
  await waitFor(() => expect(respond).toHaveLength(1));
  await answer();
}

const total = () => document.querySelector('.is-total dd')?.textContent;
const increase = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name: `Aumentar quantidade de ${name}` }));

describe('sacola no visual novo', () => {
  it('muda o total na hora, também com toques rápidos e resposta atrasada', async () => {
    await renderCart();
    expect(total()).toMatch(/35,00/);

    increase('Refrigerante');
    expect(total()).toMatch(/40,00/);
    increase('Refrigerante');
    expect(total()).toMatch(/45,00/);

    await waitFor(() => expect(respond).toHaveLength(1));
    // Servidor pensando: não volta ao valor antigo nem trava o botão.
    expect(total()).toMatch(/45,00/);
    expect(screen.getByRole('link', { name: /Continuar.*45,00/ })).toBeInTheDocument();
    expect(screen.queryByText(/Atualizando/)).not.toBeInTheDocument();
    await answer();
    expect(total()).toMatch(/45,00/);
  });

  it('guarda o toque em Continuar e só avança depois da confirmação', async () => {
    await renderCart();
    increase('Refrigerante');
    fireEvent.click(screen.getByRole('link', { name: /Continuar/ }));

    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.getByText('Confirmando os valores…')).toBeInTheDocument();
    await waitFor(() => expect(respond).toHaveLength(1));
    await answer();
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/loja/checkout'));
  });

  it('descarta o toque guardado quando a resposta impede o pedido', async () => {
    await renderCart();
    fireEvent.click(screen.getByRole('button', { name: 'Remover X-Bacon da sacola' }));
    minOrderValue = 2000;
    fireEvent.click(screen.getByRole('link', { name: /Continuar/ }));
    await waitFor(() => expect(respond).toHaveLength(1));
    await answer();

    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Faltam.*15,00/ })).toBeDisabled();
  });

  it('com cupom não mostra um total incerto e recupera o valor confirmado', async () => {
    await renderCart('OK');
    expect(total()).toMatch(/32,00/);
    expect(screen.getByText('Cupom OK aplicado')).toBeInTheDocument();

    increase('Refrigerante');
    expect(total()).toBe('Calculando…');
    expect(screen.getByText('Cupom OK aplicado')).toBeInTheDocument();

    await waitFor(() => expect(respond).toHaveLength(1));
    await answer();
    expect(total()).toMatch(/37,00/);
  });

  it('cupom inválido explica o bloqueio e libera ao remover', async () => {
    await renderCart('ERRADO');
    expect(screen.getByRole('alert')).toHaveTextContent('Cupom não encontrado.');
    expect(screen.getByRole('button', { name: 'Revise o cupom' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Remover cupom' }));
    await waitFor(() => expect(respond).toHaveLength(1));
    await answer();
    expect(screen.getByRole('link', { name: /Continuar/ })).toBeInTheDocument();
  });

  it('com a loja fechada explica o motivo e bloqueia', async () => {
    await renderCart(null, { acceptingOrders: false, unavailableReason: 'Abrimos às 18h.' });
    expect(screen.getByText('Abrimos às 18h.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Indisponível agora' })).toBeDisabled();
  });

  it('com a loja fechada e horário livre oferece agendar', async () => {
    await renderCart(null, {
      acceptingOrders: false,
      scheduling: {
        available: true,
        timeZone: 'America/Sao_Paulo',
        slots: [
          {
            startsAt: '2026-12-23T21:00:00.000Z',
            endsAt: '2026-12-23T21:30:00.000Z',
            localDate: '2026-12-23',
          },
        ],
      } as never,
    });
    expect(screen.getByRole('link', { name: /Agendar pedido/ })).toBeInTheDocument();
    expect(screen.getByText(/primeiro horário livre/)).toBeInTheDocument();
  });

  it('mostra Editar só em item personalizado, sem perder o toque na linha', async () => {
    await renderCart();
    expect(screen.getAllByText('Editar')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Editar X-Bacon' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Editar Refrigerante' })).toHaveAttribute(
      'tabindex',
      '0',
    );
    expect(screen.getByRole('button', { name: 'Remover X-Bacon da sacola' })).toHaveClass(
      'is-decrease',
      'is-remove',
    );
  });
});

describe('combo no visual novo', () => {
  const product = {
    id: 'burger',
    name: 'X-Bacon',
    description: null,
    imageUrl: null,
    imageAssetId: null,
    basePrice: 3000,
    isFeatured: false,
    isSoldOut: false,
    allowNotes: false,
    optionGroups: [
      {
        id: 'doneness',
        title: 'Ponto',
        description: null,
        isRequired: true,
        isMultiple: false,
        minSelections: 1,
        maxSelections: 1,
        options: [{ id: 'medium', name: 'Ao ponto', price: 0 }],
      },
    ],
  };
  const combo = (newLook: boolean) => (
    <StorefrontLookProvider newLook={newLook}>
      <ComboConfigurator
        offer={
          {
            kind: 'COMBO',
            id: 'combo',
            version: 1,
            name: 'Combo duplo',
            description: null,
            regularPrice: 6000,
            offerPrice: 5000,
            savings: 1000,
            imageUrl: null,
            imageAssetId: null,
            components: [{ comboItemId: 'item', quantity: 2, product }],
          } as never
        }
        storeOpen
        onClose={() => undefined}
      />
    </StorefrontLookProvider>
  );

  it('leva ao item do combo que falta, mesmo com o grupo repetido', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    useCartStore.setState({ items: [] });
    render(combo(true));
    fireEvent.click(screen.getAllByRole('radio', { name: 'Ao ponto' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: /^Adicionar/ }));

    expect(useCartStore.getState().items).toHaveLength(0);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getAllByRole('radio', { name: 'Ao ponto' })[1]).toHaveFocus();

    fireEvent.click(screen.getAllByRole('radio', { name: 'Ao ponto' })[1]!);
    fireEvent.click(screen.getByRole('button', { name: /^Adicionar/ }));
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it('com a chave desligada o botão continua apagado', () => {
    render(combo(false));
    expect(screen.getByRole('button', { name: /^Adicionar/ })).toBeDisabled();
  });
});
