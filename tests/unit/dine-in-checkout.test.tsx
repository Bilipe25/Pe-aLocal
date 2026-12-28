import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  quote: vi.fn(),
  visit: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('@/features/orders/actions', () => ({ createDineInOrderAction: mocks.create }));
vi.mock('@/features/dining-room/actions', () => ({
  getDiningVisitAction: mocks.visit,
  requestDiningServiceAction: vi.fn(),
}));
vi.mock('@/hooks/use-checkout-quote', () => ({ useCheckoutQuote: mocks.quote }));
vi.mock('@/components/storefront/mercado-pago-device-script', () => ({
  MercadoPagoDeviceScript: () => null,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: mocks.replace }),
}));

import { DineInCheckout } from '@/components/storefront/dine-in-checkout';
import { readDiningVisit, rememberDiningVisit } from '@/lib/storefront/dining-visit';
import { useCartStore } from '@/stores/cart-store';

const scope = 'store-a:dine:table';

function quote(overrides: Record<string, unknown> = {}) {
  return {
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    quote: {
      canCheckout: true,
      subtotal: 1_800,
      total: 1_800,
      issues: [],
      quoteFingerprint: 'f',
      ...overrides,
    },
  };
}

function checkout(
  paymentMethods: Parameters<typeof DineInCheckout>[0]['paymentMethods'],
  loyaltyNote?: Parameters<typeof DineInCheckout>[0]['loyaltyNote'],
) {
  return render(
    <DineInCheckout
      tableToken="table-token"
      tableLabel="Mesa 04"
      storeSlug="loja"
      storeName="Loja teste"
      cartScopeId={scope}
      paymentMethods={paymentMethods}
      loyaltyNote={loyaltyNote}
    />,
  );
}

const cash = { method: 'CASH', processing: 'MANUAL' } as const;
const pix = { method: 'PIX', processing: 'ONLINE', publicKey: 'TEST' } as const;

