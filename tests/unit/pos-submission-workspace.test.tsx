// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  quote: vi.fn(),
  repeat: vi.fn(),
  resume: vi.fn(),
  save: vi.fn(),
  drafts: vi.fn(),
}));
vi.mock('@/features/pos/actions', () => ({
  createPosOrderAction: mocks.create,
  createPosShortcutAction: vi.fn(),
  deactivatePosTerminalAction: vi.fn(),
  deletePosShortcutAction: vi.fn(),
  discardPosDraftAction: vi.fn(),
  getPosManualDiscountReportAction: vi.fn(),
  getPosOperationalOverviewAction: vi.fn(async () => ({ success: false, error: {} })),
  findPosLoyaltyCustomerAction: vi.fn(async () => ({ success: true, data: null })),
  listOpenPosDraftsAction: mocks.drafts,
  lookupPosCustomerAction: vi.fn(),
  quotePosOrderAction: mocks.quote,
  repeatPosOrderAction: mocks.repeat,
  reorderPosShortcutsAction: vi.fn(),
  resumePosDraftAction: mocks.resume,
  savePosDraftAction: mocks.save,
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

const ORDER = { id: 'pedido', orderNumber: 12, publicToken: 'token' };
const CART = 'pedidolocal:pos:v2:cart:';
const PENDING = 'pedidolocal:pos:v2:pending:';

const product = (id: string, name: string, basePrice: number) => ({
  id,
  name,
  basePrice,
  categoryId: 'c',
  isAvailable: true,
  isSoldOut: false,
  optionGroups: [],
});
const initialData = {
  userId: 'ana',
  store: { id: 'loja', name: 'Loja', slug: 'loja', city: 'Aracaju' },
  settings: {
    pickupEnabled: true,
    deliveryEnabled: true,
    deliveryFeeMode: 'ZONES',
    acceptsCash: true,
    acceptsPix: true,
    pixKey: 'loja@exemplo.com',
    pixKeyType: 'EMAIL',
  },
  capabilities: { canConfirmPayment: true, canViewRecentOrders: true },
  availability: { blocksPos: false, state: 'OPEN' },
  categories: [],
  products: [product('x', 'X-Bacon', 3000), product('c', 'Coca', 700)],
  offers: [],
  tables: [],
  deliveryZones: [{ id: 'z', name: 'Centro', fee: 500 }],
  operations: {
    terminals: [],
    shortcuts: [],
    recentOrders: [
      {
        id: 'antigo',
        orderNumber: 7,
        total: 700,
        status: 'DELIVERED',
        customerName: null,
        _count: { items: 1 },
      },
    ],
    overview: null,
  },
};

/** Abas abertas: cada uma segura o próprio nome, como no navegador. */
let held: Set<string>;
let lookup: ReturnType<typeof vi.fn>;
const answer = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, redirected: false, json: async () => body }) as Response;
const found = () => answer({ userId: 'ana', order: ORDER });
const none = () => answer({ userId: 'ana', order: null });
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

const stored = (prefix: string) =>
  Object.keys(window.localStorage).filter((key) => key.startsWith(prefix));
const pending = () => stored(PENDING).map((key) => JSON.parse(window.localStorage.getItem(key)!));
const main = () => document.querySelector('main')!;
const RECEIVE = /^Receber R\$/;
const finalize = () => screen.getByRole('button', { name: RECEIVE });
const received = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Recebi R\$/ });
/** Do pedido até o último botão: dinheiro certinho. */
function pay() {
  fireEvent.click(finalize());
  fireEvent.click(screen.getByRole('radio', { name: 'Dinheiro' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Certinho' }));
  fireEvent.click(received());
}
const checking = () => screen.findByText('Conferindo se o pedido foi enviado');
const checkNow = () => fireEvent.click(screen.getByRole('button', { name: 'Conferir agora' }));
const keys = () => mocks.create.mock.calls.map(([input]) => input.idempotencyKey);

function element(data: Record<string, unknown> = {}) {
  return <PosWorkspace initialData={{ ...initialData, ...data } as never} />;
}
async function open(data?: Record<string, unknown>) {
  const view = render(element(data));
  await waitFor(() => expect(main().hasAttribute('inert')).toBe(false));
  return view;
}
const add = (name = 'X-Bacon') => {
  const card = screen
    .getAllByRole('button', { name: new RegExp(name) })
    .find((button) => button.textContent?.includes('R$'));
  fireEvent.click(card!);
};
/** Na retirada, o cliente fica recolhido. */
const openCustomer = () => fireEvent.click(screen.getByRole('button', { name: /^Cliente/ }));
async function readyToFinalize() {
  await open();
  add();
  await waitFor(() => expect(finalize()).toBeEnabled());
}
/** A aba fecha: solta o nome e some o que era só dela. */
const closeTab = () => {
  cleanup();
  window.sessionStorage.clear();
};

beforeEach(() => {
  held = new Set();
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Object.defineProperty(window.navigator, 'locks', {
    configurable: true,
    value: {
      request: async (
        name: string,
        _options: unknown,
        run: (lock: object | null) => Promise<void> | void,
      ) => {
        if (held.has(name)) return run(null);
        held.add(name);
        await run({});
        held.delete(name);
      },
      query: async () => ({ held: [...held].map((name) => ({ name })) }),
    },
  });
  lookup = vi.fn(async () => none());
  vi.stubGlobal('fetch', lookup);
  mocks.drafts.mockResolvedValue({ success: true, data: [] });
  mocks.save.mockResolvedValue({ success: true, data: { id: 'guardado', version: 0 } });
  mocks.quote.mockImplementation(async (input: { items: Array<{ quantity: number }> }) => ({
    success: true,
    data: {
      quote: {
        subtotal: 3000 * input.items.length,
        discount: 0,
        manualDiscount: 0,
        deliveryFee: 0,
        total: 3000 * input.items.length,
        canCheckout: true,
        issues: [],
        quoteFingerprint: 'a'.repeat(64),
      },
      availabilityWarning: null,
    },
  }));
  mocks.create.mockResolvedValue({
    success: true,
    data: { ...ORDER, orderId: ORDER.id, notificationPending: false },
  });
});
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('envio sem resposta', () => {
  it('guarda a chave e o conteúdo antes de enviar, e só apaga depois da resposta', async () => {
    let reply: (value: unknown) => void = () => undefined;
    let atSend: ReturnType<typeof pending> = [];
    mocks.create.mockImplementation(() => {
      atSend = pending();
      return new Promise((resolve) => (reply = resolve));
    });
    await readyToFinalize();
    fireEvent.click(finalize());
    fireEvent.click(screen.getByRole('radio', { name: 'Dinheiro' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Certinho' }));
    const button = received();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(atSend).toHaveLength(1);
    expect(atSend[0].content.input).toEqual(
      JSON.parse(JSON.stringify(mocks.create.mock.calls[0]![0])),
    );
    expect(main().hasAttribute('inert')).toBe(true);
    await act(async () =>
      reply({ success: true, data: { ...ORDER, orderId: ORDER.id, notificationPending: false } }),
    );
    expect(await screen.findByText('#12')).toBeVisible();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(stored('pedidolocal:pos:v2:')).toEqual([]);
  });

  it('queda depois de o servidor gravar: acha o pedido e não envia de novo', async () => {
    mocks.create.mockRejectedValue(new TypeError('Failed to fetch'));
    lookup.mockImplementation(async () => found());
    await readyToFinalize();
    pay();
    expect(await screen.findByText('#12')).toBeVisible();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(stored('pedidolocal:pos:v2:')).toEqual([]);
  });

  it('queda antes de o servidor gravar: reenvia com a mesma chave e o mesmo conteúdo', async () => {
    mocks.create.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await readyToFinalize();
    pay();
    await checking();
    expect(await screen.findByText('#12', {}, { timeout: 3_000 })).toBeVisible();
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls[1]![0]).toEqual(mocks.create.mock.calls[0]![0]);
  });

  it('sem internet: fica conferindo, sem deixar editar nem criar outro', async () => {
    mocks.create.mockRejectedValue(new TypeError('Failed to fetch'));
    lookup.mockImplementation(offline);
    await readyToFinalize();
    pay();
    await checking();
    expect(main().hasAttribute('inert')).toBe(true);
    fireEvent.keyDown(window, { key: 'F2' });
    fireEvent.keyDown(window, { key: 'h', altKey: true });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.save).not.toHaveBeenCalled();
    lookup.mockImplementation(async () => found());
    checkNow();
    expect(await screen.findByText('#12')).toBeVisible();
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('página recarregada durante o envio: confere o mesmo envio antes de tudo', async () => {
    mocks.create.mockReturnValue(new Promise(() => undefined));
    await readyToFinalize();
    pay();
    await waitFor(() => expect(pending()).toHaveLength(1));
    const [{ key }] = pending();
    cleanup();
    lookup.mockImplementation(async () => found());
    render(element());
    expect(await screen.findByText('#12')).toBeVisible();
    expect(String(lookup.mock.calls.at(-1)![0])).toContain(key);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('aba fechada durante o envio: a próxima aba confere e não oferece o pedido de novo', async () => {
    mocks.create.mockReturnValue(new Promise(() => undefined));
    await readyToFinalize();
    pay();
    await waitFor(() => expect(pending()).toHaveLength(1));
    closeTab();
    lookup.mockImplementation(async () => found());
    render(element());
    expect(await screen.findByText('#12')).toBeVisible();
    expect(screen.queryByText('Continuar o pedido que ficou aberto?')).toBeNull();
    expect(stored('pedidolocal:pos:v2:')).toEqual([]);
  });

  it('recusado: explica, libera a edição e o próximo envio usa outra chave', async () => {
    mocks.create.mockResolvedValueOnce({
      success: false,
      error: { code: 'CART_INVALID', message: 'O preço mudou. Confira o total.' },
    });
    await readyToFinalize();
    pay();
    expect(await screen.findByText('O preço mudou. Confira o total.')).toBeVisible();
    expect(main().hasAttribute('inert')).toBe(false);
    expect(pending()).toEqual([]);
    add('Coca');
    await waitFor(() => expect(finalize()).toBeEnabled());
    pay();
    expect(await screen.findByText('#12')).toBeVisible();
    expect(new Set(keys()).size).toBe(2);
    expect(mocks.create.mock.calls[1]![0].items).toHaveLength(2);
  });

  it('erro depois de o pedido ter sido gravado: abre o pedido, não libera outro', async () => {
    mocks.create.mockResolvedValue({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: 'Erro interno.' },
    });
    lookup.mockImplementation(async () => found());
    await readyToFinalize();
    pay();
    expect(await screen.findByText('#12')).toBeVisible();
  });

  it('envio antigo que não chegou: devolve o pedido para conferir, sem enviar sozinho', async () => {
    mocks.create.mockReturnValue(new Promise(() => undefined));
    await readyToFinalize();
    pay();
    await waitFor(() => expect(pending()).toHaveLength(1));
    cleanup();
    const [key] = stored(PENDING);
    const old = JSON.parse(window.localStorage.getItem(key!)!);
    const before = Date.now() - 10 * 60_000;
    window.localStorage.setItem(key!, JSON.stringify({ ...old, firstAt: before, lastAt: before }));
    render(element());
    expect(await screen.findByText(/não chegou a ser enviado/)).toBeVisible();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(finalize()).toBeEnabled());
  });

  it('outra pessoa entrou no navegador: a resposta dela não decide este envio', async () => {
    mocks.create.mockRejectedValue(new TypeError('Failed to fetch'));
    lookup.mockImplementation(async () => answer({ userId: 'bia', order: null }));
    await readyToFinalize();
    pay();
    await checking();
    expect(await screen.findByText(/Entre de novo com a mesma conta/)).toBeVisible();
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
});

describe('pedido guardado no aparelho', () => {
  it('recarregar traz o pedido e avisa o que mudou de preço, acabou ou saiu', async () => {
    await open();
    add();
    add('Coca');
    await waitFor(() => expect(stored(CART)).toHaveLength(1));
    cleanup();
    await open({
      products: [{ ...product('x', 'X-Bacon', 3200) }],
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      /X-Bacon mudou de preço: era R\$\s30,00, agora R\$\s32,00\./,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Coca saiu do cardápio');
    cleanup();
    await open({ products: [{ ...product('x', 'X-Bacon', 3200), isSoldOut: true }] });
    expect(screen.getByRole('status')).toHaveTextContent('X-Bacon acabou hoje.');
  });

  it.each([
    ['outra pessoa', { userId: 'bia' }],
    ['outra loja', { store: { ...initialData.store, id: 'outra' } }],
  ])('não aparece para %s', async (_name, data) => {
    await open();
    add();
    await waitFor(() => expect(stored(CART)).toHaveLength(1));
    closeTab();
    await open(data);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByText('Continuar o pedido que ficou aberto?')).toBeNull();
    expect(screen.queryByRole('button', { name: RECEIVE })).toBeNull();
  });

  it('vence em 12 horas', async () => {
    await open();
    add();
    await waitFor(() => expect(stored(CART)).toHaveLength(1));
    cleanup();
    const [key] = stored(CART);
    const copy = JSON.parse(window.localStorage.getItem(key!)!);
    window.localStorage.setItem(
      key!,
      JSON.stringify({ ...copy, savedAt: Date.now() - 12 * 60 * 60_000 - 1 }),
    );
    await open();
    expect(screen.queryByRole('button', { name: RECEIVE })).toBeNull();
    expect(stored(CART)).toEqual([]);
  });

  it('cópia estragada some e não prende a tela', async () => {
    window.sessionStorage.setItem('pedidolocal:pos-tab', 'aba');
    window.localStorage.setItem(
      `${CART}loja:ana:aba`,
      JSON.stringify({ tabId: 'aba', savedAt: Date.now(), intent: { items: [{}] } }),
    );
    await open();
    await waitFor(() => expect(stored(CART)).toEqual([]));
  });

  it('aba fechada: oferece continuar; aba aberta: não oferece e não é apagada', async () => {
    await open();
    add();
    await waitFor(() => expect(stored(CART)).toHaveLength(1));
    // Duplicar a aba copia o nome dela.
    const second = render(element());
    await waitFor(() => expect(window.sessionStorage.getItem('pedidolocal:pos-tab')).toBeTruthy());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 600)));
    expect(screen.queryByText('Continuar o pedido que ficou aberto?')).toBeNull();
    expect(stored(CART)).toHaveLength(1);
    second.unmount();
    closeTab();
    render(element());
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
    await waitFor(() => expect(finalize()).toBeEnabled());
    expect(stored(CART)).toHaveLength(1);
  });

  it('trocar de Entrega para Retirada e recarregar mantém o endereço', async () => {
    await open();
    add();
    fireEvent.click(screen.getByRole('radio', { name: 'Entrega' }));
    fireEvent.change(screen.getByLabelText('Rua'), { target: { value: 'Rua das Flores' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Retirada' }));
    await waitFor(() => expect(window.localStorage.getItem(stored(CART)[0]!)).toContain('PICKUP'));
    cleanup();
    await open();
    fireEvent.click(screen.getByRole('radio', { name: 'Entrega' }));
    expect(screen.getByLabelText('Rua')).toHaveValue('Rua das Flores');
  });
});

describe('sair da conta', () => {
  it('apaga itens e cliente; do envio sem resposta sobra só um marcador, que avisa na volta', async () => {
    mocks.create.mockRejectedValue(new TypeError('Failed to fetch'));
    lookup.mockImplementation(offline);
    await open();
    add();
    openCustomer();
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Carla Souza' } });
    await waitFor(() => expect(finalize()).toBeEnabled());
    pay();
    await checking();
    vi.resetModules();
    const { clearPosDevice } = await import('@/features/pos/pos-device-store');
    act(() => clearPosDevice());
    expect(stored(CART)).toEqual([]);
    expect(Object.values({ ...window.localStorage }).join()).not.toContain('Carla');
    expect(Object.keys(pending()[0]).sort()).toEqual(['firstAt', 'key', 'lastAt', 'tabId']);
    closeTab();

    lookup.mockImplementation(async () => found());
    render(element());
    expect(await screen.findByText(/foi enviado: é o #12/)).toBeVisible();
    expect(pending()).toEqual([]);
  });
});

describe('Retomar e Repetir com um pedido aberto', () => {
  beforeEach(() => {
    mocks.repeat.mockResolvedValue({
      success: true,
      data: {
        issues: [],
        readyItems: [
          {
            productId: 'c',
            productName: 'Coca',
            quantity: 1,
            notes: '',
            selectedOptions: [],
            unitPrice: 700,
          },
        ],
      },
    });
  });
  const items = () =>
    JSON.parse(window.localStorage.getItem(stored(CART)[0]!)!).intent.items.map(
      (item: { productId: string }) => item.productId,
    );
  async function askToRepeat() {
    await readyToFinalize();
    openCustomer();
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Carla' } });
    fireEvent.click(screen.getByRole('button', { name: 'Últimos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Repetir pedido' }));
    expect(await screen.findByText('Já existe um pedido aberto')).toBeVisible();
    expect(mocks.repeat).not.toHaveBeenCalled();
  }

  it('Cancelar não muda nada', async () => {
    await askToRepeat();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(mocks.repeat).not.toHaveBeenCalled();
    expect(items()).toEqual(['x']);
  });

  it('Substituir troca tudo, inclusive o cliente do pedido anterior', async () => {
    await askToRepeat();
    fireEvent.click(screen.getByRole('button', { name: 'Substituir o pedido atual' }));
    await waitFor(() => expect(items()).toEqual(['c']));
    expect(mocks.save).not.toHaveBeenCalled();
    openCustomer();
    expect(screen.getByLabelText('Nome')).toHaveValue('');
  });

  it('Guardar salva o atual antes de abrir o outro', async () => {
    await askToRepeat();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar o pedido atual' }));
    await waitFor(() => expect(items()).toEqual(['c']));
    expect(mocks.save.mock.calls[0]![0].intent).toMatchObject({ customerName: 'Carla' });
  });

  it('se não conseguir guardar, o pedido atual continua na tela', async () => {
    mocks.save.mockResolvedValue({ success: false, error: { code: 'X', message: 'Não guardou.' } });
    await askToRepeat();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar o pedido atual' }));
    expect(await screen.findByText('Não guardou.')).toBeVisible();
    expect(mocks.repeat).not.toHaveBeenCalled();
    expect(items()).toEqual(['x']);
  });
});

describe('forma de pagamento desligada durante a venda', () => {
  it('desmarca, avisa e não troca sozinha', async () => {
    const view = await open();
    add();
    await waitFor(() => expect(finalize()).toBeEnabled());
    fireEvent.click(finalize());
    fireEvent.click(screen.getByRole('radio', { name: 'Dinheiro' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Certinho' }));
    expect(received()).toBeEnabled();
    view.rerender(element({ settings: { ...initialData.settings, acceptsCash: false } }));
    expect(await screen.findByText(/Dinheiro não está disponível/)).toBeVisible();
    expect(screen.queryByRole('radio', { name: 'Dinheiro' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Pix' })).not.toBeChecked();
    expect(received()).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
    expect(received()).toBeEnabled();
    expect(screen.queryByText(/não está disponível/)).toBeNull();
  });

  it('recusada pelo servidor: continua na etapa, com o motivo', async () => {
    mocks.create.mockResolvedValueOnce({
      success: false,
      error: { code: 'X', message: 'A loja não aceita mais dinheiro.' },
    });
    await readyToFinalize();
    pay();
    expect(await screen.findByText('A loja não aceita mais dinheiro.')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Receber' })).toBeVisible();
  });

  it('recarregar volta ao pedido, sem forma marcada', async () => {
    await readyToFinalize();
    fireEvent.click(finalize());
    fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
    cleanup();
    await open();
    await waitFor(() => expect(finalize()).toBeEnabled());
    fireEvent.click(finalize());
    expect(screen.getByRole('radio', { name: 'Pix' })).not.toBeChecked();
    expect(received()).toBeDisabled();
  });
});
