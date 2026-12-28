// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ create: vi.fn(), quote: vi.fn(), refresh: vi.fn() }));
vi.mock('@/features/pos/actions', () => ({
  createPosOrderAction: mocks.create,
  createPosShortcutAction: vi.fn(),
  deactivatePosTerminalAction: vi.fn(),
  deletePosShortcutAction: vi.fn(),
  discardPosDraftAction: vi.fn(),
  getPosManualDiscountReportAction: vi.fn(),
  getPosOperationalOverviewAction: vi.fn(async () => ({ success: false, error: {} })),
  findPosLoyaltyCustomerAction: vi.fn(async () => ({ success: true, data: null })),
  listOpenPosDraftsAction: vi.fn(async () => ({ success: true, data: [] })),
  lookupPosCustomerAction: vi.fn(),
  quotePosOrderAction: mocks.quote,
  repeatPosOrderAction: vi.fn(),
  reorderPosShortcutsAction: vi.fn(),
  resumePosDraftAction: vi.fn(),
  savePosDraftAction: vi.fn(),
  savePosTerminalAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock('@/hooks/use-order-realtime', () => ({ useOrderRealtime: () => 'connected' }));
vi.mock('@/features/store-day/components/cash-movement-sheet', () => ({
  CashMovementSheet: ({ open }: { open: boolean }) => (open ? <p>Janela do dinheiro</p> : null),
}));

import { PosWorkspace } from '@/features/pos/components/pos-workspace';

const product = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  basePrice: 1000,
  categoryId: 'lanches',
  isAvailable: true,
  isSoldOut: false,
  allowNotes: true,
  optionGroups: [],
  ...extra,
});
const group = (id: string, title: string, min: number, max: number, names: string[]) => ({
  id,
  title,
  kind: 'STANDARD',
  pricingMode: 'SUM',
  isMultiple: max > 1,
  minSelections: min,
  maxSelections: max,
  options: names.map((name) => ({ id: name, name, price: 0, outToday: false, sizePrices: [] })),
});
const products = [
  product('x', 'X-Burguer', {
    optionGroups: [
      group('ponto', 'Ponto da carne', 1, 1, ['Ao ponto', 'Bem passado']),
      group('molho', 'Escolha os molhos', 2, 3, ['Alho', 'Barbecue', 'Picante']),
    ],
  }),
  product('b', 'Batata Frita'),
  product('a', 'Anéis de cebola', { isSoldOut: true }),
  product('c', 'Coca-Cola', { categoryId: 'bebidas' }),
];
const combo = { id: 'k', kind: 'COMBO', name: 'Combo da casa', offerPrice: 2500, components: [] };
const shortcut = (id: string) => ({ id: `s-${id}`, product: { id, available: true }, offer: null });

const base = {
  userId: 'ana',
  store: { id: 'loja', name: 'Loja', slug: 'loja', city: 'Aracaju' },
  settings: { pickupEnabled: true, deliveryEnabled: false, acceptsCash: true },
  capabilities: { canConfirmPayment: true },
  availability: { blocksPos: false, state: 'OPEN' },
  categories: [
    { id: 'lanches', name: 'Lanches' },
    { id: 'bebidas', name: 'Bebidas' },
    { id: 'vazia', name: 'Vazia' },
  ],
  products,
  offers: [] as unknown[],
  tables: [] as unknown[],
  deliveryZones: [],
  operations: { terminals: [], shortcuts: [] as unknown[], recentOrders: [] },
};
async function open(data: Record<string, unknown> = {}, shortcuts: unknown[] = []) {
  render(
    <PosWorkspace
      initialData={{ ...base, operations: { ...base.operations, shortcuts }, ...data } as never}
    />,
  );
  await waitFor(() => expect(document.querySelector('main')!.hasAttribute('inert')).toBe(false));
}
const area = () => within(screen.getByRole('region', { name: 'Produtos' }));
const cards = () =>
  area()
    .getAllByRole('button')
    .filter((button) => /R\$|Acabou hoje|Indisponível/.test(button.textContent ?? ''));
const card = (name: string) => cards().find((button) => button.textContent!.includes(name))!;
const names = () => cards().map((button) => button.querySelector('span > span')!.textContent);
const tabs = () =>
  within(screen.getByRole('group', { name: 'Categorias' }))
    .getAllByRole('button')
    .map((button) => button.textContent);
const order = () => within(screen.getByRole('complementary', { name: 'Pedido atual' }));
const menu = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Menu do PDV' }));
  fireEvent.click(await screen.findByRole('button', { name }));
};
const search = () => screen.getByRole('searchbox', { name: 'Buscar produto' });

