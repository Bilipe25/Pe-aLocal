import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { hideClosedDaySales, hideListSales, hideViewSales } from '@/domain/store-day/visibility';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CashCount } from '@/features/store-day/components/cash-count';
import { CashMovementSheet } from '@/features/store-day/components/cash-movement-sheet';
import { ClosedDay } from '@/features/store-day/components/closed-day';
import { ClosingOverview } from '@/features/store-day/components/closing-overview';
import { CourierSettle } from '@/features/store-day/components/courier-settle';
import { summaryMessage } from '@/features/store-day/presentation';
import type {
  ClosedDayDto,
  CourierShiftDto,
  StoreDaySummary,
  StoreDayView,
} from '@/types/store-day';

const mocks = vi.hoisted(() => ({
  view: vi.fn(),
  shift: vi.fn(),
  close: vi.fn(),
  move: vi.fn(),
  courier: vi.fn(),
  toggle: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mocks.replace, push: mocks.push, refresh: vi.fn() }),
}));
vi.mock('@/hooks/use-order-realtime', () => ({ useOrderRealtime: vi.fn() }));
vi.mock('@/features/stores/actions', () => ({ toggleStoreStatusAction: mocks.toggle }));
vi.mock('@/features/deliveries/actions', () => ({ runCourier: mocks.courier }));
vi.mock('@/features/store-day/actions', () => ({
  getStoreDayAction: mocks.view,
  getCourierShiftAction: mocks.shift,
  closeStoreDayAction: mocks.close,
  registerCashMovementAction: mocks.move,
  undoCashMovementAction: vi.fn(),
  setOpeningFloatAction: vi.fn(),
  addDayAdjustmentAction: vi.fn(),
  payCourierFromDrawerAction: vi.fn(),
}));

const noPending = {
  orders: 0,
  orderNumbers: [],
  orderId: null,
  pixOrderId: null,
  tables: 0,
  pixCount: 0,
  pixCents: 0,
  couriers: 0,
};
const lucas = {
  shiftId: 'turno-1',
  name: 'Lucas',
  status: 'SETTLED' as const,
  initialCents: 100_00,
  cashCents: 186_40,
  deliveries: 9,
  earnedCents: 45_00,
  paidFromDrawer: false,
  returnedCents: 286_40,
  settledAt: '2026-12-27T01:40:00.000Z',
};
/** O dia de exemplo do pedido, já com os acertos. */
const summary: StoreDaySummary = {
  date: '2026-12-26',
  timeZone: 'America/Fortaleza',
  startsAt: '2026-12-26T08:00:00.000Z',
  openingCents: 200_00,
  sales: { totalCents: 1_842_50, forms: { PIX: 812_00, CARD: 486_10, CASH: 544_40 } },
  receipts: { PIX: 18, CARD: 11, CASH: 12 },
  orderCount: 41,
  averageCents: 44_94,
  drawer: {
    openingCents: 200_00,
    storeCashCents: 258_00,
    inCents: 0,
    outCents: 80_00,
    refundCents: 0,
    courierFloatCents: 150_00,
    courierReturnCents: 436_40,
    expectedCents: 664_40,
  },
  withCouriersCents: 0,
  deliveryFeeCents: 72_00,
  serviceFeeCents: 0,
  discountCents: 38_00,
  cancelled: { count: 2, cents: 87_00 },
  refunded: { count: 0, cents: 0 },
  untrackedDeliveryCents: 0,
  cashReceivers: [{ name: 'Zé', cents: 258_00 }],
  movements: [],
  couriers: [lucas],
  pending: noPending,
};
const view = (more: Partial<StoreDayView> = {}, day: Partial<StoreDaySummary> = {}) => ({
  summary: { ...summary, ...day },
  kind: 'TODAY' as const,
  suggestedOpeningCents: null,
  usesCouriers: true,
  usesTables: true,
  stamp: 'carimbo-1',
  forgotten: [],
  ...more,
});
const closed: ClosedDayDto = {
  date: summary.date,
  summary,
  countedCents: 660_00,
  check: { kind: 'MISSING', cents: 4_40 },
  note: null,
  closedByName: 'Zé',
  closedAt: '2026-12-27T02:18:00.000Z',
  adjustments: [],
  corrected: null,
};

const show = (ui: ReactElement) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );
const type = (name: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });

const difference = (text: string) =>
  screen
    .getAllByRole('status')
    .find((element) => element.textContent?.replace(/\s/g, ' ').includes(text))!;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.view.mockResolvedValue({ success: true, data: view() });
});

