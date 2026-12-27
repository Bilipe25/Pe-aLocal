import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';

import { MerchantOverview } from '@/components/dashboard/merchant-overview';

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  resume: vi.fn(),
  open: vi.fn(),
  query: vi.fn(),
  realtime: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock('@/features/catalog/actions', () => ({ setProductAvailabilityAction: mocks.resume }));
vi.mock('@/features/stores/actions', () => ({ toggleStoreStatusAction: mocks.open }));
vi.mock('@/features/ai/insight-actions', () => ({
  generateDailySummaryAction: vi.fn(),
  generateReviewReplyAction: vi.fn(),
  confirmReviewReplyAction: vi.fn(),
}));
vi.mock('@/features/orders/query-client', () => ({ runOrderQuery: mocks.query }));
vi.mock('@/hooks/use-order-realtime', () => ({ useOrderRealtime: mocks.realtime }));
vi.mock('@/hooks/use-minute-clock', () => ({ useMinuteClock: () => 0 }));

const openData: ComponentProps<typeof MerchantOverview> = {
  store: {
    id: 'store-1',
    name: 'Burger do Zé',
    url: 'https://pedidolocal.test/burger-do-ze',
    timeZone: 'America/Fortaleza',
  },
  schedule: { timeZone: 'America/Fortaleza', openingHours: [], scheduleExceptions: [] },
  initialNow: new Date().toISOString(),
  authorizationScope: 'owner:OWNER',
  availability: {
    acceptingOrders: true,
    state: 'OPEN',
    reason: 'Aberta agora.',
    nextTransitionAt: null,
  },
  storeStatus: {
    storeId: 'store-1',
    status: 'OPEN',
    state: 'OPEN',
    reason: 'Aberta agora.',
    configurationVersion: 2,
    canChange: true,
  },
  orderCounts: { total: 1, pending: 1, preparing: 0, ready: 0, late: 0, stale: 10, scheduled: 0 },
  dailyMetrics: {
    financialMetricsVisible: true,
    orderCount: 0,
    activeCount: 0,
    completedCount: 0,
    cancelledCount: 0,
    grossSales: 0,
    paidRevenue: 0,
    pendingRevenue: 0,
    averageTicket: null,
    pendingPaymentCount: 0,
    averageAcceptanceMinutes: null,
    averagePreparationMinutes: null,
  },
  soldOut: [{ id: 'product-1', name: 'X-Bacon', version: 4 }],
  reviews: {
    count: 1,
    average: 5,
    recent: [
      {
        rating: 5,
        comment: 'Pizza ótima',
        createdAt: '2026-12-19T15:00:00Z',
        orderId: 'order-68',
        orderNumber: 68,
        customerName: 'Teste Avaliacao',
        answered: false,
      },
    ],
    unansweredCount: 1,
  },
  canManageAvailability: true,
  canOperatePos: true,
  canViewOrders: true,
  canViewReports: true,
  canReply: true,
  aiEnabled: true,
  savedSummary: null,
};

function mount(overrides: Partial<typeof openData> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MerchantOverview {...openData} {...overrides} />
    </QueryClientProvider>,
  );
}

