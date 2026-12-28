// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ create: vi.fn(), quote: vi.fn(), lookup: vi.fn() }));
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
  lookupPosCustomerAction: mocks.lookup,
  quotePosOrderAction: mocks.quote,
  repeatPosOrderAction: vi.fn(),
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

const product = (id: string, name: string) => ({
  id,
  name,
  basePrice: 1000,
  categoryId: 'c',
  isAvailable: true,
  isSoldOut: false,
  optionGroups: [],
});
const base = {
  userId: 'ana',
  store: { id: 'loja', name: 'Loja', slug: 'loja', city: 'Aracaju', state: 'SE' },
  settings: {
    pickupEnabled: true,
    deliveryEnabled: true,
    deliveryFeeMode: 'ZONES',
    acceptsCash: true,
    acceptsCardInPerson: true,
    acceptsCardOnDelivery: true,
  },
  capabilities: {
    canConfirmPayment: true,
    canLookupCustomer: true,
    canUseDiningRoom: true,
    canApplyManualDiscount: true,
  },
  availability: { blocksPos: false, state: 'OPEN' },
  categories: [],
  products: [product('b', 'Batata'), product('c', 'Coca')],
  offers: [],
  tables: [
    { id: 'm1', label: 'Mesa 01', session: null },
    { id: 'm2', label: 'Mesa 02', session: { id: 's', openedAt: new Date() } },
  ],
  deliveryZones: [
    { id: 'z1', name: 'Até 3 km', fee: 500 },
    { id: 'z2', name: 'Até 6 km', fee: 900 },
  ],
  operations: { terminals: [], shortcuts: [], recentOrders: [] },
};
const home = {
  id: 'e1',
  label: 'HOME',
  street: 'Rua das Flores',
  number: '45',
  complement: null,
  neighborhood: 'Centro',
  city: 'Aracaju',
  state: 'SE',
  zipCode: null,
  reference: 'casa azul',
  deliveryZoneId: 'z1',
};
const customer = (addresses: unknown[] = [home]) => ({
  id: 'cli',
  name: 'Ana Souza',
  phone: '(79) 98888-0001',
  completedOrders: 3,
  totalSpent: 9000,
  lastOrderAt: null,
  classification: null,
  mostOrderedProductName: null,
  mostOrderedCount: 0,
  v2Enabled: false,
  usualOrder: null,
  addresses,
});

async function open(data: Record<string, unknown> = {}) {
  render(<PosWorkspace initialData={{ ...base, ...data } as never} />);
  await waitFor(() => expect(document.querySelector('main')!.hasAttribute('inert')).toBe(false));
}
const order = () => within(screen.getByRole('complementary', { name: 'Pedido atual' }));
const add = (name: string) =>
  fireEvent.click(
    within(screen.getByRole('region', { name: 'Produtos' })).getByRole('button', {
      name: new RegExp(name),
    }),
  );
const type = (name: string) => fireEvent.click(order().getByRole('radio', { name }));
const click = (name: string | RegExp) => fireEvent.click(order().getByRole('button', { name }));
const fill = (label: string, value: string) =>
  fireEvent.change(order().getByLabelText(label), { target: { value } });
const lines = () =>
  within(order().getByRole('list', { name: 'Itens do pedido' }))
    .getAllByRole('img')
    .map((item) => item.getAttribute('aria-label'));