beforeEach(() => {
  // O jsdom não rola a tela.
  Element.prototype.scrollIntoView = vi.fn();
  window.sessionStorage.clear();
  window.localStorage.clear();
  mocks.quote.mockResolvedValue({
    success: true,
    data: {
      quote: {
        subtotal: 1000,
        discount: 0,
        deliveryFee: 0,
        total: 1000,
        canCheckout: true,
        issues: [],
        quoteFingerprint: 'a'.repeat(64),
      },
      availabilityWarning: null,
    },
  });
  mocks.create.mockResolvedValue({
    success: true,
    data: { orderId: 'p', id: 'p', orderNumber: 1, publicToken: 't', notificationPending: false },
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('produtos', () => {
  it('abre em "Mais pedidos" com os produtos rápidos, na ordem da loja', async () => {
    await open({}, [shortcut('c'), shortcut('b')]);
    expect(tabs()).toEqual(['Mais pedidos', 'Lanches', 'Bebidas', 'Todos']);
    expect(names()).toEqual(['Coca-Cola', 'Batata Frita']);
  });

  it('sem produtos rápidos, abre em "Todos"; combos ganham aba só quando existem', async () => {
    await open({ offers: [combo] });
    expect(tabs()).toEqual(['Todos', 'Lanches', 'Bebidas', 'Combos']);
    expect(names()).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Combos' }));
    expect(names()).toEqual(['Combo da casa']);
  });

  it('um toque põe no pedido e o cartão mostra a quantidade', async () => {
    await open();
    fireEvent.click(card('Batata'));
    fireEvent.click(card('Batata'));
    expect(card('Batata')).toHaveTextContent('2 no pedido');
    expect(order().getByText('Pedido · 2 itens')).toBeVisible();
  });

  it('item em falta aparece como "Acabou hoje" e não entra', async () => {
    await open();
    expect(card('Anéis')).toBeDisabled();
    expect(card('Anéis')).toHaveTextContent('Acabou hoje');
    expect(screen.queryByText('Configurar opções')).toBeNull();
  });

  it('a busca olha o cardápio inteiro, e o X volta para a aba', async () => {
    await open({}, [shortcut('b')]);
    fireEvent.change(search(), { target: { value: 'aneis' } });
    expect(names()).toEqual(['Anéis de cebola']);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar a busca' }));
    expect(names()).toEqual(['Batata Frita']);
    fireEvent.change(search(), { target: { value: 'coca' } });
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(order().getByRole('img', { name: '1 de Coca-Cola' })).toBeVisible();
    expect(search()).toHaveValue('');
  });
});

describe('janela de opções', () => {
  it('diz qual escolha obrigatória falta e só libera quando estiver completa', async () => {
    await open();
    fireEvent.click(card('X-Burguer'));
    const dialog = within(await screen.findByRole('dialog', { name: 'X-Burguer' }));
    const confirm = () => dialog.getByRole('button', { name: /Adicionar ·/ });
    expect(confirm()).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'Escolha: Ponto da carne' }));
    expect(dialog.getByRole('radio', { name: 'Ao ponto' })).toHaveFocus();
    fireEvent.click(dialog.getByRole('radio', { name: 'Ao ponto' }));
    expect(dialog.getByRole('button', { name: 'Escolha os molhos' })).toBeVisible();
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Alho' }));
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Picante' }));
    expect(dialog.queryByLabelText('Observação')).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Escrever observação' }));
    fireEvent.change(dialog.getByLabelText('Observação'), { target: { value: 'sem sal' } });
    fireEvent.click(confirm());
    expect(order().getByText('Obs.: sem sal')).toBeVisible();
    expect(card('X-Burguer')).toHaveTextContent('1 no pedido');
  });
});

describe('menu e teclado', () => {
  it('mostra só o que a pessoa pode usar', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Menu do PDV' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Menu do PDV' }));
    expect(dialog.getByRole('button', { name: 'Guardar este pedido' })).toBeDisabled();
    for (const name of [/Últimos/, /Tirar ou colocar/, /Configurar/, /Contas das mesas/]) {
      expect(dialog.queryByText(name)).toBeNull();
    }
    expect(dialog.queryByLabelText('Balcão deste aparelho')).toBeNull();
  });

  it('com as permissões, mostra tudo e abre a janela do dinheiro', async () => {
    await open({
      capabilities: {
        canConfirmPayment: true,
        canViewRecentOrders: true,
        canUseDiningRoom: true,
        canRegisterCashMovement: true,
        canManagePosShortcuts: true,
      },
      tables: [
        { id: 'm1', label: 'Mesa 01', session: { id: 's' } },
        { id: 'm2', label: 'Mesa 02', session: null },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Menu do PDV' }));
    const tables = await screen.findByRole('link', { name: /Contas das mesas/ });
    expect(tables).toHaveTextContent('1 abertas');
    fireEvent.click(screen.getByRole('button', { name: 'Tirar ou colocar dinheiro' }));
    expect(await screen.findByText('Janela do dinheiro')).toBeVisible();
  });

  it('limpar o pedido pede confirmação', async () => {
    await open();
    fireEvent.click(card('Batata'));
    await menu('Limpar pedido');
    fireEvent.click(await screen.findByRole('button', { name: 'Manter pedido' }));
    expect(order().getByRole('img', { name: '1 de Batata Frita' })).toBeVisible();
    await menu('Limpar pedido');
    const confirm = within(await screen.findByRole('dialog', { name: 'Limpar o pedido?' }));
    fireEvent.click(confirm.getByRole('button', { name: 'Limpar pedido' }));
    await waitFor(() => expect(order().getByText('Pedido vazio')).toBeVisible());
  });

  it('F2 leva ao pagamento e confirma; Ctrl+Enter num campo ou com janela aberta não faz nada', async () => {
    // O jsdom não calcula a tela: o botão conta como visível.
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
    await open();
    fireEvent.click(card('Batata'));
    const finalize = () => order().getByRole('button', { name: /^Receber R/ });
    await waitFor(() => expect(finalize()).toBeEnabled());
    const idle = () => new Promise((resolve) => setTimeout(resolve, 30));

    fireEvent.click(order().getByRole('button', { name: /^Cliente/ }));
    fireEvent.keyDown(order().getByLabelText('Nome'), { key: 'Enter', ctrlKey: true });
    await idle();
    expect(mocks.create).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Menu do PDV' }));
    await screen.findByRole('dialog', { name: 'Menu do PDV' });
    fireEvent.keyDown(document.body, { key: 'F2' });
    await idle();
    expect(mocks.create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar o menu' }));

    fireEvent.keyDown(document.body, { key: 'F2' });
    fireEvent.click(await order().findByRole('radio', { name: 'Dinheiro' }));
    fireEvent.keyDown(document.body, { key: 'F2' });
    await idle();
    expect(mocks.create).not.toHaveBeenCalled();
    fireEvent.click(order().getByRole('radio', { name: 'Certinho' }));
    fireEvent.keyDown(document.body, { key: 'F2' });
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    vi.restoreAllMocks();
  });

  it('atalho não troca para um tipo de pedido que a loja não usa', async () => {
    await open();
    fireEvent.keyDown(document.body, { key: '2', altKey: true });
    expect(screen.getByRole('radio', { name: 'Retirada' })).toBeChecked();
  });
});
