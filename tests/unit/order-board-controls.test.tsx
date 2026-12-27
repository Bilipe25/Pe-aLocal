import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { OrderFilters } from '@/components/dashboard/order-filters';
import { OrderLaneLoadMoreButton } from '@/components/dashboard/order-lane-load-more-button';
import {
  OrdersActiveFilters,
  OrdersConnectionNotice,
  OrdersEmptyState,
  OrdersLiveLine,
  OrdersQuickFilters,
  OrdersSearchButton,
  OrdersSoundNotice,
  OrdersStageTabs,
  OrdersStaleLine,
  OrdersViewSwitch,
} from '@/components/dashboard/orders-board-parts';
import {
  describeActiveFilters,
  OrdersSearchSheet,
} from '@/components/dashboard/orders-search-sheet';
import type { OrderBoardFilters } from '@/types/order-query';

function SearchSheetHarness({ resultCount = 4 }: { resultCount?: number | null }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<OrderBoardFilters>({ localDate: '2026-07-31' });
  const active = describeActiveFilters(filters, search, false);
  const clear = () => {
    setSearch('');
    setFilters({ localDate: '2026-07-31' });
  };

  return (
    <>
      <OrdersSearchButton active={active.length > 0} open={open} onOpen={() => setOpen(true)} />
      {active.length > 0 ? <OrdersActiveFilters descriptions={active} onClear={clear} /> : null}
      <OrdersSearchSheet
        open={open}
        onOpenChange={setOpen}
        search={search}
        onSearchChange={setSearch}
        filters={filters}
        historyMode={false}
        resultCount={resultCount}
        onChange={(patch) => setFilters((current) => ({ ...current, ...patch }))}
        onClear={clear}
        onShowResults={vi.fn()}
      />
    </>
  );
}

describe('controles do board operacional', () => {
  beforeAll(() => {
    // O interruptor mede o próprio tamanho; o jsdom não tem esse observador.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  const summary = {
    newCount: 1,
    preparingCount: 12,
    readyCount: 6,
    deliveryCount: 5,
    delayedCount: 3,
  };

  it('mostra a contagem e os atrasados, sem falar de tempo real', () => {
    const { container, rerender } = render(<OrdersLiveLine activeCount={6} delayedCount={0} />);
    expect(container).toHaveTextContent(/^6 em andamento$/);

    rerender(<OrdersLiveLine activeCount={6} delayedCount={2} />);
    expect(container).toHaveTextContent('2 atrasados · 6 em andamento');

    rerender(<OrdersLiveLine activeCount={1} delayedCount={1} />);
    expect(container).toHaveTextContent('1 atrasado · 1 em andamento');
  });

  it('sem conexão oferece Atualizar', () => {
    const onRefresh = vi.fn();
    render(<OrdersConnectionNotice refreshing={false} onRefresh={onRefresh} />);
    expect(screen.getByText('Sem conexão')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(onRefresh).toHaveBeenCalledOnce();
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

  it('no computador, os antigos cabem ao lado dos filtros', () => {
    render(<OrdersStaleLine inline total={25} />);
    const link = screen.getByRole('link', { name: 'Revisar 25 pedidos antigos' });
    expect(link).toHaveTextContent('25 antigos');
    expect(link).toHaveAttribute('href', '/dashboard/orders/antigos');
  });

  it('filtros rápidos usam os filtros do servidor e "Todos" limpa os dois', () => {
    const onChange = vi.fn((update: (filters: Record<string, unknown>) => unknown) =>
      update({ localDate: '2026-07-31', modality: 'DELIVERY', paymentStatus: 'TO_COLLECT' }),
    );
    render(
      <OrdersQuickFilters
        filters={{ localDate: '2026-07-31', modality: 'DELIVERY' }}
        counts={{ all: 6, delivery: 4, pickup: 1, toCollect: 3 }}
        onChange={onChange as never}
      />,
    );

    expect(screen.getByRole('button', { name: /^Entrega\s*4$/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: /^Todos\s*6$/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    fireEvent.click(screen.getByRole('button', { name: /^Retirada\s*1$/ }));
    expect(onChange.mock.results[0]?.value).toMatchObject({ modality: 'PICKUP' });
    fireEvent.click(screen.getByRole('button', { name: /^A receber\s*3$/ }));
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
        timeZone="America/Fortaleza"
        historyMode={false}
        open
        onChange={onChange}
      />,
    );

    expect(
      screen.getByRole('region', { name: 'Filtros da central de pedidos' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('switch', {
        name: 'Mostrar somente pedidos atrasados',
      }),
    );
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ delayedOnly: undefined }));
  });

  it('avisa que o som está desligado e liga com um toque', () => {
    const onEnable = vi.fn();
    render(<OrdersSoundNotice activating={false} onEnable={onEnable} />);

    expect(screen.getByText('Som desligado')).toBeInTheDocument();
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

  it('busca e filtra na mesma folha, marca a lupa e devolve o foco a ela', async () => {
    render(<SearchSheetHarness />);
    const trigger = screen.getByRole('button', { name: 'Buscar e filtrar' });
    fireEvent.click(trigger);

    const sheet = within(screen.getByRole('dialog', { name: 'Buscar e filtrar' }));
    fireEvent.change(sheet.getByRole('searchbox', { name: 'Buscar pedidos' }), {
      target: { value: 'Ana' },
    });
    fireEvent.click(sheet.getByRole('button', { name: 'Entrega' }));
    fireEvent.click(sheet.getByRole('button', { name: 'A receber' }));
    expect(sheet.getByRole('button', { name: 'A receber' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(sheet.getByRole('button', { name: 'Ver 4 pedidos' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAccessibleName('Buscar e filtrar, filtro ligado');
    expect(screen.getByText('“Ana” · Entrega · A receber')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(trigger).toHaveAccessibleName('Buscar e filtrar');
  });

  it('não deixa ver resultado enquanto busca nem quando não achou', () => {
    const { rerender } = render(<SearchSheetHarness resultCount={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Buscar e filtrar' }));
    expect(screen.getByRole('button', { name: 'Buscando…' })).toBeDisabled();
    rerender(<SearchSheetHarness resultCount={0} />);
    expect(screen.getByRole('button', { name: 'Nenhum pedido encontrado' })).toBeDisabled();
    rerender(<SearchSheetHarness resultCount={1} />);
    expect(screen.getByRole('button', { name: 'Ver 1 pedido' })).toBeEnabled();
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