const sent = () => mocks.create.mock.calls.at(-1)![0];
const main = () => document.querySelector<HTMLButtonElement>('[data-pos-finalize]')!;
const phone = (value = '79988880001') => fill('Telefone do cliente', value);

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  mocks.lookup.mockResolvedValue({ success: true, data: [] });
  mocks.quote.mockImplementation(async (input: { modality: string }) => {
    const deliveryFee = input.modality === 'DELIVERY' ? 500 : 0;
    return {
      success: true,
      data: {
        quote: {
          subtotal: 1000,
          discount: 0,
          deliveryFee,
          total: 1000 + deliveryFee,
          canCheckout: true,
          issues: [],
          quoteFingerprint: 'a'.repeat(64),
        },
        availabilityWarning: null,
      },
    };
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

describe('itens', () => {
  it('com 1 unidade o menos vira lixeira, e Desfazer devolve o item no lugar', async () => {
    await open();
    add('Batata');
    add('Coca');
    add('Batata');
    expect(order().queryByText('Toque para editar')).toBeNull();
    expect(order().queryByRole('button', { name: 'Remover Batata' })).toBeNull();
    click('Diminuir Batata');
    click('Remover Batata');
    expect(lines()).toEqual(['1 de Coca']);
    expect(order().getByText('Batata saiu do pedido.')).toBeVisible();
    expect(order().getByRole('button', { name: 'Desfazer' })).toHaveFocus();
    click('Desfazer');
    expect(lines()).toEqual(['1 de Batata', '1 de Coca']);
    expect(order().queryByRole('button', { name: 'Desfazer' })).toBeNull();
  });

  it('desfaz também quando era o único item', async () => {
    await open();
    add('Batata');
    click('Remover Batata');
    click('Desfazer');
    expect(lines()).toEqual(['1 de Batata']);
  });
});

describe('linhas recolhidas', () => {
  it('mostram o resumo do que foi preenchido e o erro, mesmo fechadas', async () => {
    await open();
    add('Batata');
    expect(order().queryByLabelText('Nome')).toBeNull();
    click(/^Cliente/);
    fill('Nome', 'Carla');
    fill('Telefone', '7998');
    click(/^Cupom ou desconto/);
    expect(order().getByRole('button', { name: /Telefone incompleto/ })).toBeVisible();
    fill('Cupom', 'verao10');
    fireEvent.blur(order().getByLabelText('Cupom'));
    fill('Valor (R$)', '2,50');
    click(/^Observação/);
    fill('Observação do pedido', 'Embalar separado');
    click(/^Observação/);
    expect(
      order().getByRole('button', { name: /Cupom VERAO10 · Desconto de R\$\s2,50/ }),
    ).toBeVisible();
    expect(order().getByRole('button', { name: /Embalar separado/ })).toBeVisible();
    click(/^Cupom ou desconto/);
    fill('Valor (R$)', '2,,');
    click(/^Cupom ou desconto/);
    expect(order().getByRole('button', { name: /Confira o desconto/ })).toBeVisible();
    expect(main()).toBeDisabled();
  });

  it('tocar em Aplicar mantém o cupom, sem removê-lo no mesmo toque', async () => {
    await open();
    add('Batata');
    click(/^Cupom ou desconto/);
    fill('Cupom', 'verao10');
    const button = order().getByRole('button', { name: 'Aplicar' });
    // O navegador só tira o foco do campo se o botão deixar.
    if (fireEvent.mouseDown(button)) fireEvent.blur(order().getByLabelText('Cupom'));
    fireEvent.click(button);

    expect(order().getByLabelText('Cupom')).toHaveValue('VERAO10');
    expect(order().getByRole('button', { name: 'Remover' })).toBeInTheDocument();
  });

  it('trocar o tipo não apaga itens nem o que foi digitado', async () => {
    await open();
    add('Batata');
    type('Entrega');
    phone();
    await order().findByText(/Cliente novo/);
    fill('Nome', 'Carla');
    fill('Rua', 'Rua A');
    fireEvent.click(order().getByRole('checkbox', { name: /Salvar cliente/ }));
    type('Mesa');
    fireEvent.click(await screen.findByRole('button', { name: /Mesa 02/ }));
    type('Retirada');
    expect(order().getByRole('button', { name: /^Cliente.*Carla/ })).toBeVisible();
    type('Entrega');
    expect(order().getByLabelText('Rua')).toHaveValue('Rua A');
    expect(order().getByRole('checkbox', { name: /Salvar cliente/ })).not.toBeChecked();
    type('Mesa');
    expect(order().getByRole('button', { name: /Mesa 02.*Trocar/ })).toBeVisible();
    expect(lines()).toEqual(['1 de Batata']);
  });
});

describe('entrega', () => {
  it('cliente novo: sem CEP, com a cidade da loja, bairro separado da região e cadastro marcado', async () => {
    await open();
    add('Batata');
    type('Entrega');
    expect(order().queryByLabelText('Rua')).toBeNull();
    phone();
    await order().findByText(/Cliente novo/);
    expect(order().getByText('Cidade: Aracaju - SE')).toBeVisible();
    expect(order().queryByLabelText('CEP')).toBeNull();
    fill('Região de entrega', 'z1');
    expect(order().getByLabelText('Bairro')).toHaveValue('');
    expect(order().getByText('Falta preencher: nome, bairro, rua e número.')).toBeVisible();
    expect(main()).toBeDisabled();
    fill('Nome', 'Carla');
    fill('Bairro', 'Atalaia');
    fill('Rua', 'Rua A');
    fill('Número', '10');
    fill('Referência', 'portão verde');
    expect(await order().findByText(/Com entrega de R\$\s5,00/)).toBeVisible();
    await waitFor(() => expect(main()).toBeEnabled());
    fireEvent.click(main());
    fireEvent.click(order().getByRole('radio', { name: 'Dinheiro' }));
    fireEvent.click(order().getByRole('radio', { name: /^R\$\s20$/ }));
    expect(order().getByRole('status')).toHaveTextContent(/Levar de troco\s*R\$\s5,00/);
    fireEvent.click(main());
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(sent()).toMatchObject({
      saveCustomerData: true,
      paidNow: false,
      changeFor: 2000,
      deliveryAddress: {
        neighborhood: 'Atalaia',
        deliveryZoneId: 'z1',
        city: 'Aracaju',
        state: 'SE',
        postalCode: '',
      },
    });
  });

  it('cliente conhecido: o telefone traz o nome e o endereço, com a taxa', async () => {
    mocks.lookup.mockResolvedValue({ success: true, data: [customer()] });
    await open();
    add('Batata');
    type('Entrega');
    phone();
    expect(await order().findByText('Ana Souza já comprou aqui')).toBeVisible();
    const saved = order().getByRole('radio', { name: /Rua das Flores, 45/ });
    expect(saved).toBeChecked();
    expect(saved).toHaveTextContent(/Centro · casa azul · entrega R\$\s5,00/);
    expect(order().queryByLabelText('Rua')).toBeNull();
    await waitFor(() => expect(main()).toBeEnabled());
    // Outro telefone solta o cliente e o endereço dele.
    phone('79977770002');
    expect(order().queryByText('Ana Souza já comprou aqui')).toBeNull();
    mocks.lookup.mockResolvedValue({ success: true, data: [] });
    await order().findByText(/Cliente novo/);
    expect(order().getByLabelText('Nome')).toHaveValue('');
    expect(order().getByLabelText('Rua')).toHaveValue('');
    expect(main()).toBeDisabled();
  });

  it('com dois endereços, espera a escolha; Outro endereço abre os campos vazios', async () => {
    const work = { ...home, id: 'e2', street: 'Rua do Sol', deliveryZoneId: 'z2' };
    mocks.lookup.mockResolvedValue({ success: true, data: [customer([home, work])] });
    await open();
    add('Batata');
    type('Entrega');
    phone();
    await order().findByText('Ana Souza já comprou aqui');
    expect(order().getAllByRole('radio', { checked: false, name: /Rua/ })).toHaveLength(2);
    expect(main()).toBeDisabled();
    fireEvent.click(order().getByRole('radio', { name: /Rua do Sol/ }));
    await waitFor(() => expect(main()).toBeEnabled());
    click('Outro endereço');
    expect(order().getByLabelText('Rua')).toHaveValue('');
    expect(order().queryByLabelText('Nome')).toBeNull();
  });

  it('a resposta atrasada de um telefone anterior não entra no pedido', async () => {
    let answer: (value: unknown) => void = () => undefined;
    mocks.lookup.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await open();
    type('Entrega');
    phone();
    await waitFor(() => expect(mocks.lookup).toHaveBeenCalledTimes(1));
    phone('79977770002');
    await order().findByText(/Cliente novo/);
    answer({ success: true, data: [customer()] });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(order().queryByText('Ana Souza já comprou aqui')).toBeNull();
    expect(order().getByLabelText('Telefone do cliente')).toHaveValue('(79) 97777-0002');
  });

  it('sem permissão para ver clientes, não procura e mostra os campos', async () => {
    await open({ capabilities: { ...base.capabilities, canLookupCustomer: false } });
    type('Entrega');
    phone();
    expect(order().getByLabelText('Rua')).toBeVisible();
    expect(order().queryByRole('button', { name: 'Buscar pelo nome' })).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(mocks.lookup).not.toHaveBeenCalled();
  });
});

describe('mesa', () => {
  it('escolhe em janela, envia para a cozinha sem receber e oferece a conta', async () => {
    await open();
    add('Batata');
    type('Mesa');
    await screen.findByRole('dialog', { name: 'Escolha a mesa' });
    fireEvent.click(screen.getByRole('button', { name: 'Fechar a escolha de mesa' }));
    expect(main()).toHaveTextContent('Escolher a mesa');
    fireEvent.click(main());
    fireEvent.click(await screen.findByRole('button', { name: /Mesa 01/ }));
    expect(order().queryByRole('button', { name: 'Enviar e receber depois' })).toBeNull();
    await waitFor(() => expect(main()).toBeEnabled());
    expect(main()).toHaveTextContent('Enviar para a cozinha');
    fireEvent.click(main());
    expect(await screen.findByRole('link', { name: 'Abrir conta da mesa' })).toHaveAttribute(
      'href',
      '/dashboard/dining-room?mesa=m1',
    );
    expect(sent()).toMatchObject({
      modality: 'DINE_IN',
      diningTableId: 'm1',
      paidNow: false,
      paymentMethod: 'CASH',
      saveCustomerData: false,
    });
    expect(sent().changeFor).toBeUndefined();
  });

  it('o telefone digitado na entrega não vai escondido no pedido da mesa', async () => {
    await open();
    add('Batata');
    type('Entrega');
    phone('7998');
    type('Mesa');
    fireEvent.click(await screen.findByRole('button', { name: /Mesa 01/ }));
    await waitFor(() => expect(main()).toBeEnabled());
    fireEvent.click(main());
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(sent().customerPhone).toBe('');
    // Na cópia do aparelho ele continua: voltar para Entrega não perde o que foi digitado.
    expect(sent().customerId).toBeUndefined();
  });

  it('quem não recebe pagamentos não vê a conta da mesa', async () => {
    await open({ capabilities: { ...base.capabilities, canConfirmPayment: false } });
    add('Batata');
    type('Mesa');
    fireEvent.click(await screen.findByRole('button', { name: /Mesa 01/ }));
    await waitFor(() => expect(main()).toBeEnabled());
    fireEvent.click(main());
    await screen.findByRole('link', { name: 'Ver pedido' });
    expect(screen.queryByRole('link', { name: 'Abrir conta da mesa' })).toBeNull();
  });
});

describe('receber na retirada', () => {
  const card = (name: string | RegExp) => fireEvent.click(order().getByRole('radio', { name }));

  it('mexer no pedido volta para ele, e a etapa não reabre sozinha', async () => {
    await open();
    add('Batata');
    await waitFor(() => expect(main()).toBeEnabled());
    fireEvent.click(main());
    expect(order().getByRole('heading', { name: 'Receber' })).toHaveFocus();
    card('Cartão');
    add('Coca');
    expect(order().queryByRole('heading', { name: 'Receber' })).toBeNull();
    click('Remover Coca');
    expect(order().queryByRole('heading', { name: 'Receber' })).toBeNull();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('mostra número, tipo, valor e o troco a devolver', async () => {
    await open();
    add('Batata');
    await waitFor(() => expect(main()).toBeEnabled());
    fireEvent.click(main());
    card('Dinheiro');
    card(/^R\$\s50$/);
    fireEvent.click(main());
    expect(await screen.findByRole('heading', { name: 'Pedido #1 enviado' })).toBeVisible();
    expect(screen.getByText(/^Retirada · R\$\s10,00 em dinheiro$/)).toBeVisible();
    expect(screen.getByText('Devolva de troco')).toHaveTextContent(/R\$\s40,00/);
    expect(sent()).toMatchObject({ paymentMethod: 'CASH', paidNow: true, changeFor: 5000 });
    expect(screen.getByRole('link', { name: 'Ver pedido' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/dashboard\/orders\?order=/),
    );
    fireEvent.click(screen.getByRole('button', { name: /Novo pedido/ }));
    add('Coca');
    await waitFor(() => expect(main()).toBeEnabled());
    fireEvent.click(main());
    expect(order().getByRole('radio', { name: 'Dinheiro' })).not.toBeChecked();
  });

  it('enviar e receber depois não conta como recebido', async () => {
    await open();
    add('Batata');
    await waitFor(() => expect(main()).toBeEnabled());
    click('Enviar e receber depois');
    card('Cartão');
    fireEvent.click(main());
    expect(await screen.findByText(/R\$\s10,00 a receber no cartão$/)).toBeVisible();
    expect(sent()).toMatchObject({ paymentMethod: 'CARD_IN_PERSON', paidNow: false });
  });

  it('quem não recebe pagamentos só envia para receber depois', async () => {
    await open({ capabilities: { ...base.capabilities, canConfirmPayment: false } });
    add('Batata');
    await waitFor(() => expect(main()).toBeEnabled());
    expect(main()).toHaveTextContent('Enviar e receber depois');
    fireEvent.click(main());
    card('Dinheiro');
    fireEvent.click(main());
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(sent()).toMatchObject({ paymentMethod: 'CASH', paidNow: false });
  });

  it('entrega em dinheiro diz quanto levar de troco', async () => {
    mocks.lookup.mockResolvedValue({ success: true, data: [customer()] });
    await open();
    add('Batata');
    type('Entrega');
    phone();
    await waitFor(() => expect(main()).toBeEnabled());
    expect(main()).toHaveTextContent('Escolher pagamento');
    fireEvent.click(main());
    card('Dinheiro');
    card(/^R\$\s20$/);
    fireEvent.click(main());
    expect(await screen.findByText('Levar de troco')).toHaveTextContent(/R\$\s5,00/);
    expect(screen.getByText(/a receber em dinheiro na entrega$/)).toBeVisible();
    // Só um atalho: nada é enviado ao cliente sem a pessoa tocar.
    expect(
      screen.getByRole('link', { name: 'Enviar acompanhamento por WhatsApp' }),
    ).toHaveAttribute('target', '_blank');
  });
});