describe('visão geral operacional', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.realtime.mockReturnValue('connected');
    mocks.resume.mockResolvedValue({ success: true });
    mocks.open.mockResolvedValue({ success: true });
    mocks.query.mockImplementation(async (name) => ({
      success: true,
      data: name === 'activeOrderCounts' ? openData.orderCounts : openData.dailyMetrics,
    }));
  });

  it('destaca os atalhos ligados; sem nada ligado, só o nome', () => {
    const { unmount } = mount({ canMarkOutToday: true, outToday: { names: [], until: null } });
    expect(screen.getByRole('button', { name: 'Acabou hoje' })).not.toHaveAttribute('data-active');
    unmount();
    mount({
      canMarkOutToday: true,
      outToday: { names: ['Bacon', 'Ovo'], until: '2026-12-27T21:00:00.000Z' },
      storeStatus: { ...openData.storeStatus!, status: 'PAUSED', state: 'PAUSED' },
    });
    const out = screen.getByRole('button', { name: /Acabou hoje/ });
    expect(out).toHaveTextContent('2 em falta');
    expect(out).toHaveAttribute('data-active');
    expect(screen.getByRole('button', { name: /^Pausar/ })).toHaveAttribute('data-active');
  });

  it('Mais tempo ligado: destaca o atalho; vencido, volta ao normal', () => {
    const extraPrep = { minutes: 20, until: '2099-12-27T21:00:00.000Z', range: '50–60 min' };
    const { unmount } = mount({ canAddPrepTime: true, extraPrep });
    const shortcut = screen.getByRole('button', { name: /^Mais tempo/ });
    expect(shortcut).toHaveTextContent('+20 min');
    expect(shortcut).toHaveAttribute('data-active');
    unmount();
    mount({ canAddPrepTime: true, extraPrep: { ...extraPrep, until: '2020-01-01T00:00:00.000Z' } });
    expect(screen.getByRole('button', { name: /^Mais tempo/ })).not.toHaveAttribute('data-active');
  });

  it('Pausar abre com a pausa escolhida e só muda no botão final', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /^Pausar/ }));
    const dialog = within(screen.getByRole('dialog', { name: 'Status da loja' }));
    expect(dialog.getByRole('radio', { name: /Pausar pedidos/ })).toBeChecked();
    expect(mocks.open).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Pausar pedidos' }));
    await waitFor(() => expect(mocks.open).toHaveBeenCalledWith('store-1', 2, 'PAUSED'));
  });

  it('mostra meia estrela e só o primeiro nome', () => {
    mount({
      reviews: {
        ...openData.reviews!,
        average: 4.5,
        recent: [{ ...openData.reviews!.recent[0], customerName: 'Gabriel' }],
      },
    });
    const stars = screen.getByRole('img', { name: '4,5 de 5 estrelas' });
    expect([...stars.children].map((star) => star.getAttribute('data-filled'))).toEqual([
      '1',
      '1',
      '1',
      '1',
      '0.5',
    ]);
    expect(screen.getByText('Gabriel · pedido #68')).toBeInTheDocument();
  });

  it('Hoje mostra as vendas com o que falta receber e só oferece o resumo quando há pedido', () => {
    const metrics = {
      ...openData.dailyMetrics!,
      orderCount: 4,
      cancelledCount: 1,
      grossSales: 12000,
      pendingRevenue: 2880,
      averageTicket: 3000,
    };
    const { unmount } = mount({ dailyMetrics: metrics });
    expect(screen.getByText('Pedidos', { selector: 'dt' }).nextSibling).toHaveTextContent('4');
    expect(screen.getByText(/^Falta receber R\$\s28,80$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resumir' })).toBeInTheDocument();
    unmount();
    mount();
    expect(screen.getByText('Os números aparecem com o primeiro pedido.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resumir' })).toBeNull();
  });

  it('quem não reabre a loja vê o status sem botão; quem não vê pedidos não vê a fila', () => {
    const { unmount } = mount({
      availability: { ...openData.availability!, acceptingOrders: false, state: 'PAUSED' },
      storeStatus: { ...openData.storeStatus!, state: 'PAUSED', canChange: false },
    });
    const hero = within(screen.getByRole('region', { name: 'Operação agora' }));
    expect(hero.getByText('Pedidos pausados')).toBeInTheDocument();
    expect(hero.getByRole('link', { name: 'Aguardando: 1' })).toBeInTheDocument();
    expect(hero.queryByRole('button')).toBeNull();
    unmount();
    mount({ canViewOrders: false });
    expect(screen.queryByRole('link', { name: /^Aguardando/ })).toBeNull();
    expect(screen.queryByText(/pedidos antigos/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Hoje' })).toBeNull();
  });

  it('fechada pelo horário leva aos horários, se a pessoa puder mudar', () => {
    mount({
      availability: {
        ...openData.availability!,
        acceptingOrders: false,
        state: 'CLOSED_BY_SCHEDULE',
      },
      storeStatus: { ...openData.storeStatus!, state: 'CLOSED_BY_SCHEDULE', canEditHours: true },
      orderCounts: { ...openData.orderCounts!, pending: 0 },
    });
    expect(screen.getByRole('link', { name: 'Ver horários' })).toHaveAttribute(
      'href',
      '/dashboard/stores/store-1/hours',
    );
    expect(screen.queryByRole('button', { name: 'Reabrir' })).toBeNull();
  });

  it('sem permissão, não oferece Acabou hoje nem Mais tempo', () => {
    mount();
    expect(screen.queryByRole('button', { name: /^Mais tempo/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Acabou hoje/ })).toBeNull();
  });

  it('prioriza a fila e aponta cada cartão e pendência para o destino correto', () => {
    mount();
    expect(screen.getByRole('heading', { name: '1 pedido esperando você' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver pedido' })).toHaveAttribute(
      'href',
      '/dashboard/orders?statuses=PENDING',
    );
    expect(screen.getByRole('link', { name: 'Aguardando: 1' })).toHaveAttribute(
      'href',
      '/dashboard/orders?statuses=PENDING',
    );
    expect(screen.getByRole('link', { name: 'Em preparo: 0' })).toHaveAttribute(
      'href',
      '/dashboard/orders?statuses=CONFIRMED,PREPARING',
    );
    expect(screen.getByRole('link', { name: 'Prontos/rota: 0' })).toHaveAttribute(
      'href',
      '/dashboard/orders?statuses=READY,OUT_FOR_DELIVERY',
    );
    const todos = within(screen.getAllByRole('region', { name: 'Precisa de atenção' })[0]);
    expect(todos.getByText('10 pedidos antigos')).toBeInTheDocument();
    expect(todos.getByRole('link', { name: 'Revisar' })).toHaveAttribute(
      'href',
      '/dashboard/orders/antigos',
    );
    expect(todos.getByRole('link', { name: 'Responder' })).toHaveAttribute(
      'href',
      '/dashboard/reviews?pending=1',
    );
    expect(screen.getByRole('heading', { name: 'Hoje' })).toBeInTheDocument();
    expect(screen.getByText('R$ 0,00')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: '5 de 5 estrelas' })).toHaveLength(2);
  });

  it('volta a vender diretamente e remove a pendência', async () => {
    mount();
    fireEvent.click(screen.getAllByRole('button', { name: 'Vender' })[0]);
    await waitFor(() =>
      expect(screen.queryByText('X-Bacon está esgotado')).not.toBeInTheDocument(),
    );
    expect(mocks.resume).toHaveBeenCalledWith('product-1', { isSoldOut: false }, 4);
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('mostra os atrasados com atalho para a lista filtrada', () => {
    mount({ orderCounts: { ...openData.orderCounts!, late: 2 } });
    expect(screen.getAllByText('2 pedidos atrasados')[0]).toBeInTheDocument();
    expect(screen.getAllByText('Passaram da previsão')[0]).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Ver' })[0]).toHaveAttribute(
      'href',
      '/dashboard/orders?delayed=1',
    );
  });

  it('mostra a fila vazia e encaminha vários esgotados para o filtro do catálogo', () => {
    mount({
      orderCounts: {
        total: 0,
        pending: 0,
        preparing: 0,
        ready: 0,
        late: 0,
        stale: 0,
        scheduled: 0,
      },
      soldOut: [...openData.soldOut!, { id: 'product-2', name: 'X-Salada', version: 1 }],
    });
    expect(screen.getByRole('heading', { name: 'Nenhum pedido esperando' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Aguardando: 0' })).not.toHaveClass(
      'overview-pipeline-hot',
    );
    expect(screen.getAllByRole('link', { name: 'Vender' })[0]).toHaveAttribute(
      'href',
      '/dashboard/catalog?filter=sold-out',
    );
    expect(mocks.resume).not.toHaveBeenCalled();
  });

  it('fechada à mão continua mostrando a fila e reabre usando a versão atual', async () => {
    mount({
      availability: {
        acceptingOrders: false,
        state: 'MANUALLY_CLOSED',
        reason: 'Loja fechada.',
        nextTransitionAt: null,
      },
      storeStatus: { ...openData.storeStatus!, status: 'CLOSED', state: 'MANUALLY_CLOSED' },
      orderCounts: {
        total: 0,
        pending: 0,
        preparing: 0,
        ready: 0,
        late: 0,
        stale: 0,
        scheduled: 0,
      },
      soldOut: [],
      reviews: { average: null, count: 0, recent: [], unansweredCount: 0 },
    });
    expect(screen.getAllByText('Nada pendente')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Nenhum pedido esperando' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Aguardando: 0' })).toBeInTheDocument();
    expect(screen.getByText(/Ainda sem avaliações/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reabrir' }));
    await waitFor(() => expect(mocks.open).toHaveBeenCalledWith('store-1', 2, 'OPEN'));
  });

  it('loja pausada por atraso: a equipe vê um aviso neutro e não consegue abrir', () => {
    mount({
      availability: {
        acceptingOrders: false,
        state: 'ON_HOLD',
        reason: 'Loja fechada no momento.',
        nextTransitionAt: null,
      },
      storeStatus: { ...openData.storeStatus!, state: 'ON_HOLD', canChange: false },
    });
    expect(screen.getByText('Loja pausada')).toBeInTheDocument();
    expect(screen.getByText(/o proprietário vê aqui como voltar/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reabrir/ })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/fatura|mensalidade/i);
  });

  it('atualiza a fila pelo mesmo evento da central de pedidos', async () => {
    mount();
    mocks.query.mockImplementation(async (name) => ({
      success: true,
      data:
        name === 'activeOrderCounts'
          ? { ...openData.orderCounts, total: 3, pending: 3 }
          : openData.dailyMetrics,
    }));
    const handlers = mocks.realtime.mock.calls.at(-1)?.[1];
    handlers.onNewOrder({ orderId: 'new', orderNumber: 69 });
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: '3 pedidos esperando você' })).toBeInTheDocument(),
    );
  });
});
