import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { KdsBoard } from '@/components/kds/kds-board';
import type { KdsOrderDTO, KdsSnapshotDTO } from '@/types/kds';

const mocks = vi.hoisted(() => ({
  snapshot: null as KdsSnapshotDTO | null,
  realtimeHandlers: null as null | {
    onNewOrder: (event: { orderId: string; orderNumber: number }) => void;
    onOrderUpdated: (event: { orderId: string }) => void;
    onPaymentUpdated: (event: { orderId: string }) => void;
  },
  startPreparation: vi.fn(),
  markReady: vi.fn(),
  undo: vi.fn(),
  playSound: vi.fn(),
  KdsSyncError: class extends Error {
    constructor(
      readonly code: string,
      message: string,
    ) {
      super(message);
    }
  },
  soundBlocked: false,
  syncError: null as Error | null,
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastWarning: vi.fn(),
}));

const routerRefresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: routerRefresh }),
}));
vi.mock('@/features/catalog/option-stock-actions', () => ({
  listOptionStockAction: vi.fn(async () => ({
    success: true,
    data: { timeZone: 'America/Fortaleza', out: [], available: [] },
  })),
  pauseOptionsTodayAction: vi.fn(),
  resumeOptionsAction: vi.fn(),
}));
vi.mock('next/image', () => ({
  default: ({
    priority: _priority,
    ...props
  }: React.ComponentProps<'img'> & { priority?: boolean }) => {
    void _priority;
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img {...props} alt={props.alt ?? ''} />
    );
  },
}));

vi.mock('@/hooks/use-kds-orders', () => ({
  KdsSyncError: mocks.KdsSyncError,
  kdsQueryKeys: {
    snapshot: (storeId: string, authorizationScope: string) => [
      'kds-orders',
      storeId,
      authorizationScope,
    ],
    store: (storeId: string) => ['kds-orders', storeId],
  },
  useKdsOrders: () => ({
    data: mocks.snapshot,
    isFetching: false,
    isError: mocks.syncError !== null,
    error: mocks.syncError,
    dataUpdatedAt: new Date('2026-08-18T22:42:00.000Z').getTime(),
    refetch: vi.fn(),
  }),
}));

vi.mock('@/hooks/use-order-realtime', () => ({
  useOrderRealtime: (_storeId: string, handlers: NonNullable<typeof mocks.realtimeHandlers>) => {
    mocks.realtimeHandlers = handlers;
    return 'connected';
  },
}));

vi.mock('@/hooks/use-order-notification-sound', () => ({
  useOrderNotificationSound: () => ({
    enabled: true,
    blocked: mocks.soundBlocked,
    isActivating: false,
    error: mocks.soundBlocked ? 'O som está bloqueado' : null,
    toggle: vi.fn(),
    play: mocks.playSound,
  }),
}));

vi.mock('@/features/orders/admin-actions', () => ({
  startOrderPreparationAction: mocks.startPreparation,
  markOrderReadyAction: mocks.markReady,
  undoLastOrderTransitionAction: mocks.undo,
}));

vi.mock('sonner', () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    warning: mocks.toastWarning,
  },
}));

function order(status: KdsOrderDTO['status'], id = `order-${status}`): KdsOrderDTO {
  return {
    id,
    orderNumber: status === 'CONFIRMED' ? 101 : status === 'PREPARING' ? 102 : 103,
    modality: 'PICKUP',
    diningTableLabel: null,
    status,
    version: 7,
    stageStartedAt: '2026-08-18T12:00:00.000Z',
    stageAlertThresholdMinutes: 5,
    scheduledFor: null,
    scheduledUntil: null,
    notes: 'Sem cebola',
    items: [
      {
        id: `item-${id}`,
        productName: 'Smash Bacon',
        quantity: 2,
        notes: 'Bem passado',
        offerGroup: null,
        options: [{ id: 'option-a', name: 'Cheddar', groupName: 'Queijo' }],
      },
    ],
  };
}

