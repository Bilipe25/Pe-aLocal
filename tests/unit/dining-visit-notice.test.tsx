import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ visit: vi.fn(), push: vi.fn() }));

vi.mock('@/features/dining-room/actions', () => ({ getDiningVisitAction: mocks.visit }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));

import { DiningVisitNotice } from '@/components/storefront/dining-visit-notice';
import { readDiningVisit, rememberDiningVisit } from '@/lib/storefront/dining-visit';
import { useCartStore } from '@/stores/cart-store';

const oldScope = 'store-a:dine:old';
const newScope = 'store-a:dine:new';
const visit = {
  sessionToken: 'session-token',
  orderToken: 'order-token',
  orderNumber: 12,
  orderTableToken: 'old-table',
};

function open(tableToken: string, cartScopeId: string) {
  return {
    success: true,
    data: { state: 'OPEN', tableLabel: 'Mesa 09', tableToken, cartScopeId },
  };
}

describe('reencontro do atendimento da mesa', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
    rememberDiningVisit(oldScope, visit);
  });

  it('devolve o pedido e a conta depois de recarregar', async () => {
    mocks.visit.mockResolvedValue(open('old-table', oldScope));
    render(
      <DiningVisitNotice
        cartScopeId={oldScope}
        tableToken="old-table"
        storeSlug="loja"
        showOrder
      />,
    );
    expect(await screen.findByRole('link', { name: 'Acompanhar pedido #12' })).toHaveAttribute(
      'href',
      '/q/old-table/order/order-token',
    );
    expect(screen.getByRole('link', { name: 'Ver pedidos e conta' })).toHaveAttribute(
      'href',
      '/q/s/session-token',
    );
  });

  it('esquece o atendimento encerrado', async () => {
    mocks.visit.mockResolvedValue({ success: true, data: { state: 'ENDED' } });
    const { container } = render(
      <DiningVisitNotice cartScopeId={oldScope} tableToken="old-table" storeSlug="loja" />,
    );
    await waitFor(() => expect(readDiningVisit(oldScope)).toBeNull());
    expect(container).toBeEmptyDOMElement();
  });

  it('leva a sacola para a mesa nova quando a equipe troca o cliente de lugar', async () => {
    mocks.visit.mockResolvedValue(open('new-table', newScope));
    useCartStore.getState().setStore(oldScope, 'loja');
    useCartStore.getState().addItem({
      productId: 'produto-1',
      productName: 'Suco',
      basePrice: 900,
      unitPrice: 900,
      quantity: 2,
      notes: '',
      selectedOptions: [],
    });
    render(
      <DiningVisitNotice
        cartScopeId={oldScope}
        tableToken="old-table"
        storeSlug="loja"
        movedOnly
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar na Mesa 09' }));
    expect(mocks.push).toHaveBeenCalledWith('/q/new-table/cart');
    expect(useCartStore.getState().storeId).toBe(newScope);
    expect(useCartStore.getState().items).toEqual([
      expect.objectContaining({ productName: 'Suco', quantity: 2 }),
    ]);
    expect(readDiningVisit(newScope)).toMatchObject(visit);
  });

  it('descarta visita vencida ou corrompida', () => {
    expect(readDiningVisit(oldScope, Date.now() + 13 * 60 * 60_000)).toBeNull();
    window.localStorage.setItem(`dining-visit:${newScope}`, '{"sessionToken":1}');
    expect(readDiningVisit(newScope)).toBeNull();
  });
});
