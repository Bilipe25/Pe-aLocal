import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DiningRoomWorkspace } from '@/features/dining-room/dining-room-workspace';
import type { DiningRoomSnapshotDto, DiningSessionDetailDto } from '@/types/dining-room';

const mocks = vi.hoisted(() => ({ close: vi.fn(), detail: vi.fn(), snapshot: vi.fn() }));

vi.mock('@/features/dining-room/actions', () => ({
  closeDiningSessionAction: mocks.close,
  getDiningRoomSnapshotAction: mocks.snapshot,
  getDiningSessionDetailAction: mocks.detail,
  resolveDiningServiceRequestAction: vi.fn(),
  transferDiningSessionAction: vi.fn(),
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
      openRequest: null,
    },
  ],
};

describe('visão operacional do salão', () => {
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
      isStale: true,
      table: { id: 'table-02', label: 'Mesa 02', isActive: true },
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
    await waitFor(() =>
      expect(mocks.close).toHaveBeenCalledWith('store-a', {
        sessionId: 'session-02',
        expectedVersion: 2,
        staleReason: 'Esqueceram de fechar',
      }),
    );
  });
});