function snapshot(items: KdsOrderDTO[]): KdsSnapshotDTO {
  const todo = items.filter((item) => item.status === 'CONFIRMED');
  const making = items.filter((item) => item.status === 'PREPARING');
  const ready = items.filter((item) => item.status === 'READY');
  return {
    lanes: {
      TODO: { key: 'TODO', items: todo, total: todo.length },
      MAKING: { key: 'MAKING', items: making, total: making.length },
      READY: { key: 'READY', items: ready, total: ready.length },
    },
    cancelled: [],
    total: items.length,
    truncated: false,
    estimatedTimeMaxMinutes: 30,
    updatedAt: '2026-08-18T12:04:00.000Z',
  };
}

function renderBoard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <KdsBoard
        storeId="store-a"
        storeName="Burger do Zé"
        timeZone="America/Sao_Paulo"
        authorizationScope="user-a:OWNER"
        initialSnapshot={mocks.snapshot!}
      />
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

describe('Tela da cozinha', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.realtimeHandlers = null;
    mocks.soundBlocked = false;
    mocks.syncError = null;
    const stored = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
        removeItem: (key: string) => stored.delete(key),
      },
    });
    mocks.snapshot = snapshot([order('CONFIRMED'), order('PREPARING'), order('READY')]);
    mocks.startPreparation.mockResolvedValue({
      success: true,
      data: {
        orderId: 'order-CONFIRMED',
        status: 'PREPARING',
        version: 8,
        statusChangedAt: '2026-08-18T12:05:00.000Z',
        notificationPending: false,
      },
    });
    mocks.markReady.mockResolvedValue({
      success: true,
      data: {
        orderId: 'order-PREPARING',
        status: 'READY',
        version: 8,
        statusChangedAt: '2026-08-18T12:05:00.000Z',
        notificationPending: false,
      },
    });
    mocks.undo.mockResolvedValue({
      success: true,
      data: {
        orderId: 'order-PREPARING',
        status: 'CONFIRMED',
        version: 9,
        statusChangedAt: '2026-08-18T12:06:00.000Z',
      },
    });
  });

  it('renderiza somente as três etapas oficiais e todos os detalhes de preparo', () => {
    renderBoard();

    expect(screen.getByRole('heading', { name: 'A fazer' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Em preparo' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Prontos' })).toBeInTheDocument();
    expect(screen.getAllByText('Smash Bacon')).toHaveLength(3);
    expect(screen.getAllByText('Queijo: Cheddar')).toHaveLength(3);
    expect(screen.getAllByText('Bem passado')).toHaveLength(3);
    expect(screen.getAllByText('Sem cebola')).toHaveLength(3);
  });

  it('usa as transições oficiais com a versão esperada', async () => {
    const { queryClient } = renderBoard();
    const setQueryData = vi.spyOn(queryClient, 'setQueryData');
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    fireEvent.click(screen.getByRole('button', { name: /^Iniciar preparo/ }));
    await waitFor(() =>
      expect(mocks.startPreparation).toHaveBeenCalledWith({
        orderId: 'order-CONFIRMED',
        expectedVersion: 7,
        expectedStoreId: 'store-a',
      }),
    );
    expect(setQueryData).toHaveBeenCalledWith(
      ['kds-orders', 'store-a', 'user-a:OWNER'],
      expect.any(Function),
    );
    expect(setQueryData.mock.invocationCallOrder[0]).toBeLessThan(
      invalidate.mock.invocationCallOrder[0],
    );

    fireEvent.click(screen.getByRole('button', { name: /^Marcar como pronto/ }));
    await waitFor(() =>
      expect(mocks.markReady).toHaveBeenCalledWith({
        orderId: 'order-PREPARING',
        expectedVersion: 7,
        expectedStoreId: 'store-a',
      }),
    );
  });

  it('recupera conflito concorrente com a mensagem operacional combinada', async () => {
    mocks.markReady.mockResolvedValue({
      success: false,
      error: { code: 'CONFLICT', message: 'mensagem interna' },
    });
    const { queryClient } = renderBoard();
    const setQueryData = vi.spyOn(queryClient, 'setQueryData');

    fireEvent.click(screen.getByRole('button', { name: /^Marcar como pronto/ }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        'Este pedido já foi atualizado em outro dispositivo.',
      ),
    );
    expect(mocks.markReady).toHaveBeenCalledOnce();
    expect(setQueryData).not.toHaveBeenCalled();
  });

  it('invalida o snapshot ao receber atualização da Central ou de outro KDS', () => {
    const { queryClient } = renderBoard();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    act(() => mocks.realtimeHandlers?.onOrderUpdated({ orderId: 'order-CONFIRMED' }));

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['kds', 'store-a'] });
  });

  it('move e remove cards quando o snapshot autoritativo muda, sem refresh manual', () => {
    const { rerender, queryClient } = renderBoard();
    expect(screen.getByRole('heading', { name: '#101' })).toBeInTheDocument();

    mocks.snapshot = snapshot([{ ...order('CONFIRMED'), status: 'PREPARING' }, order('READY')]);
    rerender(
      <QueryClientProvider client={queryClient}>
        <KdsBoard
          storeId="store-a"
          storeName="Burger do Zé"
          timeZone="America/Sao_Paulo"
          authorizationScope="user-a:OWNER"
          initialSnapshot={mocks.snapshot}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('heading', { name: '#101' }).closest('article')).toHaveAttribute(
      'data-order-status',
      'PREPARING',
    );

    mocks.snapshot = snapshot([order('READY')]);
    rerender(
      <QueryClientProvider client={queryClient}>
        <KdsBoard
          storeId="store-a"
          storeName="Burger do Zé"
          timeZone="America/Sao_Paulo"
          authorizationScope="user-a:OWNER"
          initialSnapshot={mocks.snapshot}
        />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('heading', { name: '#101' })).not.toBeInTheDocument();
  });

  it('toca uma vez quando um pedido entra em CONFIRMED, mas não no carregamento inicial', async () => {
    mocks.snapshot = snapshot([order('PREPARING', 'order-a')]);
    const { rerender, queryClient } = renderBoard();
    expect(mocks.playSound).not.toHaveBeenCalled();

    mocks.snapshot = snapshot([{ ...order('CONFIRMED', 'order-a'), status: 'CONFIRMED' }]);
    rerender(
      <QueryClientProvider client={queryClient}>
        <KdsBoard
          storeId="store-a"
          storeName="Burger do Zé"
          timeZone="America/Sao_Paulo"
          authorizationScope="user-a:OWNER"
          initialSnapshot={mocks.snapshot}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(mocks.playSound).toHaveBeenCalledOnce());
  });

  it('mostra para quando é o pedido agendado, no horário da loja', () => {
    mocks.snapshot = snapshot([
      {
        ...order('CONFIRMED'),
        scheduledFor: '2026-08-18T22:00:00.000Z',
        scheduledUntil: '2026-08-18T22:30:00.000Z',
      },
      order('PREPARING'),
    ]);
    renderBoard();

    expect(screen.getAllByText(/Agendado para/)).toHaveLength(1);
    expect(screen.getByText(/Agendado para/)).toHaveTextContent('19:00–19:30');
  });

  it('não diz que o som está ativo enquanto o navegador bloqueia o áudio', () => {
    mocks.soundBlocked = true;
    renderBoard();

    expect(screen.getByRole('button', { name: 'Liberar som da cozinha' })).toHaveTextContent(
      'Som bloqueado',
    );
    expect(screen.queryByText('Som ativo')).not.toBeInTheDocument();
  });

  it('não diz que está em tempo real quando a leitura falha', () => {
    mocks.syncError = new Error('falhou');
    renderBoard();

    expect(screen.getByRole('status', { name: 'Sem sincronizar' })).toBeInTheDocument();
    expect(screen.queryByText('Em tempo real')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Última atualização às 19:42');
  });

  it('libera o botão e avisa quando o servidor não responde; a resposta tardia reconfere', async () => {
    vi.useFakeTimers();
    try {
      let answer!: (value: unknown) => void;
      mocks.startPreparation.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const { queryClient } = renderBoard();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      fireEvent.click(screen.getByRole('button', { name: /^Iniciar preparo/ }));
      expect(screen.getByRole('button', { name: /^Iniciar preparo/ })).toBeDisabled();

      await act(() => vi.advanceTimersByTimeAsync(15_000));

      expect(screen.getByRole('button', { name: /^Iniciar preparo/ })).toBeEnabled();
      expect(mocks.toastError).toHaveBeenCalledWith(
        expect.stringContaining('O servidor não respondeu'),
        expect.objectContaining({ action: expect.objectContaining({ label: 'Recarregar' }) }),
      );
      invalidate.mockClear();
      await act(async () => answer({ success: true, data: {} }));
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['kds', 'store-a'] });
    } finally {
      vi.useRealTimers();
    }
  });

  it('avisa quando desfazer falha por falta de rede', async () => {
    mocks.undo.mockRejectedValue(new TypeError('Failed to fetch'));
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: /^Iniciar preparo/ }));
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalled());

    await act(async () => mocks.toastSuccess.mock.calls[0]?.[1].action.onClick());

    expect(mocks.toastError).toHaveBeenCalledWith(
      'Não foi possível atualizar o pedido. Verifique a conexão e tente novamente.',
    );
  });

  function cancelledOrder(id = 'order-CONFIRMED') {
    const { orderNumber, modality, diningTableLabel, stageStartedAt, items } = order('CONFIRMED');
    return {
      id,
      orderNumber,
      modality,
      diningTableLabel,
      stageStartedAt,
      items,
      lane: 'TODO' as const,
    };
  }

  function boardWith(queryClient: QueryClient) {
    return (
      <QueryClientProvider client={queryClient}>
        <KdsBoard
          storeId="store-a"
          storeName="Burger do Zé"
          timeZone="America/Sao_Paulo"
          authorizationScope="user-a:OWNER"
          initialSnapshot={mocks.snapshot!}
        />
      </QueryClientProvider>
    );
  }

  it('mantém o cancelado na tela, com som e aviso, até alguém confirmar', async () => {
    const { rerender, queryClient, unmount } = renderBoard();
    mocks.snapshot = { ...snapshot([order('PREPARING')]), cancelled: [cancelledOrder()] };
    rerender(boardWith(queryClient));

    expect(screen.getByText('Cancelado. Pare o preparo.')).toBeInTheDocument();
    expect(mocks.playSound).toHaveBeenCalledOnce();
    expect(mocks.toastError).toHaveBeenCalledWith(
      'Pedido #101 cancelado. Pare o preparo.',
      expect.anything(),
    );

    fireEvent.click(screen.getByRole('button', { name: /^Entendi/ }));
    expect(screen.queryByText('Cancelado. Pare o preparo.')).not.toBeInTheDocument();
    // Continua confirmado depois de recarregar.
    unmount();
    renderBoard();
    expect(screen.queryByText('Cancelado. Pare o preparo.')).not.toBeInTheDocument();
  });

  it('ignora o segundo toque que cairia no pedido seguinte, mas não um toque em outro lugar', async () => {
    mocks.snapshot = snapshot([order('CONFIRMED', 'order-a'), order('CONFIRMED', 'order-b')]);
    renderBoard();
    const [first, second] = screen.getAllByRole('button', { name: /^Iniciar preparo/ });
    const at = (clientX: number, clientY: number) => ({ detail: 1, clientX, clientY });

    fireEvent.click(first, at(100, 300));
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledOnce());
    fireEvent.click(second, at(104, 310));
    expect(mocks.startPreparation).toHaveBeenCalledOnce();

    fireEvent.click(second, at(100, 700));
    await waitFor(() => expect(mocks.startPreparation).toHaveBeenCalledTimes(2));
  });

  it('oferece desfazer no cartão só enquanto a mudança desta tela é a última', async () => {
    const { rerender, queryClient } = renderBoard();
    expect(screen.queryByRole('button', { name: /^Desfazer/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Iniciar preparo/ }));
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalled());

    mocks.snapshot = snapshot([
      { ...order('PREPARING', 'order-CONFIRMED'), version: 8 },
      order('PREPARING'),
    ]);
    rerender(boardWith(queryClient));
    fireEvent.click(screen.getByRole('button', { name: /^Desfazer/ }));
    await waitFor(() =>
      expect(mocks.undo).toHaveBeenCalledWith({
        orderId: 'order-CONFIRMED',
        expectedVersion: 8,
        expectedStoreId: 'store-a',
      }),
    );

    mocks.snapshot = snapshot([{ ...order('PREPARING', 'order-CONFIRMED'), version: 9 }]);
    rerender(boardWith(queryClient));
    expect(screen.queryByRole('button', { name: /^Desfazer/ })).not.toBeInTheDocument();
  });

  it.each([
    ['AUTHENTICATION_ERROR', 'Sua sessão expirou', 'Entrar de novo'],
    ['TENANT_ACCESS_ERROR', 'A loja ativa mudou.', 'Recarregar'],
  ])('dá a saída certa para %s', (code, text, button) => {
    mocks.syncError = new mocks.KdsSyncError(code, 'A loja ativa mudou.');
    renderBoard();
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    expect(screen.getByRole('button', { name: button })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).not.toBeInTheDocument();
  });

  it('não trata mesa servida como atraso e a deixa depois do que vai sair', () => {
    mocks.snapshot = snapshot([
      { ...order('READY', 'mesa'), modality: 'DINE_IN', diningTableLabel: 'Mesa 12' },
      { ...order('READY', 'retirada'), stageStartedAt: '2026-08-18T12:03:00.000Z' },
    ]);
    renderBoard();
    const ready = document.querySelectorAll('[data-order-status="READY"]');
    expect([...ready].map((card) => card.getAttribute('data-order-id'))).toEqual([
      'retirada',
      'mesa',
    ]);
    expect(ready[1]).toHaveAttribute('data-urgency', 'NORMAL');
    expect(screen.getByText('Mesa · Pedido #103')).toBeInTheDocument();
  });

  it('anuncia o pedido novo para leitor de tela', () => {
    mocks.snapshot = snapshot([order('PREPARING')]);
    const { rerender, queryClient } = renderBoard();
    mocks.snapshot = snapshot([order('PREPARING'), order('CONFIRMED')]);
    rerender(boardWith(queryClient));
    expect(screen.getByText('Novo pedido #101 em A fazer.')).toHaveAttribute('role', 'status');
  });

  it('não oferece preparo em pedido sem itens', () => {
    mocks.snapshot = snapshot([{ ...order('CONFIRMED'), items: [] }]);
    renderBoard();
    expect(screen.getByText('Pedido sem itens. Confira na Central')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Iniciar preparo/ })).not.toBeInTheDocument();
  });

  it('não repete o nome do grupo nem a palavra combo', () => {
    const base = order('CONFIRMED');
    mocks.snapshot = snapshot([
      {
        ...base,
        items: [
          {
            ...base.items[0],
            offerGroup: { id: 'combo', name: 'Combo Família' },
            options: [
              { id: 'a', name: 'Bacon', groupName: 'Complementos' },
              { id: 'b', name: 'Ovo', groupName: 'Complementos' },
            ],
          },
        ],
      },
    ]);
    renderBoard();
    expect(screen.getByText('Complementos: Bacon, Ovo')).toBeInTheDocument();
    expect(screen.getByText('Combo Família')).toBeInTheDocument();
  });

  it('usa e guarda os cartões compactos neste aparelho', () => {
    renderBoard();
    fireEvent.click(screen.getByRole('button', { name: 'Usar cartões compactos' }));
    expect(document.querySelector('.kds-workspace')).toHaveAttribute('data-density', 'compact');
    expect(window.localStorage.getItem('pedidolocal:kds-compact')).toBe('1');
  });
});
