// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { quote, repeat } = vi.hoisted(() => ({ quote: vi.fn(), repeat: vi.fn() }));
vi.mock('@/features/pos/actions', () => ({
  createPosOrderAction: vi.fn(),
  createPosShortcutAction: vi.fn(),
  deactivatePosTerminalAction: vi.fn(),
  deletePosShortcutAction: vi.fn(),
  discardPosDraftAction: vi.fn(),
  getPosManualDiscountReportAction: vi.fn(),
  getPosOperationalOverviewAction: vi.fn(),
  findPosLoyaltyCustomerAction: vi.fn(async () => ({ success: true, data: null })),
  listOpenPosDraftsAction: vi.fn(async () => ({ success: true, data: [] })),
  lookupPosCustomerAction: vi.fn(),
  quotePosOrderAction: quote,
  repeatPosOrderAction: repeat,
  reorderPosShortcutsAction: vi.fn(),
  resumePosDraftAction: vi.fn(),
  savePosDraftAction: vi.fn(),
  savePosTerminalAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/hooks/use-order-realtime', () => ({ useOrderRealtime: () => 'connected' }));
vi.mock('@/features/notifications/components/notification-bell', () => ({
  NotificationBell: () => null,
}));
vi.mock('@/features/store-day/components/cash-movement-sheet', () => ({
  CashMovementSheet: () => null,
}));

import { PosWorkspace } from '@/features/pos/components/pos-workspace';

const CENTRO = '00000000-0000-4000-8000-0000000000c1';
const PRAIA = '00000000-0000-4000-8000-0000000000c2';
const SAVED = '00000000-0000-4000-8000-0000000000a1';
const LINE = '20000000-0000-4000-8000-000000000001';

const initialData = {
  userId: 'ana',
  store: { id: 'loja', name: 'Loja', slug: 'loja', city: 'Aracaju', phone: null },
  settings: {
    pickupEnabled: true,
    deliveryEnabled: true,
    deliveryFeeMode: 'ZONES',
    acceptsCash: true,
  },
  capabilities: { canConfirmPayment: true, canViewRecentOrders: true },
  availability: { blocksPos: false, state: 'OPEN' },
  categories: [],
  products: [
    {
      id: 'p',
      name: 'X-Bacon',
      basePrice: 3000,
      categoryId: 'c',
      isAvailable: true,
      isSoldOut: false,
      optionGroups: [],
    },
  ],
  offers: [],
  tables: [],
  deliveryZones: [
    { id: CENTRO, name: 'Centro', fee: 500 },
    { id: PRAIA, name: 'Praia', fee: 900 },
  ],
  operations: { terminals: [], shortcuts: [], recentOrders: [], overview: null },
};

function quoted(issues: Array<{ code: string; message: string; lineId?: string }> = []) {
  return {
    success: true,
    data: {
      quote: {
        subtotal: 3000,
        discount: 0,
        manualDiscount: 0,
        deliveryFee: 500,
        total: 3500,
        canCheckout: issues.length === 0,
        issues,
        quoteFingerprint: 'a'.repeat(64),
      },
      availabilityWarning: null,
    },
  };
}

/** Abre o PDV com um pedido de entrega em montagem, como ao recarregar a página. */
function open(
  address: Record<string, unknown> = {},
  settings: Record<string, unknown> = {},
  loyaltyRewardId?: string,
) {
  const deliveryAddress = {
    deliveryZoneId: CENTRO,
    postalCode: '',
    street: 'Rua A',
    number: '10',
    complement: '',
    neighborhood: 'Centro',
    city: 'Aracaju',
    state: 'SE',
    reference: '',
    label: 'OTHER',
    ...address,
  };
  window.sessionStorage.setItem('pedidolocal:pos-tab', 'aba');
  window.localStorage.setItem(
    'pedidolocal:pos:v2:cart:loja:ana:aba',
    JSON.stringify({
      tabId: 'aba',
      savedAt: Date.now(),
      activeDraft: null,
      address: deliveryAddress,
      lines: [],
      intent: {
        modality: 'DELIVERY',
        loyaltyRewardId,
        customerId: undefined,
        customerName: 'Ana Ribeiro',
        customerPhone: '(79) 98888-0001',
        deliveryAddress,
        items: [
          { kind: 'PRODUCT', lineId: LINE, productId: 'p', quantity: 1, notes: '', optionIds: [] },
        ],
        notes: '',
      },
    }),
  );
  render(
    <PosWorkspace
      initialData={
        {
          ...initialData,
          settings: { ...initialData.settings, ...settings },
          capabilities: {
            ...initialData.capabilities,
            canUseLoyaltyReward: Boolean(loyaltyRewardId),
          },
        } as never
      }
    />,
  );
}
const finalize = () => screen.getByRole('button', { name: 'Escolher pagamento' });
const sentAddress = () => quote.mock.calls.at(-1)?.[0].deliveryAddress;

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  quote.mockResolvedValue(quoted());
});
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('textos do PDV', () => {
  it('enquanto recalcula mostra Atualizando, segura o botão e nunca mostra o total antigo como certo', async () => {
    open();
    await waitFor(() => expect(finalize()).toBeEnabled());
    let answer: (value: unknown) => void = () => undefined;
    quote.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    fireEvent.change(screen.getByLabelText('Região de entrega'), { target: { value: PRAIA } });
    expect((await screen.findAllByText('Atualizando'))[0]).toBeVisible();
    expect(finalize()).toBeDisabled();
    await waitFor(() => expect(quote).toHaveBeenCalledTimes(2));
    answer(quoted());
    await waitFor(() => expect(finalize()).toBeEnabled());
    expect(screen.queryByText('Atualizando')).toBeNull();
  });

  it('sem o endereço, mostra a soma dos itens em vez de um total com a taxa antiga', async () => {
    open();
    await waitFor(() => expect(finalize()).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Rua'), { target: { value: '' } });
    expect(await screen.findByText('Soma dos itens')).toBeVisible();
    expect(screen.getByText('A calcular')).toBeVisible();
    expect(screen.queryByText('Total')).toBeNull();
    expect(screen.queryByText(/35,00/)).toBeNull();
    expect(finalize()).toBeDisabled();
  });

  it('traduz o status e avisa o preço que mudou ao repetir', async () => {
    repeat.mockResolvedValue({
      success: true,
      data: {
        issues: [],
        readyItems: [
          {
            productId: 'p',
            productName: 'X-Bacon',
            unitPrice: 3000,
            previousUnitPrice: 2800,
            priceChanged: true,
            quantity: 1,
            notes: '',
            selectedOptions: [],
          },
        ],
      },
    });
    const recent = (status: string, orderNumber: number) => ({
      id: `o${orderNumber}`,
      orderNumber,
      status,
      total: 2800,
      customerName: '',
      posTerminalLabelSnapshot: null,
      createdBy: { name: 'Ana' },
      _count: { items: 1 },
    });
    render(
      <PosWorkspace
        initialData={
          {
            ...initialData,
            operations: {
              ...initialData.operations,
              recentOrders: [recent('DELIVERED', 1), recent('OUT_FOR_DELIVERY', 2)],
            },
          } as never
        }
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Últimos' }));
    expect(screen.getByText('Entregue')).toBeVisible();
    expect(screen.getByText('Saiu para entrega')).toBeVisible();
    expect(screen.getAllByText(/^1 item ·/)).toHaveLength(2);
    expect(screen.queryByText(/Sem terminal|DELIVER/)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Repetir pedido' })[0]!);
    expect(
      await screen.findByText(/X-Bacon mudou de preço: era R\$\s28,00, agora R\$\s30,00\./),
    ).toBeVisible();
  });
});

describe('entrega no PDV', () => {
  it('mostra por que o pedido não pode ser finalizado e libera depois de corrigir', async () => {
    quote.mockResolvedValue(
      quoted([
        {
          code: 'OUTSIDE_DELIVERY_AREA',
          message: 'O CEP informado não pertence à região escolhida.',
        },
      ]),
    );
    open({ postalCode: '49999999' });

    const reason = await screen.findByText('O CEP informado não pertence à região escolhida.');
    expect(reason.closest('[role="alert"]')).not.toBeNull();
    expect((finalize() as HTMLButtonElement).disabled).toBe(true);

    quote.mockResolvedValue(quoted());
    fireEvent.change(screen.getByLabelText('CEP'), { target: { value: '49000000' } });
    await waitFor(() => expect((finalize() as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText('O CEP informado não pertence à região escolhida.')).toBeNull();
  });

  it('com o pedido bloqueado, o prêmio diz por que não entrou em vez de seguir calculando', async () => {
    quote.mockResolvedValue(quoted([{ code: 'DELIVERY_ZONE', message: 'Escolha outra região.' }]));
    open({}, {}, 'r1');
    expect(await screen.findByText('Escolha outra região.')).toBeVisible();
    expect(screen.getByText('O prêmio não entrou neste pedido')).toBeVisible();
    expect(screen.queryByText('Calculando…')).toBeNull();
  });

  it('não repete perto do total o aviso que já aparece no item', async () => {
    quote.mockResolvedValue(
      quoted([{ code: 'OPTION_UNAVAILABLE', message: 'Bacon acabou hoje.', lineId: LINE }]),
    );
    open();
    await screen.findByText(/Bacon acabou hoje\./);
    expect(screen.getAllByText(/Bacon acabou hoje\./)).toHaveLength(1);
  });

  it('avisa que o CEP está errado em vez de pedir a conta', async () => {
    open({ postalCode: '4900' });
    expect(await screen.findByText(/O CEP tem 8 números/)).toBeTruthy();
    expect(screen.getByLabelText(/^CEP/).getAttribute('aria-invalid')).toBe('true');
    await new Promise((resolve) => window.setTimeout(resolve, 450));
    expect(quote).not.toHaveBeenCalled();
    expect((finalize() as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([
    [
      'CEP',
      () => fireEvent.change(screen.getByLabelText('CEP'), { target: { value: '49100000' } }),
    ],
    [
      'região',
      () =>
        fireEvent.change(screen.getByLabelText('Região de entrega'), { target: { value: PRAIA } }),
    ],
  ])('mudar %s de um endereço salvo passa a valer o que está na tela', async (_name, change) => {
    open({ customerAddressId: SAVED, postalCode: '49000000' });
    await waitFor(() => expect(sentAddress()?.customerAddressId).toBe(SAVED));
    change();
    await waitFor(() => expect(quote).toHaveBeenCalledTimes(2));
    expect(sentAddress().customerAddressId).toBeUndefined();
  });

  it('loja que cobra por distância continua esperando o CEP', async () => {
    open({ deliveryZoneId: '' }, { deliveryFeeMode: 'DISTANCE' });
    await screen.findByLabelText('CEP');
    await new Promise((resolve) => window.setTimeout(resolve, 450));
    expect(quote).not.toHaveBeenCalled();
    expect((finalize() as HTMLButtonElement).disabled).toBe(true);
  });
});
