import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OrderCard, type OrderCardData } from '@/components/dashboard/order-card';

const order: OrderCardData = {
  id: 'order-1',
  orderNumber: 1042,
  customerDisplayName: 'Mariana Souza',
  modality: 'DELIVERY',
  diningTableLabel: null,
  paymentMethod: 'PIX',
  paymentStatus: 'PAID',
  status: 'PENDING',
  total: 6890,
  itemCount: 4,
  createdAt: '2026-07-31T12:00:00.000Z',
  statusChangedAt: '2026-07-31T12:00:00.000Z',
  stageStartedAt: '2026-07-31T12:00:00.000Z',
  stageElapsedMinutes: 17,
  stageLabel: 'Recebido',
  stageAlerts: [],
  nextActionLabel: 'Aceitar pedido',
  version: 1,
  hasCustomerNotes: false,
  hasOperationalAlert: false,
  itemPreview: [
    { id: 'item-1', productName: 'Brasa Burger', quantity: 1, notes: 'Sem cebola' },
    { id: 'item-2', productName: 'Batata rústica', quantity: 1, notes: null },
    { id: 'item-3', productName: 'Coca-Cola', quantity: 1, notes: null },
    { id: 'item-4', productName: 'Sobremesa', quantity: 1, notes: null },
  ],
  promisedFulfillmentMinAt: '2026-07-31T12:30:00.000Z',
  promisedFulfillmentMaxAt: '2026-07-31T12:45:00.000Z',
};

describe('OrderCard operacional', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-31T12:17:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('mantém o card sem controles aninhados e abre os detalhes por um trigger separado', () => {
    const onClick = vi.fn();
    render(
      <OrderCard
        order={order}
        onClick={onClick}
        footer={<button type="button">Aceitar pedido</button>}
      />,
    );

    expect(screen.getByRole('article')).toBeInTheDocument();
    expect(screen.getByText('Sem cebola')).toBeInTheDocument();

    const detailTrigger = screen.getByRole('button', { name: 'Abrir pedido 1042' });
    expect(detailTrigger).toHaveAttribute('data-order-trigger', 'order-1');
    expect(detailTrigger).toHaveAttribute('aria-controls', 'order-details-panel');
    fireEvent.click(detailTrigger);
    expect(onClick).toHaveBeenCalledOnce();

    // O botão cobre o cartão inteiro: tocar em qualquer parte abre o pedido.
    expect(detailTrigger).toHaveClass('absolute', 'inset-0');
  });

  it('mostra até três itens com adicionais e resume o resto', () => {
    const itemPreview = order.itemPreview!.map((item, index) =>
      index === 0 ? { ...item, options: ['Cheddar extra', 'Bacon'] } : item,
    );
    const { rerender } = render(<OrderCard order={{ ...order, itemPreview }} onClick={vi.fn()} />);
    const list = screen.getByRole('list', { name: 'Prévia dos itens' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('+ Cheddar extra, Bacon')).toBeInTheDocument();
    expect(screen.getByText('Coca-Cola')).toBeInTheDocument();
    expect(screen.queryByText('Sobremesa')).not.toBeInTheDocument();
    expect(screen.getByText('mais 1 item')).toBeInTheDocument();

    rerender(<OrderCard order={{ ...order, itemCount: 12 }} onClick={vi.fn()} />);
    expect(screen.getByText('mais 9 itens')).toBeInTheDocument();
    rerender(<OrderCard order={{ ...order, itemCount: 3 }} onClick={vi.fn()} />);
    expect(screen.queryByText(/^mais/)).not.toBeInTheDocument();
  });

  it('resume a quantidade quando a prévia de produtos não está disponível', () => {
    render(
      <OrderCard order={{ ...order, itemCount: 1, itemPreview: undefined }} onClick={vi.fn()} />,
    );
    expect(screen.getByText('1 item')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Prévia dos itens' })).not.toBeInTheDocument();
  });

  it('mostra as observações do cliente, mesmo de item fora da prévia', () => {
    const customerNotes = ['Tocar o interfone', 'Sobremesa: Sem calda', 'Três', 'Quatro'];
    render(<OrderCard order={{ ...order, customerNotes }} onClick={vi.fn()} />);
    expect(screen.getByText('Tocar o interfone')).toBeInTheDocument();
    expect(screen.getByText('Sobremesa: Sem calda')).toBeInTheDocument();
    expect(screen.queryByText('Quatro')).not.toBeInTheDocument();
    expect(screen.getByText('mais 1 observação')).toBeInTheDocument();
  });

  it('tem uma linha de tempo só, sem segundos, que anda sozinha', () => {
    const { container } = render(
      <OrderCard
        order={{ ...order, stageStartedAt: '2026-07-31T12:14:30.000Z' }}
        onClick={vi.fn()}
      />,
    );
    const line = () => container.querySelectorAll('[data-order-time]');
    expect(line()).toHaveLength(1);
    expect(screen.getByText('Esperando há 2 min')).toBeInTheDocument();
    expect(line()[0]).toHaveAttribute('data-order-time', 'neutral');
    act(() => vi.advanceTimersByTime(2 * 60_000));
    // Destaque por demora no aceite, sem virar atraso.
    expect(screen.getByText('Esperando há 4 min')).toBeInTheDocument();
    expect(line()[0]).toHaveAttribute('data-order-time', 'waiting');
  });

  it('só fica atrasado depois do fim da previsão, em qualquer etapa', () => {
    render(
      <OrderCard
        order={{ ...order, status: 'READY', promisedFulfillmentMaxAt: '2026-07-31T12:10:00.000Z' }}
        timeZone="UTC"
        onClick={vi.fn()}
      />,
    );
    expect(screen.getByText('Atrasado 7 min · era até 12:10')).toHaveClass('text-error');
  });

  it('mostra o pagamento uma vez e chama para conferir o Pix avisado', () => {
    const { rerender } = render(
      <OrderCard
        order={{ ...order, paymentMethod: 'CASH', paymentStatus: 'PENDING', change: 700 }}
        onClick={vi.fn()}
      />,
    );
    expect(screen.getAllByText(/Dinheiro/)).toHaveLength(1);
    expect(screen.getByText(/troco de R\$\s7,00/)).toBeInTheDocument();
    expect(screen.queryByText('Conferir')).not.toBeInTheDocument();
    rerender(
      <OrderCard order={{ ...order, paymentStatus: 'CUSTOMER_REPORTED_PAID' }} onClick={vi.fn()} />,
    );
    expect(screen.getByText('Pix para conferir')).toBeInTheDocument();
    expect(screen.getByText('Conferir')).toBeInTheDocument();
  });

  it('deixa nomes longos quebrarem em duas linhas', () => {
    const customerDisplayName = 'Mariana de Souza Albuquerque dos Santos';
    render(<OrderCard order={{ ...order, customerDisplayName }} onClick={vi.fn()} />);
    expect(screen.getByText(customerDisplayName)).toHaveClass('line-clamp-2', 'break-words');
  });
});
