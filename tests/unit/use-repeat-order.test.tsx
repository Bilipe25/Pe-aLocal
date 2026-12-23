import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RepeatOrderNotice } from '@/components/storefront/repeat-order-notice';
import { useRepeatOrder } from '@/components/storefront/use-repeat-order';
import { readRepeatOrderNotice } from '@/features/storefront/repeat-order';
import { useCartStore } from '@/stores/cart-store';
import type { PublicRepeatOrderResponseDto } from '@/types/storefront';

const { pushMock, toastMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  toastMock: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: pushMock }) }));
vi.mock('sonner', () => ({ toast: toastMock }));

const STORE_ID = 'store-repeat';
const STORE_SLUG = 'loja-repeat';

function readyItem(productId: string, productName: string, extra: object = {}) {
  return {
    productId,
    productName,
    basePrice: 2000,
    unitPrice: 2000,
    quantity: 1,
    notes: '',
    imageUrl: null,
    imageAssetId: null,
    selectedOptions: [],
    priceChanged: false,
    previousUnitPrice: 2000,
    ...extra,
  };
}

function mockRepeatResponse(body: PublicRepeatOrderResponseDto) {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

function Harness() {
  const { repeat, busyKey, dialog } = useRepeatOrder({ storeId: STORE_ID, storeSlug: STORE_SLUG });
  return (
    <>
      <button type="button" onClick={() => void repeat({ trackingToken: 't-1' }, 't-1')}>
        {busyKey ? 'Montando' : 'Repetir'}
      </button>
      {dialog}
    </>
  );
}

function cartLines() {
  return useCartStore.getState().items.map((item) => `${item.quantity}× ${item.productName}`);
}

beforeEach(() => {
  window.sessionStorage.removeItem(`pedidolocal:repeat-notice:${STORE_ID}`);
  pushMock.mockReset();
  Object.values(toastMock).forEach((fn) => fn.mockReset());
  useCartStore.getState().setStore(STORE_ID, STORE_SLUG);
  useCartStore.getState().clearCart();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useRepeatOrder', () => {
  it('monta a sacola, conta o que ficou de fora e leva até a sacola', async () => {
    mockRepeatResponse({
      readyItems: [
        readyItem('p-salada', 'X-Salada', {
          unitPrice: 2600,
          previousUnitPrice: 2400,
          priceChanged: true,
        }),
      ],
      issues: [
        {
          productId: 'p-bacon',
          productName: 'X-Bacon',
          reason: 'SOLD_OUT',
          message: 'X-Bacon está esgotado hoje.',
        },
      ],
    });
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Repetir' }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/loja-repeat?sacola=1'));
    expect(cartLines()).toEqual(['1× X-Salada']);
    expect(toastMock.success).toHaveBeenCalledWith('1 item na sacola. 1 ficou de fora.');
    expect(toastMock.warning).not.toHaveBeenCalled();
    expect(readRepeatOrderNotice(STORE_ID)).toMatchObject({
      issues: [{ productName: 'X-Bacon', reason: 'SOLD_OUT' }],
      priceChanges: [{ productName: 'X-Salada', previousUnitPrice: 2400, unitPrice: 2600 }],
    });
  });

  it('pergunta antes de mexer numa sacola com itens e junta quando pedido', async () => {
    useCartStore.getState().addItem({ ...readyItem('p-coca', 'Coca-Cola'), imageAlt: 'Coca' });
    mockRepeatResponse({ readyItems: [readyItem('p-coca', 'Coca-Cola')], issues: [] });
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Repetir' }));
    expect(await screen.findByText('Sua sacola já tem 1 item')).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Juntar com a sacola' }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/loja-repeat?sacola=1'));
    expect(cartLines()).toEqual(['2× Coca-Cola']);
  });

  it('troca a sacola pela do pedido quando o cliente escolhe trocar', async () => {
    useCartStore.getState().addItem({ ...readyItem('p-batata', 'Batata'), imageAlt: 'Batata' });
    mockRepeatResponse({ readyItems: [readyItem('p-coca', 'Coca-Cola')], issues: [] });
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Repetir' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar pela deste pedido' }));

    await waitFor(() => expect(pushMock).toHaveBeenCalled());
    expect(cartLines()).toEqual(['1× Coca-Cola']);
  });

  it('não mexe na sacola se o cliente fecha a pergunta', async () => {
    useCartStore.getState().addItem({ ...readyItem('p-batata', 'Batata'), imageAlt: 'Batata' });
    mockRepeatResponse({ readyItems: [readyItem('p-coca', 'Coca-Cola')], issues: [] });
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Repetir' }));
    await screen.findByText('Sua sacola já tem 1 item');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Repetir' })).toBeEnabled());
    expect(pushMock).not.toHaveBeenCalled();
    expect(cartLines()).toEqual(['1× Batata']);
  });

  it('diz o nome e o motivo quando nada pôde voltar para a sacola', async () => {
    mockRepeatResponse({
      readyItems: [],
      issues: [
        { productId: 'p1', productName: 'X-Bacon', reason: 'SOLD_OUT', message: '' },
        { productId: 'p2', productName: 'Pizza', reason: 'UNAVAILABLE', message: '' },
      ],
    });
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: 'Repetir' }));

    await waitFor(() =>
      expect(toastMock.warning).toHaveBeenCalledWith(
        'Nenhum item pôde voltar para a sacola: X-Bacon (esgotado hoje) e Pizza (saiu do cardápio).',
      ),
    );
    expect(pushMock).not.toHaveBeenCalled();
  });
});

describe('RepeatOrderNotice', () => {
  it('mostra na sacola o que ficou de fora e o preço que mudou, até ser fechado', async () => {
    window.sessionStorage.setItem(
      `pedidolocal:repeat-notice:${STORE_ID}`,
      JSON.stringify({
        issues: [{ productName: 'X-Bacon', reason: 'SOLD_OUT' }],
        priceChanges: [{ productName: 'X-Salada', previousUnitPrice: 2400, unitPrice: 2600 }],
        createdAt: Date.now(),
      }),
    );
    render(<RepeatOrderNotice storeId={STORE_ID} />);

    const notice = await screen.findByRole('status');
    expect(notice).toHaveTextContent('Um item do pedido anterior ficou de fora');
    expect(notice).toHaveTextContent('X-Bacon: esgotado hoje');
    expect(notice).toHaveTextContent(/X-Salada: R\$\s26,00 \(\+R\$\s2,00\)/);

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }));
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(readRepeatOrderNotice(STORE_ID)).toBeNull();
  });

  it('descarta aviso antigo', async () => {
    window.sessionStorage.setItem(
      `pedidolocal:repeat-notice:${STORE_ID}`,
      JSON.stringify({ issues: [], priceChanges: [], createdAt: Date.now() - 60 * 60 * 1000 }),
    );
    render(<RepeatOrderNotice storeId={STORE_ID} />);
    await act(async () => {});
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
