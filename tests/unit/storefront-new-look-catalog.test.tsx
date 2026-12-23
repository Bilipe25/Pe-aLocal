import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CatalogView } from '@/components/storefront/catalog-view';
import { ConsumerRepurchaseSection } from '@/components/storefront/consumer-repurchase-section';
import { RecentOrdersSection } from '@/components/storefront/recent-orders-section';
import { getClosedNotice } from '@/components/storefront/storefront-catalog-island';
import { StorefrontLookProvider } from '@/components/storefront/storefront-look-context';
import { StorefrontSchedulingProvider } from '@/components/storefront/storefront-scheduling-context';
import { createDefaultCustomization } from '@/features/customization/domain';
import type { EffectiveStoreAvailability } from '@/features/stores/availability';
import { useCartStore } from '@/stores/cart-store';

const mocks = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
  repeat: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: mocks.toast }));
vi.mock('@/components/storefront/cart-fab', () => ({ CartFab: () => null }));
vi.mock('@/components/storefront/use-repeat-order', () => ({
  REPEAT_ORDER_LABEL: 'Pedir de novo',
  REPEAT_ORDER_BUSY_LABEL: 'Adicionando…',
  useRepeatOrder: () => ({ repeat: mocks.repeat, busyKey: null, dialog: null }),
}));

const STORE_ID = 'store-1';
const base = {
  description: null,
  imageUrl: null,
  imageAssetId: null,
  isFeatured: false,
  isSoldOut: false,
};
const FRIES = {
  ...base,
  id: 'fries',
  name: 'Batata',
  basePrice: 1000,
  requiresConfiguration: false,
};
const BURGER = {
  ...base,
  id: 'burger',
  name: 'Burger',
  basePrice: 2500,
  requiresConfiguration: true,
};
const SODA = {
  ...base,
  id: 'soda',
  name: 'Refrigerante',
  basePrice: 500,
  requiresConfiguration: false,
  isSoldOut: true,
};

function catalog({
  newLook = true,
  storeOpen = true as boolean | null,
  canSchedule = false,
  closedNotice = null as string | null,
} = {}) {
  return (
    <StorefrontLookProvider newLook={newLook}>
      <StorefrontSchedulingProvider canSchedule={canSchedule}>
        <CatalogView
          categories={[
            {
              id: 'category-1',
              name: 'Lanches',
              description: null,
              image: null,
              products: [FRIES, BURGER, SODA],
            },
          ]}
          banners={[]}
          storeId={STORE_ID}
          storeSlug="loja-1"
          storeOpen={storeOpen}
          closedNotice={closedNotice}
          customization={createDefaultCustomization()}
          personalizationSlot={<div data-testid="atalhos" />}
        />
      </StorefrontSchedulingProvider>
    </StorefrontLookProvider>
  );
}

function addLine(product: typeof FRIES, quantity: number, notes = '', options: string[] = []) {
  return useCartStore.getState().addItem({
    productId: product.id,
    productName: product.name,
    basePrice: product.basePrice,
    unitPrice: product.basePrice,
    quantity,
    notes,
    selectedOptions: options.map((id) => ({ id, name: id, price: 0 })),
  });
}

const cartItems = () => useCartStore.getState().items;

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // A sacola é relida do aparelho em `setStore`: sem isto, um teste herda a do anterior.
  vi.stubGlobal('localStorage', memoryStorage());
  useCartStore.setState({ storeId: null, storeSlug: null, items: [], couponCode: null });
  useCartStore.getState().setStore(STORE_ID, 'loja-1');
});