describe('Contar o caixa', () => {
  const countPage = (initial = view()) => {
    mocks.view.mockResolvedValue({ success: true, data: initial });
    show(<CashCount storeId="loja" initial={initial} />);
  };
  const confirm = async (name = 'Fechar o dia') => {
    fireEvent.click(screen.getByRole('button', { name: 'Fechar o dia' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }));
  };

  it('começa vazio e só fala da diferença depois de digitar', async () => {
    countPage();
    expect(screen.getByText('R$ 664,40')).toBeVisible();
    expect(screen.getByLabelText(/Quanto você contou/)).toHaveValue('');
    expect(screen.queryByText(/Faltam|Sobram|Bateu/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Fechar o dia' })).toBeDisabled();

    type(/Quanto você contou/, '660,00');
    expect(difference('Faltam R$ 4,40')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Fechar o dia' })).toBeEnabled();
    type(/Quanto você contou/, '664,40');
    expect(screen.getByText('Bateu certinho')).toBeVisible();
    expect(screen.queryByLabelText(/Explicar a diferença/)).toBeNull();
  });

  it('fecha com o carimbo da tela e vai para o dia fechado', async () => {
    mocks.close.mockResolvedValue({
      success: true,
      data: { status: 'CLOSED', date: summary.date },
    });
    countPage();
    type(/Quanto você contou/, '660,00');
    await confirm();
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith('/dashboard/closing/days/2026-12-26'),
    );
    expect(mocks.close).toHaveBeenCalledWith({
      storeId: 'loja',
      date: summary.date,
      countedCents: 660_00,
      note: undefined,
      stamp: 'carimbo-1',
      acceptPending: false,
    });
  });

  it('com pendências, só depois de confirmar que fecha assim mesmo', async () => {
    mocks.close.mockResolvedValue({
      success: true,
      data: { status: 'CLOSED', date: summary.date },
    });
    countPage(view({}, { pending: { ...noPending, orders: 2 } }));
    type(/Quanto você contou/, '664,40');
    fireEvent.click(screen.getByRole('button', { name: 'Fechar o dia' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Ainda há 2 pedidos abertos');
    expect(mocks.close).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar assim mesmo' }));
    await waitFor(() =>
      expect(mocks.close).toHaveBeenCalledWith(expect.objectContaining({ acceptPending: true })),
    );
  });

  it('sem internet: guarda o digitado e não diz que fechou', async () => {
    mocks.close.mockRejectedValue(new Error('offline'));
    countPage();
    type(/Quanto você contou/, '660,00');
    await confirm();
    expect(await screen.findByText(/Sem resposta do servidor/)).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Quanto você contou/)).toHaveValue('660,00');
    expect(
      JSON.parse(window.localStorage.getItem('pedidolocal:closing:loja:2026-12-26')!),
    ).toMatchObject({ counted: '660,00' });
  });

  it('venda durante a contagem: atualiza os números e pede para conferir', async () => {
    const newer = view(
      { stamp: 'carimbo-2' },
      { drawer: { ...summary.drawer, storeCashCents: 268_00, expectedCents: 674_40 } },
    );
    mocks.close.mockResolvedValue({ success: true, data: { status: 'CHANGED', view: newer } });
    countPage();
    type(/Quanto você contou/, '664,40');
    await confirm();
    expect(await screen.findByText(/Entrou movimento enquanto você contava/)).toBeInTheDocument();
    expect(difference('Faltam R$ 10,00')).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('sem o troco da abertura não deixa fechar', () => {
    countPage(view({ suggestedOpeningCents: 150_00 }, { openingCents: null }));
    type(/Quanto você contou/, '10,00');
    expect(screen.getByRole('button', { name: 'Fechar o dia' })).toBeDisabled();
    expect(screen.getByText('Informe o troco da abertura para fechar')).toBeVisible();
  });
});

describe('Acertar com entregador', () => {
  const shift: CourierShiftDto = {
    shiftId: 'turno-1',
    date: summary.date,
    name: 'Lucas',
    timeZone: summary.timeZone,
    status: 'WAITING',
    startedAt: '2026-12-26T21:05:00.000Z',
    initialCents: 100_00,
    cashCents: 186_40,
    expectedCents: 286_40,
    returnedCents: null,
    openStops: 0,
    usesFee: true,
    earnedCents: 45_00,
    paidFromDrawer: false,
    deliveries: Array.from({ length: 9 }, (_, index) => ({
      orderId: `pedido-${index}`,
      orderNumber: index + 1,
      region: 'Centro',
      at: '2026-12-26T23:00:00.000Z',
      totalCents: 20_00,
      method: 'CASH',
      cashCents: 20_00,
    })),
  };
  const settlePage = (more: Partial<CourierShiftDto> = {}) => {
    const initial = { ...shift, ...more };
    mocks.shift.mockResolvedValue({ success: true, data: initial });
    show(<CourierSettle storeId="loja" initial={initial} />);
  };

  it('soma o troco e o recebido; pagar pelo caixa começa desligado', async () => {
    mocks.courier.mockResolvedValue({ success: true, data: { id: 'x' } });
    settlePage();
    expect(screen.getByText('R$ 286,40')).toBeVisible();
    expect(screen.getByLabelText(/Quanto Lucas entregou/)).toHaveValue('');
    expect(screen.getByRole('switch')).not.toBeChecked();
    type(/Quanto Lucas entregou/, '286,40');
    expect(screen.getByText('Bateu certinho')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar acerto' }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/dashboard/closing'));
    expect(mocks.courier.mock.calls[0]![0].body).toEqual({
      kind: 'settle',
      shiftId: 'turno-1',
      amount: 286_40,
      note: '',
      expected: 286_40,
      payFromDrawer: false,
    });
  });

  it('a menos pede explicação, e tentar de novo repete o mesmo número', async () => {
    mocks.courier.mockRejectedValueOnce(new Error('offline'));
    mocks.courier.mockResolvedValue({ success: true, data: { id: 'x' } });
    settlePage();
    type(/Quanto Lucas entregou/, '280,00');
    expect(difference('Faltam R$ 6,40')).toBeVisible();
    const button = screen.getByRole('button', { name: 'Confirmar acerto' });
    expect(button).toBeDisabled();
    type(/Explique a diferença/, 'Troco errado');
    fireEvent.click(button);
    expect(await screen.findByText(/Sem resposta do servidor/)).toBeVisible();
    fireEvent.click(button);
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());
    const [first, second] = mocks.courier.mock.calls.map(([input]) => input.id);
    expect(second).toBe(first);
  });

  it('loja que não paga por entrega não vê o bloco; entrega na rua impede o acerto', () => {
    settlePage({ usesFee: false, earnedCents: 0, openStops: 1 });
    expect(screen.queryByText('Pagamento por entrega')).toBeNull();
    type(/Quanto Lucas entregou/, '286,40');
    expect(screen.getByRole('button', { name: 'Confirmar acerto' })).toBeDisabled();
  });
});

describe('Fechamento', () => {
  const overview = (initial: StoreDayView) => {
    mocks.view.mockResolvedValue({ success: true, data: initial });
    show(<ClosingOverview storeId="loja" initial={initial} />);
  };

  it('mostra o total, as formas e o que falta para fechar', () => {
    overview(view({}, { pending: { ...noPending, orders: 2, pixCount: 1, pixCents: 61_00 } }));
    expect(screen.getByText('R$ 1.842,50')).toBeVisible();
    expect(screen.getByText('R$ 812,00')).toBeVisible();
    expect(screen.getByText(/2 pedidos ainda abertos/)).toBeVisible();
    expect(screen.getByText(/R\$ 61,00/)).toBeVisible();
  });

  it('loja sem entregador e sem mesa não vê esses itens', () => {
    overview(view({ usesCouriers: false, usesTables: false }, { couriers: [] }));
    expect(screen.queryByText(/entregador/i)).toBeNull();
    expect(screen.queryByText(/mesa/i)).toBeNull();
  });
});

describe('Gerente sem acesso às vendas', () => {
  // O total de R$ 1.842,50, as formas e os cancelados não podem chegar ao aparelho.
  const SECRET = /1\.842|184250|812,00|81200|486,10|48610|87,00/;

  it('o servidor apaga os totais e deixa a conta do caixa', () => {
    const hidden = hideViewSales(view());
    expect(JSON.stringify(hidden)).not.toMatch(/184250|81200|48610/);
    expect(hidden.summary.drawer).toEqual(summary.drawer);
    const day = hideClosedDaySales({
      ...closed,
      corrected: { sales: summary.sales, countedCents: 660_00, check: closed.check },
    });
    expect(JSON.stringify(day)).not.toMatch(/184250|81200|48610/);
    expect(day.countedCents).toBe(660_00);
    expect(
      hideListSales([
        {
          date: '2026-12-26',
          status: 'CLOSED',
          totalCents: 1,
          check: closed.check,
          adjusted: false,
        },
      ])[0],
    ).toMatchObject({ totalCents: null, check: closed.check });
  });

  it('vê o que falta e fecha o caixa, sem o total nem zeros no lugar', () => {
    const initial = hideViewSales(view());
    mocks.view.mockResolvedValue({ success: true, data: initial });
    show(<ClosingOverview storeId="loja" initial={initial} />);
    expect(screen.getByRole('region', { name: 'Para fechar o dia' })).toBeVisible();
    expect(screen.queryByText('Total recebido')).toBeNull();
    expect(screen.queryByText(/Nenhum pagamento confirmado/)).toBeNull();
    expect(document.body.textContent).not.toMatch(SECRET);
  });

  it('no dia fechado e no texto do WhatsApp fica só o caixa', () => {
    const day = hideClosedDaySales(closed);
    show(<ClosedDay storeId="loja" storeName="Burger do Zé" day={day} stillOpen={null} />);
    expect(screen.getByText('Faltaram R$ 4,40')).toBeVisible();
    expect(screen.queryByText('Total recebido')).toBeNull();
    expect(document.body.textContent).not.toMatch(SECRET);
    const text = summaryMessage('Burger do Zé', day);
    expect(text).toContain('Dinheiro no caixa: R$ 660,00');
    expect(text).not.toMatch(/Total|pedidos|Cancelados/);
  });
});

describe('Tirar ou colocar dinheiro', () => {
  it('repetir depois de uma queda usa o mesmo número e não mostra nenhum total', async () => {
    const onOpenChange = vi.fn();
    mocks.move.mockRejectedValueOnce(new Error('offline'));
    mocks.move.mockResolvedValue({ success: true, data: undefined });
    show(<CashMovementSheet storeId="loja" open onOpenChange={onOpenChange} />);
    expect(screen.getByRole('heading', { name: 'Tirar ou colocar dinheiro' })).toBeVisible();
    const save = screen.getByRole('button', { name: /Lançar/ });
    expect(save).toBeDisabled();
    type(/Valor/, '80,00');
    type(/Motivo/, 'Gás');
    fireEvent.click(save);
    expect(await screen.findByText(/Sem resposta do servidor/)).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.click(save);
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const [first, second] = mocks.move.mock.calls.map(([input]) => input);
    expect(first).toMatchObject({ direction: 'OUT', amountCents: 80_00, reason: 'Gás' });
    expect(second.id).toBe(first.id);
  });
});

describe('Dia fechado', () => {
  const closedPage = (day = closed, stillOpen: { configurationVersion: number } | null = null) =>
    show(<ClosedDay storeId="loja" storeName="Burger do Zé" day={day} stillOpen={stillOpen} />);

  it('mostra o resumo e não mexe no horário da loja sozinho', async () => {
    mocks.toggle.mockResolvedValue({ success: true, data: {} });
    closedPage(closed, { configurationVersion: 7 });
    expect(screen.getByText('R$ 1.842,50')).toBeVisible();
    expect(screen.getByText('Faltaram R$ 4,40')).toBeVisible();
    expect(screen.getByText('2 · R$ 87,00')).toBeVisible();
    expect(mocks.toggle).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar para novos pedidos' }));
    await waitFor(() => expect(mocks.toggle).toHaveBeenCalledWith('loja', 7, 'CLOSED'));
  });

  it('com ajuste, mostra o original e o corrigido', () => {
    closedPage({
      ...closed,
      adjustments: [
        {
          id: 'a',
          target: 'PIX',
          amountCents: 61_00,
          reason: 'Pix confirmado depois',
          byName: 'Zé',
          at: '2026-12-27T13:00:00.000Z',
          automatic: true,
        },
      ],
      corrected: {
        sales: { totalCents: 1_903_50, forms: { ...summary.sales.forms, PIX: 873_00 } },
        countedCents: 660_00,
        check: closed.check,
      },
    });
    const list = screen.getByRole('region', { name: 'Ajustes depois de fechar' });
    expect(list).toHaveTextContent('Total ao fechar');
    expect(list).toHaveTextContent('1.842,50');
    expect(list).toHaveTextContent('1.903,50');
  });

  it('o texto do WhatsApp tem os números e só', () => {
    const text = summaryMessage('Burger do Zé', closed);
    expect(text).toMatchInlineSnapshot(`
      "*Fechamento de sáb, 26 de dez*
      Burger do Zé

      *Total recebido: R$ 1.842,50*
      Pix: R$ 812,00
      Cartão: R$ 486,10
      Dinheiro: R$ 544,40
      41 pedidos

      Dinheiro no caixa: R$ 660,00
      Diferença: Faltaram R$ 4,40
      Entregadores: 1 acerto certo
      A pagar aos entregadores: R$ 45,00

      Taxas de entrega: R$ 72,00
      Descontos dados: R$ 38,00
      Cancelados: 2 · R$ 87,00

      Fechado por Zé, 26/12 às 23:18."
    `);
    closedPage();
    expect(screen.getByRole('link', { name: 'Enviar resumo' })).toHaveAttribute(
      'href',
      `https://wa.me/?text=${encodeURIComponent(text)}`,
    );
    expect(text).not.toMatch(/fiscal|Pratoca/i);
  });
});
