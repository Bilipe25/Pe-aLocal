import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ runOrderQuery: vi.fn(), printThermal: vi.fn(), error: vi.fn() }));
vi.mock('@/features/orders/query-client', () => ({ runOrderQuery: mocks.runOrderQuery }));
vi.mock('@/features/printing/thermal-print', () => ({ printThermal: mocks.printThermal }));
vi.mock('sonner', () => ({ toast: { error: mocks.error } }));

import { OrderCardMenu } from '@/components/dashboard/order-card-menu';

function openMenu(modality: 'DELIVERY' | 'PICKUP', canCancel = true) {
  render(
    <OrderCardMenu
      orderId="order-1"
      orderNumber={42}
      modality={modality}
      canCancel={canCancel}
      onOpen={vi.fn()}
    />,
  );
  fireEvent.keyDown(screen.getByRole('button'), { key: 'Enter' });
}

describe('Imprimir no menu do pedido', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.printThermal.mockResolvedValue(undefined);
    mocks.runOrderQuery.mockResolvedValue({
      success: true,
      data: { ticket: { orderNumber: 42, delivery: { total: 1000 } }, reprints: ['KITCHEN'] },
    });
  });

  it('imprime as duas vias da entrega', async () => {
    openMenu('DELIVERY');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Imprimir as duas vias' }));
    await waitFor(() => expect(mocks.printThermal).toHaveBeenCalledOnce());
    expect(mocks.runOrderQuery).toHaveBeenCalledWith('printManual', {
      orderId: 'order-1',
      copies: ['KITCHEN', 'COURIER'],
    });
    const sheets = mocks.printThermal.mock.calls[0][0];
    expect(sheets.map((sheet: { props: unknown }) => sheet.props)).toMatchObject([
      { reprint: true },
      { reprint: false },
    ]);
  });

  it('não oferece via do entregador na retirada nem cancelamento em pedido encerrado', async () => {
    openMenu('PICKUP', false);
    expect(await screen.findByRole('menuitem', { name: 'Imprimir comanda' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /entregador/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Cancelar/ })).toBeNull();
  });

  it('avisa quando não consegue buscar o pedido, sem imprimir', async () => {
    mocks.runOrderQuery.mockResolvedValue({ success: false, error: { message: 'Sessão expirou' } });
    openMenu('PICKUP');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Imprimir comanda' }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalledOnce());
    expect(mocks.printThermal).not.toHaveBeenCalled();
  });
});
