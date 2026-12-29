import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OrderCardPrimaryAction } from '@/components/dashboard/order-card-primary-action';
import { orderQueryKeys } from '@/lib/query/keys/orders';
import type {
  OrderBoardItemDTO,
  OrderBoardSnapshotDTO,
  OrderQueueItemDTO,
} from '@/types/order-query';

const mocks = vi.hoisted(() => ({
  accept: vi.fn(),
  complete: vi.fn(),
  dispatch: vi.fn(),
  couriers: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/features/orders/admin-actions', () => ({
  acceptOrderAction: mocks.accept,
  completeOrderAction: mocks.complete,
  confirmPaymentAction: vi.fn(),
  dispatchOrderAction: mocks.dispatch,
  markOrderReadyAction: vi.fn(),
  startOrderPreparationAction: vi.fn(),
  undoLastOrderTransitionAction: vi.fn(),
}));

vi.mock('@/features/orders/query-client', () => ({ runOrderQuery: mocks.couriers }));

vi.mock('sonner', () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    warning: vi.fn(),
  },
}));

const pendingOrder: OrderQueueItemDTO = {
  id: '00000000-0000-0000-0000-000000000001',
  orderNumber: 1042,
  customerDisplayName: 'Mariana',
  modality: 'PICKUP',
  diningTableLabel: null,
  paymentMethod: 'PIX',
  paymentStatus: 'PENDING',
  status: 'PENDING',
  total: 6890,
  itemCount: 2,
  createdAt: '2026-07-31T12:00:00.000Z',
  statusChangedAt: '2026-07-31T12:00:00.000Z',
  stageStartedAt: '2026-07-31T12:00:00.000Z',
  stageLabel: 'Recebido',
  stageAlerts: [],
  nextActionLabel: 'Aceitar pedido',
  version: 4,
  hasCustomerNotes: false,
  hasOperationalAlert: false,
};

