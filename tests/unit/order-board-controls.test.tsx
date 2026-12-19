import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { OrderFilters } from '@/components/dashboard/order-filters';
import { OrderLaneLoadMoreButton } from '@/components/dashboard/order-lane-load-more-button';
import {
  OrdersEmptyState,
  OrdersLiveLine,
  OrdersQuickFilters,
  OrdersSoundNotice,
  OrdersStageTabs,
  OrdersViewSwitch,
} from '@/components/dashboard/orders-board-parts';

function MobileOrderFiltersHarness() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        id="orders-mobile-filter-trigger"
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="orders-mobile-filter-sheet"
        onClick={() => setOpen(true)}
      >
        Abrir filtros avançados
      </button>
      <OrderFilters
        filters={{
          localDate: '2026-07-31',
          statuses: ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'],
        }}
        localDate="2026-07-31"
        timeZone="America/Fortaleza"
        historyMode={false}
        mobileOpen={open}
        desktopOpen
        onMobileOpenChange={setOpen}
        onChange={vi.fn()}
      />
    </>
  );
}

describe('controles do board operacional', () => {
  const summary = {
    newCount: 1,
    preparingCount: 12,
    readyCount: 6,
    deliveryCount: 5,
    delayedCount: 3,
  };

  it('mostra "Ao vivo" com a contagem e troca por "atrasado" quando há pedido atrasado', () => {
    const { rerender } = render(<OrdersLiveLine activeCount={6} delayedCount={0} />);
    expect(screen.getByText('Ao vivo')).toBeInTheDocument();
    expect(screen.getByText(/6 em andamento/)).toBeInTheDocument();

    rerender(<OrdersLiveLine activeCount={6} delayedCount={2} />);
    expect(screen.queryByText('Ao vivo')).not.toBeInTheDocument();
    expect(screen.getByText('2 atrasados')).toBeInTheDocument();

    rerender(<OrdersLiveLine activeCount={1} delayedCount={1} />);
    expect(screen.getByText('1 atrasado')).toBeInTheDocument();
  });

  it('usa abas Novos, Preparo e Saída no celular e junta prontos com entregas', () => {
    const onChange = vi.fn();
    render(<OrdersStageTabs summary={summary} value="NEW" onChange={onChange} />);

    expect(screen.getByRole('tab', { name: /Novos/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Preparo/ })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByLabelText('11 pedidos')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Saída/ }));
    expect(onChange).toHaveBeenCalledWith('READY_AND_DELIVERY');
  });

  it('filtros rápidos usam os filtros do servidor e "Todos" limpa os dois', () => {
    const onChange = vi.fn((update: (filters: Record<string, unknown>) => unknown) =>
      update({ localDate: '2026-07-31', modality: 'DELIVERY', paymentStatus: 'PENDING' }),
    );
    render(
      <OrdersQuickFilters
        filters={{ localDate: '2026-07-31', modality: 'DELIVERY' }}
        totalCount={6}
        onChange={onChange as never}
      />,
    );

    expect(screen.getByRole('button', { name: 'Entrega' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Todos/ })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Retirada' }));
    expect(onChange.mock.results[0]?.value).toMatchObject({ modality: 'PICKUP' });
    fireEvent.click(screen.getByRole('button', { name: 'Pagamento pendente' }));
    expect(onChange.mock.results[1]?.value).toMatchObject({ paymentStatus: undefined });
    fireEvent.click(screen.getByRole('button', { name: /^Todos/ }));
    expect(onChange.mock.results[2]?.value).toMatchObject({
      modality: undefined,
      paymentStatus: undefined,
    });
  });

  it('agrupa pagamento, modalidade e atraso em filtros avançados', () => {
    const onChange = vi.fn();
    render(
      <OrderFilters
        filters={{
          localDate: '2026-07-31',
          statuses: ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'],
          delayedOnly: true,
        }}
        localDate="2026-07-31"
        timeZone="America/Fortaleza"
        historyMode={false}
        mobileOpen={false}
        desktopOpen
        onMobileOpenChange={vi.fn()}
        onChange={onChange}
      />,
    );

    expect(
      screen.getByRole('region', { name: 'Filtros da central de pedidos' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('switch', {
        name: 'Mostrar somente pedidos que precisam de atenção',
      }),
    );
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ delayedOnly: undefined }));
  });

  it('avisa que o som está desligado e liga com um toque', () => {
    const onEnable = vi.fn();
    render(<OrdersSoundNotice activating={false} onEnable={onEnable} />);

    expect(screen.getByText(/Som de novos pedidos desligado/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ativar' }));
    expect(onEnable).toHaveBeenCalledOnce();
  });

  it('sem pedidos: convida a testar o som e a ver o histórico', () => {
    const onTestSound = vi.fn();
    const onShowHistory = vi.fn();
    render(<OrdersEmptyState onTestSound={onTestSound} onShowHistory={onShowHistory} />);

    expect(screen.getByRole('heading', { name: 'Nenhum pedido agora' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Testar o som' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver histórico de hoje' }));
    expect(onTestSound).toHaveBeenCalledOnce();
    expect(onShowHistory).toHaveBeenCalledOnce();
  });

  it('abre e fecha o bottom sheet mobile restaurando o foco no gatilho', async () => {
    const { container } = render(<MobileOrderFiltersHarness />);
    const trigger = screen.getByRole('button', { name: 'Abrir filtros avançados' });

    fireEvent.click(trigger);

    expect(screen.getByRole('dialog', { name: 'Filtros avançados' })).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Pagamento', { selector: '#orders-mobile-filter-payment' })).toBe(
      document.activeElement,
    );
    expect(container.querySelectorAll('#orders-inline-filter-payment')).toHaveLength(1);
    expect(document.querySelectorAll('#orders-mobile-filter-payment')).toHaveLength(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Filtros avançados' })).not.toBeInTheDocument();
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
  });

  it('separa a operação do histórico sem misturar finalizados no kanban ativo', () => {
    const onChange = vi.fn();
    render(<OrdersViewSwitch historyMode={false} onChange={onChange} />);

    expect(screen.getByRole('tab', { name: 'Em andamento' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Histórico' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('oferece Mais pedidos no rodapé da coluna quando existe outra página', () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(
      <OrderLaneLoadMoreButton
        laneTitle="Novos pedidos"
        loadedCount={10}
        totalCount={36}
        isLoading={false}
        disabled={false}
        onLoadMore={onLoadMore}
      />,
    );

    const button = screen.getByRole('button', { name: 'Mais pedidos em Novos pedidos' });
    expect(button).toHaveTextContent('Mais pedidos · 10 de 36');
    fireEvent.click(button);
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    rerender(
      <OrderLaneLoadMoreButton
        laneTitle="Novos pedidos"
        loadedCount={10}
        totalCount={36}
        isLoading
        disabled
        onLoadMore={onLoadMore}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Carregando mais pedidos em Novos pedidos' }),
    ).toBeDisabled();
  });
});
