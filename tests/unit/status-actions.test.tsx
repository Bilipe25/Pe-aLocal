import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  OrderFooterActions,
  OrderPaymentActions,
  useOrderActions,
} from '@/components/dashboard/status-actions';
import { ReceiptMethodsProvider } from '@/components/dashboard/receive-dialog';
import { orderQueryKeys } from '@/hooks/use-orders';
import type { OrderDetailsDTO } from '@/types/order-query';

const mocks = vi.hoisted(() => ({
  accept: vi.fn(),
  cancel: vi.fn(),
  complete: vi.fn(),
  confirmPayment: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('@/features/orders/admin-actions', () => ({
  acceptOrderAction: mocks.accept,
  cancelOrderAction: mocks.cancel,
  completeOrderAction: mocks.complete,
  confirmPaymentAction: mocks.confirmPayment,
  dispatchOrderAction: vi.fn(),
  markOrderReadyAction: vi.fn(),
  startOrderPreparationAction: vi.fn(),
  markPaymentFailedAction: vi.fn(),
  refundPaymentAction: vi.fn(),
  retryFailedPaymentAction: vi.fn(),
  undoLastOrderTransitionAction: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: {
    error: mocks.toastError,
    success: mocks.toastSuccess,
    warning: vi.fn(),
  },
}));

const order = {
  id: '00000000-0000-0000-0000-000000000001',
  orderNumber: 1042,
  version: 4,
  modality: 'PICKUP',
  payment: { method: 'CASH', status: 'PENDING', amount: null },
  totals: { subtotal: 1_000, discount: 0, deliveryFee: 0, total: 1_000 },
  allowedActions: {
    accept: true,
    startPreparation: false,
    markReady: false,
    dispatch: false,
    complete: false,
    cancel: false,
    confirmPayment: false,
    markPaymentFailed: false,
    retryPayment: false,
    refundPayment: false,
  },
} as OrderDetailsDTO;

const none = { ...order.allowedActions, accept: false };
const ok = { success: true, data: { version: 5, notificationPending: false } };

function Harness({
  order: current,
  courierRecorded,
  ...callbacks
}: {
  order: OrderDetailsDTO;
  courierRecorded?: boolean;
  onOrderChanged?: (orderId: string) => void;
  onDone?: () => void;
}) {
  const actions = useOrderActions({ order: current, storeId: 'store-a', ...callbacks });
  return (
    <>
      <OrderPaymentActions order={current} actions={actions} />
      <OrderFooterActions order={current} actions={actions} courierRecorded={courierRecorded} />
      {actions.canCancelFromMenu ? <button onClick={actions.openCancel}>Menu</button> : null}
      {actions.dialogs}
    </>
  );
}

function renderActions(patch: Partial<OrderDetailsDTO> = {}, courierRecorded = false) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const onOrderChanged = vi.fn();
  const onDone = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <ReceiptMethodsProvider
        value={{
          PICKUP: ['PIX', 'CARD_IN_PERSON', 'CASH'],
          DELIVERY: ['CASH'],
          DINE_IN: ['PIX', 'CASH'],
        }}
      >
        <Harness
          order={{ ...order, ...patch } as OrderDetailsDTO}
          courierRecorded={courierRecorded}
          onOrderChanged={onOrderChanged}
          onDone={onDone}
        />
      </ReceiptMethodsProvider>
    </QueryClientProvider>,
  );
  return { invalidate, onOrderChanged, onDone };
}

const names = () => screen.queryAllByRole('button').map((button) => button.textContent);

describe('ações do pedido aberto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const mock of [mocks.accept, mocks.cancel, mocks.complete, mocks.confirmPayment]) {
      mock.mockResolvedValue(ok);
    }
  });

  it('invalida o board, informa o pedido alterado e avisa que terminou', async () => {
    const { invalidate, onOrderChanged, onDone } = renderActions();

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar pedido' }));

    await waitFor(() => expect(onOrderChanged).toHaveBeenCalledWith(order.id));
    expect(onDone).toHaveBeenCalledOnce();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: orderQueryKeys.boardStore('store-a') });
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it('mostra que está enviando e não aceita duas vezes', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mocks.accept.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderActions();
    fireEvent.click(screen.getByRole('button', { name: 'Aceitar pedido' }));
    const sending = await screen.findByRole('button', { name: 'Enviando…' });
    expect(sending).toBeDisabled();
    fireEvent.click(sending);
    expect(mocks.accept).toHaveBeenCalledOnce();
    finish(ok);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Aceitar pedido' })).toBeEnabled(),
    );
  });

  it('recusa o pedido novo no rodapé, com motivo e a versão do pedido', async () => {
    renderActions({ allowedActions: { ...order.allowedActions, cancel: true } });
    expect(names()).toEqual(['Recusar', 'Aceitar pedido']);

    fireEvent.click(screen.getByRole('button', { name: 'Recusar' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Recusar o pedido #1042?' }));
    // Sem motivo não dá para recusar.
    expect(dialog.getByRole('button', { name: 'Recusar pedido' })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Motivo'), { target: { value: 'PRODUCT_UNAVAILABLE' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Recusar pedido' }));

    await waitFor(() =>
      expect(mocks.cancel).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: order.id,
          expectedVersion: 4,
          reasonCode: 'PRODUCT_UNAVAILABLE',
        }),
      ),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Pedido recusado.');
  });

  it('sem permissão de cancelar, o pedido novo só mostra Aceitar', () => {
    renderActions();
    expect(names()).toEqual(['Aceitar pedido']);
  });

  it('depois do aceite, cancelar sai do rodapé e fica no menu', async () => {
    renderActions({
      status: 'PREPARING',
      allowedActions: { ...none, markReady: true, cancel: true },
    });
    expect(names()).toEqual(['Marcar pronto', 'Menu']);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(
      await screen.findByRole('dialog', { name: 'Cancelar o pedido #1042?' }),
    ).toBeInTheDocument();
  });

  it('confere o Pix na parte de pagamento sem fechar o detalhe', async () => {
    const { invalidate, onOrderChanged, onDone } = renderActions({
      payment: { ...order.payment, method: 'PIX' },
      allowedActions: { ...none, confirmPayment: true },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Conferir' }));
    const dialog = await screen.findByRole('dialog');
    // O diálogo diz quanto e como, para não confirmar o pedido errado.
    expect(within(dialog).getByText(/^Confirmar R\$\s[\d.,]+ recebidos via Pix\?$/)).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: /^Confirmar R\$/ }));

    await waitFor(() => expect(mocks.confirmPayment).toHaveBeenCalledOnce());
    expect(onOrderChanged).toHaveBeenCalledWith(order.id);
    expect(onDone).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: orderQueryKeys.boardStore('store-a') });
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Pagamento confirmado.');
  });

  it('avisa do Pix sem impedir o despacho nem pôr o pagamento no rodapé', () => {
    renderActions({
      status: 'READY',
      modality: 'DELIVERY',
      payment: { ...order.payment, method: 'PIX' },
      allowedActions: { ...none, dispatch: true, confirmPayment: true },
    });

    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.getByText('O Pix deste pedido ainda não foi confirmado.')).toBeInTheDocument();
    expect(footer.getAllByRole('button')).toHaveLength(1);
    expect(footer.getByRole('button', { name: 'Saiu para entrega' })).toHaveClass('bg-garrafa-900');
  });

  it('com o Pix por conferir na última etapa, explica o que falta', () => {
    renderActions({
      status: 'READY',
      payment: { ...order.payment, method: 'PIX' },
      allowedActions: { ...none, confirmPayment: true },
    });
    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.getByText(/Confira o Pix/)).toBeInTheDocument();
    expect(footer.queryByRole('button')).toBeNull();
  });

  it('dinheiro na retirada: pergunta se recebeu e registra uma vez só', async () => {
    renderActions({
      status: 'READY',
      allowedActions: { ...none, complete: true, confirmPayment: true },
    });
    expect(names()).toEqual(['Cliente retirou']);
    fireEvent.click(screen.getByRole('button', { name: 'Cliente retirou' }));
    const dialog = within(await screen.findByRole('dialog', { name: /Recebeu R\$\s10,00\?/ }));
    fireEvent.click(dialog.getByRole('button', { name: 'Sim, recebi' }));
    await waitFor(() => expect(mocks.complete).toHaveBeenCalledOnce());
    expect(mocks.confirmPayment).not.toHaveBeenCalled();
  });

  it('retirada combinada em dinheiro e paga no cartão: vai a forma escolhida', async () => {
    renderActions({ status: 'READY', allowedActions: { ...none, complete: true } });
    const open = () => fireEvent.click(screen.getAllByRole('button').at(-1)!);
    open();
    expect(screen.getByRole('radio', { name: 'Dinheiro' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
    expect(screen.getByText(/no Pix\. Confirme só depois/)).toBeVisible();
    fireEvent.click(screen.getByRole('radio', { name: 'Cartão' }));
    // Fechar e abrir volta para a forma combinada.
    fireEvent.click(screen.getByRole('button', { name: 'Ainda não' }));
    open();
    expect(screen.getByRole('radio', { name: 'Dinheiro' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Cartão' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sim, recebi' }));
    await waitFor(() =>
      expect(mocks.complete).toHaveBeenCalledWith({
        orderId: order.id,
        expectedVersion: 4,
        method: 'CARD_IN_PERSON',
      }),
    );
  });

  it('na mesa, receber por Pedidos exige escolher a forma', async () => {
    renderActions({
      modality: 'DINE_IN',
      status: 'DELIVERED',
      allowedActions: { ...none, confirmPayment: true },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar recebimento' }));
    const confirm = screen.getByRole('button', { name: /^Confirmar R\$/ });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Pix' }));
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(mocks.confirmPayment).toHaveBeenCalledWith(expect.objectContaining({ method: 'PIX' })),
    );
  });

  it('na mesa, servir não pergunta do pagamento, que tem botão próprio', async () => {
    renderActions({
      status: 'READY',
      modality: 'DINE_IN',
      allowedActions: { ...none, complete: true, confirmPayment: true },
    });
    expect(names()).toEqual(['Registrar recebimento', 'Marcar como servido']);
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como servido' }));
    expect(
      await screen.findByRole('dialog', { name: 'Pedido #1042 foi servido?' }),
    ).toBeInTheDocument();
  });

  it('quando o entregador já registrou, a loja não cobra de novo', () => {
    renderActions(
      {
        status: 'OUT_FOR_DELIVERY',
        modality: 'DELIVERY',
        courier: { id: 'ana', name: 'Ana Souza' },
        allowedActions: { ...none, complete: true },
      } as Partial<OrderDetailsDTO>,
      true,
    );
    expect(screen.getByText(/Ana já registrou esta entrega/)).toBeInTheDocument();
    expect(names()).toEqual([]);
  });
});
