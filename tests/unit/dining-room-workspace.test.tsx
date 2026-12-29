import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { buildTableBill } from '@/domain/table-bill';
import { DiningRoomWorkspace } from '@/features/dining-room/dining-room-workspace';
import type { DiningRoomSnapshotDto, DiningSessionDetailDto } from '@/types/dining-room';
import type { TableBillDto } from '@/types/table-bill';

const mocks = vi.hoisted(() => ({
  accept: vi.fn(),
  close: vi.fn(),
  complete: vi.fn(),
  confirmPix: vi.fn(),
  detail: vi.fn(),
  receive: vi.fn(),
  snapshot: vi.fn(),
}));

vi.mock('@/features/dining-room/actions', () => ({
  closeDiningSessionAction: mocks.close,
  getDiningRoomSnapshotAction: mocks.snapshot,
  getDiningSessionDetailAction: mocks.detail,
  receiveDiningBillAction: mocks.receive,
  resolveDiningServiceRequestAction: vi.fn(),
  transferDiningSessionAction: vi.fn(),
}));
vi.mock('@/features/orders/admin-actions', () => ({
  acceptOrderAction: mocks.accept,
  completeOrderAction: mocks.complete,
}));
vi.mock('@/features/table-bill/actions', () => ({
  cancelTablePaymentAction: vi.fn(),
  confirmTablePaymentAction: mocks.confirmPix,
  registerTablePaymentAction: vi.fn(),
  updateTableBillAction: vi.fn(),
}));
vi.mock('@/hooks/use-order-realtime', () => ({ useOrderRealtime: () => 'unavailable' }));

const snapshot: DiningRoomSnapshotDto = {
  enabledForNewOrders: true,
  storeId: 'store-a',
  storeName: 'Hamburgueria do João',
  generatedAt: '2026-08-20T18:00:00.000Z',
  totals: { tables: 3, open: 2, assistance: 1, bill: 0 },
  tables: [
    {
      tableId: 'table-02',
      label: 'Mesa 02',
      sortOrder: 1,
      isActive: true,
      state: 'OPEN',
      sessionId: 'session-02',
      sessionVersion: 2,
      openedAt: '2026-08-20T17:30:00.000Z',
      lastOrderAt: '2026-08-20T17:50:00.000Z',
      isStale: false,
      orderCount: 3,
      totalConsideredCents: 9_190,
      pendingCents: 4_990,
      waitingPixCents: 0,
      mergedIntoLabel: null,
      newOrderCount: 0,
      preparingOrderCount: 0,
      readyOrderCount: 0,
      waitingSince: null,
      needsPresenceCheck: false,
      openRequest: null,
    },
    {
      tableId: 'table-04',
      label: 'Mesa 04',
      sortOrder: 3,
      isActive: true,
      state: 'ASSISTANCE',
      sessionId: 'session-04',
      sessionVersion: 4,
      openedAt: '2026-08-20T17:55:00.000Z',
      lastOrderAt: '2026-08-20T17:56:00.000Z',
      isStale: false,
      orderCount: 1,
      totalConsideredCents: 2_000,
      pendingCents: 2_000,
      waitingPixCents: 0,
      mergedIntoLabel: null,
      newOrderCount: 0,
      preparingOrderCount: 0,
      readyOrderCount: 0,
      waitingSince: null,
      needsPresenceCheck: false,
      openRequest: {
        id: 'request-04',
        type: 'ASSISTANCE',
        version: 0,
        createdAt: '2026-08-20T17:59:00.000Z',
      },
    },
    {
      tableId: 'table-08',
      label: 'Mesa 08',
      sortOrder: 7,
      isActive: true,
      state: 'FREE',
      sessionId: null,
      sessionVersion: null,
      openedAt: null,
      lastOrderAt: null,
      isStale: false,
      orderCount: 0,
      totalConsideredCents: 0,
      pendingCents: 0,
      waitingPixCents: 0,
      mergedIntoLabel: null,
      newOrderCount: 0,
      preparingOrderCount: 0,
      readyOrderCount: 0,
      waitingSince: null,
      needsPresenceCheck: false,
      openRequest: null,
    },
  ],
};

