import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { StaleOrdersPage } from '@/components/dashboard/stale-orders-page';
import type { OrderBoardItemDTO, StaleOrdersDTO } from '@/types/order-query';

const mocks = vi.hoisted(() => ({ complete: vi.fn(), data: { current: null as unknown } }));

vi.mock('@/features/deliveries/components/cash-holder', () => ({
  useCashHolder: () => ({ complete: mocks.complete, dialog: null }),
}));
vi.mock('@/hooks/use-order-realtime', () => ({ useOrderRealtime: () => 'connected' }));
vi.mock('@/hooks/use-orders', () => ({
  useStaleOrders: () => ({
    data: mocks.data.current,
    dataUpdatedAt: Date.parse('2026-12-27T12:00:00Z'),
  }),
}));

const order = (orderNumber: number, patch: Partial<OrderBoardItemDTO> = {}) =>
  ({
    id: `order-${orderNumber}`,
    orderNumber,
    customerDisplayName: `Cliente ${orderNumber}`,
    status: 'OUT_FOR_DELIVERY',
    paymentStatus: 'PAID',
    total: 2800,
    version: 3,
    createdAt: '2026-12-18T12:00:00Z',
    nextActionLabel: 'Foi entregue',
    ...patch,
  }) as OrderBoardItemDTO;

function show(data: StaleOrdersDTO) {
  mocks.data.current = data;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StaleOrdersPage storeId="store" authorizationScope="scope" timeZone="America/Fortaleza" />
    </QueryClientProvider>,
  );
}

describe('página de pedidos antigos', () => {
  beforeEach(() => mocks.complete.mockReset().mockResolvedValue({ success: true, data: {} }));

  it('conclui só os já pagos, depois de confirmar a lista deles', async () => {
    show({
      ready: [order(43), order(44)],
      readyTotal: 2,
      pending: [order(47, { paymentStatus: 'PENDING' })],
      pendingTotal: 1,
    });
    expect(screen.getByText('2 saíram para entrega e já estão pagos')).toBeInTheDocument();
    expect(screen.getByText('1 precisa de você')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Concluir 2' }));
    const dialog = screen.getByRole('dialog', { name: 'Concluir 2 pedidos?' });
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(2);
    expect(within(dialog).queryByText(/Cliente 47/)).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Concluir 2' }));
    await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(2));
    expect(mocks.complete.mock.calls.map(([input]) => input)).toEqual([
      { orderId: 'order-43', expectedVersion: 3 },
      { orderId: 'order-44', expectedVersion: 3 },
    ]);
  });

  it('não oferece "Concluir" a quem não pode concluir pedidos', () => {
    show({
      ready: [order(43, { nextActionLabel: null })],
      readyTotal: 1,
      pending: [],
      pendingTotal: 0,
    });
    expect(screen.queryByRole('button', { name: /Concluir/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver' })).toBeInTheDocument();
  });

  it('avisa quando não há nada antigo', () => {
    show({ ready: [], readyTotal: 0, pending: [], pendingTotal: 0 });
    expect(screen.getByText('Nenhum pedido antigo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para Pedidos' })).toHaveAttribute(
      'href',
      '/dashboard/orders',
    );
  });
});
