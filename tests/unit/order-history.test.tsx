import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  historyDayLabel,
  historyPaymentLabel,
  historySummaryLine,
  OrderHistoryDay,
  OrderHistoryList,
  OrderHistoryStatusFilter,
  shiftLocalDate,
} from '@/components/dashboard/order-history';
import { staleOrderAge, staleOrderStage } from '@/components/dashboard/stale-order-list';
import type { OrderQueueItemDTO } from '@/types/order-query';

const order = (patch: Partial<OrderQueueItemDTO>) =>
  ({
    id: 'a',
    orderNumber: 81,
    customerDisplayName: 'Gabriel Felipe',
    modality: 'DELIVERY',
    paymentMethod: 'PIX',
    paymentStatus: 'PAID',
    status: 'DELIVERED',
    total: 5000,
    statusChangedAt: '2026-12-27T12:31:00.000Z',
    ...patch,
  }) as OrderQueueItemDTO;

describe('histórico de pedidos', () => {
  it('anda pelos dias, inclusive na virada do mês e do ano', () => {
    expect(shiftLocalDate('2027-01-01', -1)).toBe('2026-12-31');
    expect(shiftLocalDate('2028-02-28', 1)).toBe('2028-02-29');
    expect(historyDayLabel('2026-12-27', '2026-12-27')).toBe('Hoje, 27 de dez');
    expect(historyDayLabel('2026-12-26', '2026-12-27')).toBe('Ontem, 26 de dez');
    expect(historyDayLabel('2025-12-27', '2026-12-27')).toMatch(/27 de dez de 2025$/);
  });

  it('não passa de hoje e ignora data futura do calendário', () => {
    const onChange = vi.fn();
    render(<OrderHistoryDay value="2026-12-27" today="2026-12-27" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Dia seguinte' })).toBeDisabled();
    const calendar = screen.getByLabelText('Escolher o dia do histórico');
    fireEvent.change(calendar, { target: { value: '2027-01-03' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(calendar, { target: { value: '2026-12-20' } });
    expect(onChange).toHaveBeenCalledWith('2026-12-20');
    fireEvent.click(screen.getByRole('button', { name: 'Dia anterior' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-12-26');
  });

  it('mostra a soma só para quem pode ver', () => {
    const summary = { completed: 3, cancelled: 1, completedTotal: 13790 };
    expect(historySummaryLine(summary).replace(/\s/g, ' ')).toBe(
      '3 concluídos · R$ 137,90 · 1 cancelado',
    );
    expect(historySummaryLine({ ...summary, completedTotal: null })).toBe(
      '3 concluídos · 1 cancelado',
    );
  });

  it('filtra por situação com a contagem do dia', () => {
    const onChange = vi.fn();
    render(
      <OrderHistoryStatusFilter
        statuses={['CANCELLED']}
        summary={{ completed: 3, cancelled: 1, completedTotal: null }}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('button', { name: 'Todos 4' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: 'Cancelados 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Concluídos 3' }));
    expect(onChange).toHaveBeenCalledWith(['DELIVERED']);
  });

  it('risca só o cancelado e abre o pedido uma vez', () => {
    const onSelect = vi.fn();
    render(
      <OrderHistoryList
        orders={[order({}), order({ id: 'b', orderNumber: 78, status: 'CANCELLED', total: 4400 })]}
        timeZone="America/Fortaleza"
        selectedOrderId={null}
        filtered={false}
        onSelect={onSelect}
      />,
    );
    const [, done, cancelled] = within(screen.getByRole('table')).getAllByRole('row');
    expect(done).toHaveTextContent('09:31');
    expect(done.querySelector('s')).toBeNull();
    expect(cancelled.querySelector('s')).toHaveTextContent('44,00');
    fireEvent.click(within(done).getByRole('button', { name: 'Abrir pedido 81' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('avisa quando o pagamento foge do esperado', () => {
    expect(historyPaymentLabel(order({}))).toBe('Pix');
    expect(historyPaymentLabel(order({ paymentStatus: 'REFUNDED' }))).toBe('Pix · devolvido');
    expect(historyPaymentLabel(order({ status: 'CANCELLED' }))).toBe('Pix · pago');
    expect(historyPaymentLabel(order({ status: 'CANCELLED', paymentStatus: 'CANCELLED' }))).toBe(
      'Pix',
    );
  });
});

describe('linhas dos pedidos antigos', () => {
  it('diz o que falta e há quantos dias', () => {
    const stage = (status: OrderQueueItemDTO['status'], paymentStatus = 'PENDING') =>
      staleOrderStage(order({ status, paymentStatus: paymentStatus as 'PENDING' }));
    expect(stage('PENDING')).toBe('Novo');
    expect(stage('OUT_FOR_DELIVERY')).toBe('Falta receber');
    expect(stage('OUT_FOR_DELIVERY', 'PAID')).toBe('Saiu para entrega');
    expect(stage('READY', 'CUSTOMER_REPORTED_PAID')).toBe('Pix para conferir');
    const now = Date.parse('2026-12-27T12:00:00Z');
    expect(staleOrderAge({ createdAt: '2026-12-26T11:00:00Z' }, now)).toBe('1 dia');
    expect(
      staleOrderAge(
        { createdAt: '2026-12-01T12:00:00Z', scheduledFor: '2026-12-22T12:00:00Z' },
        now,
      ),
    ).toBe('5 dias');
  });
});