describe('cardápio no visual novo', () => {
  it('troca o "+" pelo contador, sem aviso na tela, e anuncia a quantidade', () => {
    render(catalog());

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Batata à sacola' }));
    const counter = screen.getByRole('group', { name: 'Quantidade de Batata na sacola' });
    expect(counter).toHaveTextContent('1');
    expect(screen.getByText('1 unidade de Batata na sacola.')).toBeInTheDocument();

    fireEvent.click(within(counter).getByRole('button', { name: 'Aumentar Batata' }));
    expect(counter).toHaveTextContent('2');
    expect(cartItems()).toMatchObject([{ productId: 'fries', quantity: 2 }]);
    expect(mocks.toast.success).not.toHaveBeenCalled();
  });

  it('volta ao "+" quando chega a zero e devolve o foco a ele', () => {
    addLine(FRIES, 1);
    render(catalog());

    fireEvent.click(screen.getByRole('button', { name: 'Tirar Batata da sacola' }));

    const add = screen.getByRole('button', { name: 'Adicionar Batata à sacola' });
    expect(add).toHaveFocus();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(cartItems()).toHaveLength(0);
    expect(screen.getByText('Batata saiu da sacola.')).toBeInTheDocument();
  });

  it('diminui primeiro a linha sem observação', () => {
    addLine(FRIES, 1, 'Sem sal');
    addLine(FRIES, 1);
    render(catalog());

    expect(screen.getByRole('group')).toHaveTextContent('2');
    fireEvent.click(screen.getByRole('button', { name: 'Diminuir Batata' }));

    expect(cartItems()).toMatchObject([{ notes: 'Sem sal', quantity: 1 }]);
    expect(screen.getByRole('group')).toHaveTextContent('1');
  });

  it('avisa ao tentar passar do limite de 99', () => {
    addLine(FRIES, 99);
    render(catalog());

    fireEvent.click(screen.getByRole('button', { name: 'Aumentar Batata' }));

    expect(mocks.toast.error).toHaveBeenCalledOnce();
    expect(cartItems()[0].quantity).toBe(99);
  });

  it('soma as variações do produto com opções em "N na sacola", sem contador', () => {
    addLine(BURGER, 1, '', ['ao-ponto']);
    addLine(BURGER, 2, '', ['bem-passado']);
    render(catalog());

    expect(screen.getByText('3 na sacola')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver produto: Burger, 3 na sacola' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Ver opções de Burger' })).toBeEnabled();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('ignora a sacola de outra loja', () => {
    addLine(FRIES, 2);
    render(catalog());
    expect(screen.getByRole('group')).toBeInTheDocument();

    act(() => useCartStore.setState({ storeId: 'outra-loja' }));

    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('não mostra coração no cartão nem "+" no produto esgotado', () => {
    render(catalog());

    expect(screen.queryByRole('button', { name: /favorit/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Produto esgotado: Refrigerante' })).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Adicionar Refrigerante à sacola' }),
    ).not.toBeInTheDocument();
  });

  it('com a loja fechada tira o "+", mantém a consulta e mostra o aviso', () => {
    addLine(FRIES, 2);
    const { container } = render(
      catalog({ storeOpen: false, closedNotice: 'Abre hoje às 18:00.' }),
    );

    expect(container.querySelector('.storefront-product-cart')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver produto: Batata, 2 na sacola' })).toBeEnabled();
    expect(screen.getByText('Abre hoje às 18:00.')).toBeInTheDocument();
    // Esgotado e fechado ao mesmo tempo: as duas classes precisam existir separadas.
    expect(container.querySelector('.is-disabled.is-closed')).not.toBeNull();
  });

  it('fechada mas com agendamento, o "+" continua funcionando', () => {
    render(catalog({ storeOpen: false, canSchedule: true }));

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Batata à sacola' }));

    expect(cartItems()).toMatchObject([{ productId: 'fries', quantity: 1 }]);
  });

  it('com a chave desligada nada muda: coração, "Opções" e aviso de sempre', () => {
    const { container } = render(catalog({ newLook: false, closedNotice: 'Aviso novo' }));

    expect(screen.getByRole('button', { name: 'Favoritar Batata' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver opções de Burger' })).toHaveTextContent(
      'Opções',
    );
    expect(screen.queryByText('Aviso novo')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('atalhos')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Batata à sacola' }));
    expect(mocks.toast.success).toHaveBeenCalledOnce();
    expect(container.querySelector('.storefront-product-cart')).toBeNull();
    expect(screen.queryByText('1 na sacola')).not.toBeInTheDocument();
  });
});

describe('aviso de loja sem pedidos', () => {
  const availability = (patch: Partial<EffectiveStoreAvailability>) =>
    ({
      acceptingOrders: false,
      state: 'CLOSED_BY_SCHEDULE',
      reason: 'Fechada agora pelo horário. Abre hoje às 18:00.',
      ...patch,
    }) as EffectiveStoreAvailability;

  it.each([
    [null, false, null],
    [availability({ acceptingOrders: true, state: 'OPEN' }), false, null],
    [availability({}), false, 'Abre hoje às 18:00.'],
    [availability({}), true, 'escolha o horário'],
    [availability({ state: 'PAUSED' }), false, 'pausados'],
    [availability({ state: 'MANUALLY_CLOSED' }), false, 'não está recebendo pedidos'],
  ])('caso %#', (value, canSchedule, expected) => {
    const notice = getClosedNotice(value, canSchedule);
    if (expected === null) expect(notice).toBeNull();
    else expect(notice).toContain(expected);
  });
});

describe('peça de novo no visual novo', () => {
  it('resume o pedido recente e repete em um toque', () => {
    render(
      <StorefrontLookProvider newLook>
        <RecentOrdersSection
          storeId={STORE_ID}
          storeSlug="loja-1"
          orders={[
            {
              id: 'order-1',
              orderNumber: 12,
              lastPurchasedAt: '2026-12-01T12:00:00.000Z',
              timeAgoLabel: 'há 3 dias',
              totalItemCount: 3,
              totalCents: 2500,
              itemsSummary: '',
              extraItemsCount: 0,
              thumbnails: [],
              extraThumbnailsCount: 0,
              items: [
                { productId: 'soda', productName: 'Refrigerante', quantity: 1 },
                { productId: 'fries', productName: 'Batata', quantity: 2 },
              ],
            } as never,
          ]}
        />
      </StorefrontLookProvider>,
    );

    expect(screen.getByText('1× Refrigerante · 2× Batata')).toBeInTheDocument();
    expect(screen.getByText(/25,00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pedir de novo: pedido 12' }));
    expect(mocks.repeat).toHaveBeenCalledWith({ orderId: 'order-1' }, 'order-1');
  });

  it('mostra o pedido de sempre com a quantidade de vezes', () => {
    render(
      <StorefrontLookProvider newLook>
        <ConsumerRepurchaseSection
          storeId={STORE_ID}
          storeSlug="loja-1"
          shortcuts={{
            usual: {
              orderId: 'order-2',
              orderNumber: 7,
              occurrences: 4,
              items: [{ productName: 'Burger', quantity: 1 }],
              extraItemsCount: 1,
            },
            frequent: [],
          }}
        />
      </StorefrontLookProvider>,
    );

    expect(screen.getByText('1× Burger · +1 item')).toBeInTheDocument();
    expect(screen.getByText('Seu de sempre · 4 vezes')).toBeInTheDocument();
  });
});
