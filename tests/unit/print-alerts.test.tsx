import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ query: vi.fn(), printOrder: vi.fn() }));
vi.mock('@/features/orders/query-client', () => ({ runOrderQuery: mocks.query }));
vi.mock('@/features/printing/print-order', () => ({ printOrder: mocks.printOrder }));

import { PrintAlerts } from '@/features/printing/print-alerts';

const item = { orderId: 'order-1', orderNumber: 7, copies: ['KITCHEN'], reason: 'NOT_PRINTED' };

function open(data: unknown) {
  mocks.query.mockResolvedValue({ success: true, data });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PrintAlerts storeId="store-1" />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.resetAllMocks());

it('lista a comanda que não saiu e deixa imprimir ou dispensar', async () => {
  open({ enabled: true, stationProblem: { name: 'Caixa' }, items: [item] });
  expect(await screen.findByText(/computador “Caixa”/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Imprimir pedido 7' }));
  await waitFor(() => expect(mocks.printOrder).toHaveBeenCalledWith('order-1', ['KITCHEN']));
  const dismiss = screen.getByRole('button', { name: 'Dispensar aviso do pedido 7' });
  await waitFor(() => expect(dismiss).toBeEnabled());
  fireEvent.click(dismiss);
  await waitFor(() =>
    expect(mocks.query).toHaveBeenCalledWith('printDismiss', {
      orderId: 'order-1',
      copies: ['KITCHEN'],
    }),
  );
});

it('não aparece quando está tudo certo', async () => {
  open({ enabled: true, stationProblem: null, items: [] });
  await waitFor(() => expect(mocks.query).toHaveBeenCalled());
  expect(screen.queryByRole('region')).toBeNull();
});