describe('fechamento do pedido na mesa', () => {
  let session: Map<string, string>;

  beforeEach(() => {
    vi.clearAllMocks();
    const storage = () => {
      const values = new Map<string, string>();
      return {
        values,
        api: {
          getItem: (key: string) => values.get(key) ?? null,
          setItem: (key: string, value: string) => values.set(key, value),
          removeItem: (key: string) => values.delete(key),
        },
      };
    };
    vi.stubGlobal('localStorage', storage().api);
    const sessionArea = storage();
    session = sessionArea.values;
    vi.stubGlobal('sessionStorage', sessionArea.api);
    mocks.quote.mockReturnValue(quote());
    useCartStore.getState().setStore(scope, 'loja');
    useCartStore.getState().clearCart();
    useCartStore.getState().addItem({
      productId: 'produto-1',
      productName: 'Suco',
      basePrice: 900,
      unitPrice: 900,
      quantity: 2,
      notes: '',
      selectedOptions: [],
    });
  });

  it('explica por que o botão está desligado', () => {
    mocks.quote.mockReturnValue(
      quote({ canCheckout: false, issues: [{ code: 'X', message: 'A loja está fechada agora.' }] }),
    );
    checkout([cash]);
    expect(screen.getByText('A loja está fechada agora.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirmar pedido/ })).toBeDisabled();
  });

  it('avisa quando a loja não tem forma de pagamento na mesa', () => {
    checkout([]);
    expect(screen.getByText(/ainda não configurou o pagamento na mesa/)).toBeInTheDocument();
    expect(screen.queryByText('Como prefere pagar?')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirmar pedido/ })).toBeDisabled();
  });

  it('guarda a visita e a sacola do Pix para o cliente conseguir voltar', async () => {
    mocks.create.mockResolvedValue({
      success: true,
      data: {
        publicToken: 'order-token',
        orderNumber: 12,
        onlinePayment: true,
        diningSessionPublicToken: 'session-token',
      },
    });
    checkout([pix]);
    fireEvent.change(screen.getByLabelText('Como podemos chamar você?'), {
      target: { value: 'Ana' },
    });
    fireEvent.change(screen.getByLabelText('E-mail para gerar o Pix'), {
      target: { value: 'ana@exemplo.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar pedido/ }));
    // A cozinha só recebe depois do pagamento: vai direto pagar, sem dizer "recebido".
    expect(await screen.findByText('Abrindo o Pix…')).toBeInTheDocument();
    expect(mocks.replace).toHaveBeenCalledWith('/q/table-token/order/order-token');
    expect(screen.queryByText(/recebido/)).toBeNull();
    expect(readDiningVisit(scope)).toMatchObject({
      sessionToken: 'session-token',
      orderToken: 'order-token',
      orderTableToken: 'table-token',
    });
    expect(JSON.parse(session.get('online-order-cart:order-token')!)).toMatchObject({
      storeId: scope,
      snapshot: { items: [{ productName: 'Suco', quantity: 2 }] },
    });
  });

  it('em dinheiro, confirma que a equipe recebeu e deixa pedir mais', async () => {
    mocks.create.mockResolvedValue({
      success: true,
      data: {
        publicToken: 'order-token',
        orderNumber: 13,
        onlinePayment: false,
        diningSessionPublicToken: 'session-token',
      },
    });
    checkout([cash]);
    fireEvent.change(screen.getByLabelText('Como podemos chamar você?'), {
      target: { value: 'Ana' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar pedido/ }));
    expect(await screen.findByText('Pedido #13 recebido')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Acompanhar pedido' })).toHaveAttribute(
      'href',
      '/q/table-token/order/order-token',
    );
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('não pergunta nome e pagamento de novo na segunda rodada', () => {
    rememberDiningVisit(scope, {
      sessionToken: 'session-token',
      orderToken: 'order-token',
      orderNumber: 12,
      orderTableToken: 'table-token',
      customerName: 'Ana',
      paymentMethod: 'CASH',
    });
    mocks.visit.mockResolvedValue({ success: false, error: {} });
    checkout([pix, cash]);
    expect(screen.getByLabelText('Como podemos chamar você?')).toHaveValue('Ana');
    expect(screen.getByRole('radio', { name: /Dinheiro/ })).toBeChecked();
    expect(screen.getByRole('link', { name: 'Voltar à sacola' })).toHaveAttribute(
      'href',
      '/q/table-token/cart',
    );
  });

  it('envia o atendimento guardado e oferece a mesa nova quando o servidor recusa', async () => {
    rememberDiningVisit(scope, {
      sessionToken: 'session-token',
      orderToken: 'order-token',
      orderNumber: 12,
      orderTableToken: 'table-token',
    });
    const at = (tableToken: string, tableLabel: string) => ({
      success: true,
      data: { state: 'OPEN', tableToken, tableLabel, cartScopeId: 'store-a:dine:new' },
    });
    mocks.visit
      .mockResolvedValueOnce(at('table-token', 'Mesa 04'))
      .mockResolvedValue(at('new-token', 'Mesa 09'));
    mocks.create.mockResolvedValue({
      success: false,
      error: { code: 'DINING_TABLE_CHANGED', message: 'Seu atendimento foi para a Mesa 09.' },
    });
    checkout([cash]);
    fireEvent.change(screen.getByLabelText('Como podemos chamar você?'), {
      target: { value: 'Ana' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar pedido/ }));
    await waitFor(() => expect(mocks.create.mock.calls[0]?.[3]).toBe('session-token'));
    expect(await screen.findByRole('button', { name: 'Continuar na Mesa 09' })).toBeEnabled();
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it('avisa da fidelidade só quando a página pede', () => {
    const { unmount } = checkout([cash]);
    expect(screen.queryByText(/fidelidade/)).toBeNull();
    unmount();
    checkout([cash], { counts: false, minimumEarningValue: 0 });
    expect(screen.getByText('Pedidos na mesa ainda não contam para a fidelidade.')).toBeVisible();
  });

  it('com a opção ligada, só promete o ponto quando o pedido alcança o mínimo', () => {
    const { unmount } = checkout([cash], { counts: true, minimumEarningValue: 0 });
    expect(screen.getByText('Este pedido conta para a sua fidelidade.')).toBeVisible();
    unmount();
    checkout([cash], { counts: true, minimumEarningValue: 900_000 });
    expect(screen.queryByText('Este pedido conta para a sua fidelidade.')).toBeNull();
    expect(screen.getByText(/Só ganham ponto pedidos a partir de/)).toBeVisible();
  });
});