describe('visão operacional do salão', () => {
  it.each([
    ['table-02', 'session-02'],
    ['table-08', null],
    ['de-outra-loja', null],
  ])('chegando pelo PDV com a mesa %s, abre só a conta que existe', async (tableId, sessionId) => {
    mocks.detail.mockReset().mockImplementation(() => new Promise(() => undefined));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DiningRoomWorkspace
          storeId="store-a"
          authorizationScope="user:ATTENDANT"
          initialSnapshot={snapshot}
          initialTableId={tableId}
        />
      </QueryClientProvider>,
    );
    if (sessionId) {
      expect(await screen.findByRole('dialog')).toBeVisible();
      await waitFor(() => expect(JSON.stringify(mocks.detail.mock.calls)).toContain(sessionId));
    } else {
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(mocks.detail).not.toHaveBeenCalled();
    }
  });

  it('prioriza atenção, mantém mesas abertas e reduz mesas livres a uma lista', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <DiningRoomWorkspace
          storeId="store-a"
          authorizationScope="user:ATTENDANT"
          initialSnapshot={snapshot}
        />
      </QueryClientProvider>,
    );
    const attentionHeading = screen.getByRole('heading', { name: 'Precisa de você agora' });
    const openHeading = screen.getByRole('heading', { name: 'Em atendimento' });
    expect(
      attentionHeading.compareDocumentPosition(openHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Atender chamado de Mesa 04/ })).toBeEnabled();
    expect(screen.getByText('Mesa 08')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /abrir mesa 08/i })).not.toBeInTheDocument();
  });

  it('alerta sobre mesa esquecida e só encerra com motivo', async () => {
    const stale: DiningRoomSnapshotDto = {
      ...snapshot,
      tables: snapshot.tables.map((table) =>
        table.tableId === 'table-02'
          ? { ...table, isStale: true, openedAt: '2026-08-10T17:30:00.000Z' }
          : table,
      ),
    };
    const detail: DiningSessionDetailDto = {
      sessionId: 'session-02',
      version: 2,
      status: 'OPEN',
      openedAt: '2026-08-10T17:30:00.000Z',
      closedAt: null,
      storeName: 'Loja teste',
      needsPresenceCheck: false,
      canLaunchOrder: false,
      isStale: true,
      table: { id: 'table-02', label: 'Mesa 02', isActive: true },
      mergedIntoLabel: null,
      bill: null,
      orders: [],
      financialSummary: {
        orderCount: 1,
        consideredOrderCount: 1,
        cancelledOrderCount: 0,
        totalConsideredCents: 4_990,
        paidCents: 0,
        pendingCents: 4_990,
        refundedCents: 0,
        paymentsRequiringAction: 1,
      },
      closeEvaluation: {
        canClose: false,
        activeOrderCount: 1,
        paymentsRequiringAction: 1,
        openRequestCount: 0,
        message: 'Esta mesa ainda possui 1 pedido em andamento.',
      },
      requests: [],
      transferDestinations: [],
    };
    mocks.snapshot.mockResolvedValue({ success: true, data: stale });
    mocks.detail.mockResolvedValue({ success: true, data: detail });
    mocks.close.mockResolvedValue({ success: true, data: { changed: true } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <DiningRoomWorkspace
          storeId="store-a"
          authorizationScope="user:ATTENDANT"
          initialSnapshot={stale}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText('Esquecida aberta')).toBeInTheDocument();
    expect(screen.getByText('10 dias')).toBeInTheDocument();
    expect(screen.getByText(/2 precisam de atenção/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Abrir Mesa 02' }));
    const button = await screen.findByRole('button', { name: 'Encerrar mesa esquecida' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Motivo do encerramento'), {
      target: { value: ' Esqueceram de fechar ' },
    });
    fireEvent.click(button);
    expect(mocks.close).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Encerrar atendimento' }));
    await waitFor(() =>
      expect(mocks.close).toHaveBeenCalledWith('store-a', {
        sessionId: 'session-02',
        expectedVersion: 2,
        staleReason: 'Esqueceram de fechar',
      }),
    );
  });

  it('serve o pedido, divide e recebe só os pedidos escolhidos', async () => {
    const billing: DiningRoomSnapshotDto = {
      ...snapshot,
      tables: snapshot.tables.map((table) =>
        table.tableId === 'table-04'
          ? {
              ...table,
              state: 'BILL',
              readyOrderCount: 1,
              waitingSince: '2026-08-20T17:50:00.000Z',
              openRequest: { ...table.openRequest!, type: 'BILL' },
            }
          : table,
      ),
    };
    const billOrder = {
      status: 'DELIVERED' as const,
      paymentStatus: 'PENDING' as const,
      paymentMethod: 'CASH' as const,
      originalTableLabel: 'Mesa 04',
      createdAt: '2026-08-20T17:30:00.000Z',
      items: [],
      onlinePayment: false,
      canReceive: true,
      nextAction: null,
    };
    const detail: DiningSessionDetailDto = {
      sessionId: 'session-04',
      version: 2,
      status: 'OPEN',
      openedAt: '2026-08-20T17:30:00.000Z',
      closedAt: null,
      storeName: 'Loja teste',
      needsPresenceCheck: false,
      canLaunchOrder: true,
      isStale: false,
      table: { id: 'table-04', label: 'Mesa 04', isActive: true },
      mergedIntoLabel: null,
      bill: null,
      orders: [
        {
          ...billOrder,
          id: 'order-a',
          orderNumber: 41,
          total: 2_000,
          version: 3,
          customerName: 'Ana',
          status: 'READY',
          nextAction: 'SERVE',
        },
        {
          ...billOrder,
          id: 'order-b',
          orderNumber: 42,
          total: 3_500,
          version: 5,
          customerName: 'Bia',
        },
      ],
      financialSummary: {
        orderCount: 2,
        consideredOrderCount: 2,
        cancelledOrderCount: 0,
        totalConsideredCents: 5_500,
        paidCents: 0,
        pendingCents: 5_500,
        refundedCents: 0,
        paymentsRequiringAction: 2,
      },
      closeEvaluation: {
        canClose: false,
        activeOrderCount: 1,
        paymentsRequiringAction: 2,
        openRequestCount: 0,
        message: 'Esta mesa ainda possui 1 pedido em andamento.',
      },
      requests: [],
      transferDestinations: [],
    };
    mocks.snapshot.mockResolvedValue({ success: true, data: billing });
    const bill = {
      ...buildTableBill({
        orders: [],
        splitSettledCents: 0,
        serviceFeeBasisPoints: 0,
        payments: [],
        people: 1,
      }),
      sessionId: 'session-04',
      version: 2,
      tableLabel: 'Mesa 04',
      mergedLabels: [],
      guestCount: 1,
      serviceFee: null,
      methods: ['PIX', 'CARD_IN_PERSON', 'CASH'],
      canReceive: true,
    } as unknown as TableBillDto;
    mocks.detail.mockResolvedValue({ success: true, data: { ...detail, bill } });
    mocks.complete.mockResolvedValue({ success: true, data: {} });
    mocks.receive.mockResolvedValue({
      success: true,
      data: { receivedCents: 3_500, orderCount: 1, settled: false },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <DiningRoomWorkspace
          storeId="store-a"
          authorizationScope="user:ATTENDANT"
          initialSnapshot={billing}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Receber conta de Mesa 04' }));
    fireEvent.click(await screen.findByRole('button', { name: /Marcar como servido/ }));
    await waitFor(() =>
      expect(mocks.complete).toHaveBeenCalledWith({
        orderId: 'order-a',
        expectedVersion: 3,
        expectedStoreId: 'store-a',
      }),
    );
    expect(screen.getByRole('link', { name: /Lançar pedido/ })).toHaveAttribute(
      'href',
      '/dashboard/pos?mesa=table-04',
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Receber o pedido #41' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mais uma pessoa' }));
    expect(screen.getByText(/2 × R\$\s17,50/)).toBeInTheDocument();

    const receive = screen.getByRole('button', { name: /^Receber R\$/ });
    await waitFor(() => expect(receive).toBeEnabled());
    fireEvent.click(receive);
    // Ninguém combinou a forma da mesa: sem escolher, não recebe.
    const confirm = await screen.findByRole('button', { name: 'Confirmar recebimento' });
    expect(confirm).toBeDisabled();
    expect(
      screen.getAllByRole('radio').every((radio) => !(radio as HTMLInputElement).checked),
    ).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Cartão' }));
    expect(screen.getByText(/Recebeu R\$\s35,00 em Cartão\?/)).toBeVisible();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(mocks.receive).toHaveBeenCalledWith('store-a', {
        sessionId: 'session-04',
        method: 'CARD_IN_PERSON',
        orders: [{ orderId: 'order-b', expectedVersion: 5 }],
      }),
    );
  });

  it('mostra o Pix confirmado sem esperar a mesa ser lida de novo', async () => {
    const billWith = (status: 'PENDING' | 'CONFIRMED'): TableBillDto => ({
      ...buildTableBill({
        orders: [{ id: 'order', status: 'DELIVERED', paymentStatus: 'PENDING', total: 3_000 }],
        splitSettledCents: 0,
        serviceFeeBasisPoints: 0,
        payments: [{ id: 'pix', personNumber: 1, method: 'PIX', amountCents: 3_000, status }],
        people: 1,
      }),
      sessionId: 'session-02',
      version: 2,
      tableLabel: 'Mesa 02',
      mergedLabels: [],
      guestCount: 1,
      itemCount: 1,
      serviceFee: null,
      methods: ['PIX'],
      pix: null,
      sentToCashier: true,
      canReceive: true,
      canConfirmPix: true,
      receiveBlockedReason: null,
      closeBlockedReason: null,
    });
    const detail: DiningSessionDetailDto = {
      sessionId: 'session-02',
      version: 2,
      status: 'OPEN',
      openedAt: '2026-08-20T17:30:00.000Z',
      closedAt: null,
      storeName: 'Loja teste',
      needsPresenceCheck: false,
      canLaunchOrder: true,
      isStale: false,
      table: { id: 'table-02', label: 'Mesa 02', isActive: true },
      mergedIntoLabel: null,
      bill: billWith('PENDING'),
      orders: [],
      financialSummary: {
        orderCount: 1,
        consideredOrderCount: 1,
        cancelledOrderCount: 0,
        totalConsideredCents: 3_000,
        paidCents: 0,
        pendingCents: 3_000,
        refundedCents: 0,
        paymentsRequiringAction: 1,
      },
      closeEvaluation: {
        canClose: false,
        activeOrderCount: 0,
        paymentsRequiringAction: 1,
        openRequestCount: 0,
        message: 'Falta o caixa confirmar.',
      },
      requests: [],
      transferDestinations: [],
    };
    mocks.snapshot.mockResolvedValue({ success: true, data: snapshot });
    // A segunda leitura nunca volta: só a resposta da confirmação pode mudar a tela.
    mocks.detail
      .mockReset()
      .mockResolvedValueOnce({ success: true, data: detail })
      .mockReturnValue(new Promise(() => {}));
    mocks.confirmPix.mockResolvedValue({ success: true, data: billWith('CONFIRMED') });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DiningRoomWorkspace
          storeId="store-a"
          authorizationScope="user:ATTENDANT"
          initialSnapshot={snapshot}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Abrir Mesa 02' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Confirmar Pix de/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar Pix' }));
    expect(await screen.findByText('Conta paga')).toBeInTheDocument();
  });
});