describe('ação operacional direta do card', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.accept.mockResolvedValue({
      success: true,
      data: {
        orderId: pendingOrder.id,
        status: 'CONFIRMED',
        paymentStatus: 'PENDING',
        version: 5,
        statusChangedAt: '2026-07-31T12:03:00.000Z',
        notificationPending: false,
      },
    });
  });

  it('executa somente a transição autorizada pelo DTO e envia a versão esperada', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const onOrderChanged = vi.fn();

    render(
      <QueryClientProvider client={queryClient}>
        <OrderCardPrimaryAction
          order={pendingOrder}
          storeId="store-a"
          authorizationScope="user-a:OWNER"
          onOrderChanged={onOrderChanged}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar pedido #1042' }));

    await waitFor(() =>
      expect(mocks.accept).toHaveBeenCalledWith({
        orderId: pendingOrder.id,
        expectedVersion: 4,
      }),
    );
    expect(invalidate).toHaveBeenCalled();
    expect(onOrderChanged).toHaveBeenCalledWith(pendingOrder.id);
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it('trata falha de transporte sem deixar a ação em carregamento', async () => {
    mocks.accept.mockRejectedValueOnce(new Error('network'));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <OrderCardPrimaryAction
          order={pendingOrder}
          storeId="store-a"
          authorizationScope="user-a:OWNER"
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar pedido #1042' }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        'Não deu para aceitar o pedido #1042.',
        expect.objectContaining({
          description: expect.stringContaining('Sem conexão'),
          action: expect.objectContaining({ label: 'Tentar de novo' }),
        }),
      ),
    );
    expect(screen.getByRole('button', { name: 'Aceitar pedido #1042' })).toBeEnabled();
  });

  it('não renderiza transição quando o servidor não concedeu ação', () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <OrderCardPrimaryAction
          order={{ ...pendingOrder, nextActionLabel: null }}
          storeId="store-a"
          authorizationScope="user-a:ATTENDANT"
        />
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('move o card na hora e libera o botão sem esperar a recarga do quadro', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const boardKey = orderQueryKeys.board('store-a', 'user-a:OWNER', {
      localDate: '2026-07-31',
    });
    const boardItem: OrderBoardItemDTO = {
      ...pendingOrder,
      itemPreview: [],
      promisedFulfillmentMinAt: null,
      promisedFulfillmentMaxAt: null,
    };
    const emptyLane = { items: [], total: 0, nextCursor: null };
    const board: OrderBoardSnapshotDTO = {
      summary: { newCount: 1, preparingCount: 0, readyCount: 0, deliveryCount: 0, delayedCount: 0 },
      lanes: {
        NEW: { key: 'NEW', items: [boardItem], total: 1, nextCursor: null },
        PREPARATION: { key: 'PREPARATION', ...emptyLane },
        READY_AND_DELIVERY: { key: 'READY_AND_DELIVERY', ...emptyLane },
        FINISHED: { key: 'FINISHED', ...emptyLane },
      },
      operationalSla: { enabled: false, enabledAt: null, warningMinutes: 2, criticalMinutes: 4 },
    };
    queryClient.setQueryData(boardKey, board);
    // A recarga nunca termina: o botão não pode depender dela.
    vi.spyOn(queryClient, 'invalidateQueries').mockReturnValue(new Promise(() => undefined));

    render(
      <QueryClientProvider client={queryClient}>
        <OrderCardPrimaryAction
          order={pendingOrder}
          storeId="store-a"
          authorizationScope="user-a:OWNER"
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar pedido #1042' }));

    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith('#1042: Pedido aceito.', expect.anything()),
    );
    const updated = queryClient.getQueryData<OrderBoardSnapshotDTO>(boardKey);
    expect(updated?.lanes.NEW.items).toHaveLength(0);
    expect(updated?.lanes.PREPARATION.items[0]).toMatchObject({
      id: pendingOrder.id,
      status: 'CONFIRMED',
      version: 5,
      nextActionLabel: 'Iniciar preparo',
    });
    expect(updated?.summary).toMatchObject({ newCount: 0, preparingCount: 1 });
    expect(screen.getByRole('button', { name: 'Aceitar pedido #1042' })).toBeEnabled();
  });

  it('pergunta se recebeu, com valor e troco, ao concluir uma entrega em dinheiro', async () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <OrderCardPrimaryAction
          order={{
            ...pendingOrder,
            modality: 'DELIVERY',
            status: 'OUT_FOR_DELIVERY',
            paymentMethod: 'CASH',
            total: 3990,
            changeFor: 5000,
            change: 1010,
            nextActionLabel: 'Concluir pedido',
          }}
          storeId="store-a"
          authorizationScope="user-a:OWNER"
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Foi entregue #1042' }));

    const dialog = await screen.findByRole('dialog', { name: /Recebeu R\$\s39,90\?/ });
    expect(
      within(dialog).getByText(/O cliente paga com R\$\s50,00: troco de R\$\s10,10/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Sim, recebi' })).toBeEnabled();
  });

  describe('despacho', () => {
    const ready: OrderQueueItemDTO = {
      ...pendingOrder,
      modality: 'DELIVERY',
      paymentMethod: 'CASH',
      status: 'READY',
      nextActionLabel: 'Despachar',
    };
    const input = { orderId: ready.id, expectedVersion: 4 };

    function renderReady() {
      mocks.dispatch.mockResolvedValue({
        success: true,
        data: {
          orderId: ready.id,
          status: 'OUT_FOR_DELIVERY',
          paymentStatus: 'PENDING',
          version: 5,
          notificationPending: false,
        },
      });
      render(
        <QueryClientProvider client={new QueryClient()}>
          <OrderCardPrimaryAction order={ready} storeId="store-a" authorizationScope="u" />
        </QueryClientProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: /saiu para entrega/i }));
    }

    it('sem entregadores na equipe, despacha direto como antes', async () => {
      mocks.couriers.mockResolvedValue({ success: true, data: [] });
      renderReady();
      await waitFor(() => expect(mocks.dispatch).toHaveBeenCalledWith(input));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('se a lista de entregadores falhar, o despacho não trava', async () => {
      mocks.couriers.mockResolvedValue({ success: false, error: { code: 'X', message: 'x' } });
      renderReady();
      await waitFor(() => expect(mocks.dispatch).toHaveBeenCalledWith(input), { timeout: 4000 });
    });

    it('com entregadores, pergunta quem leva', async () => {
      mocks.couriers.mockResolvedValue({
        success: true,
        data: [{ id: 'bia', name: 'Bia', openDeliveries: 2 }],
      });
      renderReady();
      const dialog = await screen.findByRole('dialog', { name: 'Quem vai levar o #1042?' });
      expect(mocks.dispatch).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByRole('button', { name: /Bia/ }));
      await waitFor(() =>
        expect(mocks.dispatch).toHaveBeenCalledWith({ ...input, courierId: 'bia' }),
      );
    });
  });
});
