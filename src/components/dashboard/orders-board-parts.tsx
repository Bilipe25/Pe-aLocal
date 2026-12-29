'use client';

import Link from 'next/link';
import {
  Archive,
  BellOff,
  Clock,
  History,
  LayoutGrid,
  PackageCheck,
  Search,
  Volume2,
  WifiOff,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import type {
  OrderBoardFilterCountsDTO,
  OrderBoardFilters,
  OrderBoardLaneKey,
  OrderBoardSummaryDTO,
} from '@/types/order-query';
import { cn } from '@/lib/utils';

export type ActiveOrderBoardLaneKey = Exclude<OrderBoardLaneKey, 'FINISHED'>;

export function orderCountLabel(count: number) {
  return `${count} ${count === 1 ? 'pedido' : 'pedidos'}`;
}

/** "1 atrasado · 5 em andamento". O tempo real só aparece quando falha. */
export function OrdersLiveLine({
  activeCount,
  delayedCount,
  historyLabel,
}: {
  activeCount: number;
  delayedCount: number;
  /** No histórico a linha descreve a lista, não a operação ao vivo. */
  historyLabel?: string;
}) {
  if (historyLabel) {
    return <p className="text-text-secondary mt-1 text-sm">{historyLabel}</p>;
  }
  return (
    <p className="text-text-secondary mt-1 text-sm">
      {delayedCount > 0 ? (
        <>
          <span className="text-error font-semibold">
            {delayedCount} {delayedCount === 1 ? 'atrasado' : 'atrasados'}
          </span>{' '}
          ·{' '}
        </>
      ) : null}
      {activeCount} em andamento
    </p>
  );
}

/** Tablet e computador: controle "Em andamento | Histórico". */
export function OrdersViewSwitch({
  historyMode,
  onChange,
}: {
  historyMode: boolean;
  onChange: (historyMode: boolean) => void;
}) {
  const tabs = [
    { history: false, label: 'Em andamento', icon: LayoutGrid },
    { history: true, label: 'Histórico', icon: History },
  ];
  return (
    <div
      role="tablist"
      aria-label="Visualização dos pedidos"
      className="bg-surface-tertiary inline-flex rounded-xl p-1"
    >
      {tabs.map(({ history, label, icon: Icon }) => {
        const selected = historyMode === history;
        return (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(history)}
            className={cn(
              'focus-visible:ring-brand-500 inline-flex h-11 items-center gap-2 rounded-[0.625rem] px-4 text-[0.9375rem] transition-colors focus-visible:ring-2 focus-visible:outline-none',
              selected
                ? 'bg-surface text-text-primary font-bold shadow-sm'
                : 'text-text-secondary hover:text-text-primary font-semibold',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Celular: botão "Histórico" no canto do título (volta para "Em andamento" dentro dele). */
export function OrdersHistoryButton({
  historyMode,
  onChange,
}: {
  historyMode: boolean;
  onChange: (historyMode: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!historyMode)}
      className="border-border bg-surface text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center gap-2 rounded-xl border px-3.5 text-[0.9375rem] font-semibold focus-visible:ring-2 focus-visible:outline-none max-[359px]:px-2.5 max-[359px]:text-sm md:hidden"
    >
      <History className="size-[1.125rem] max-[359px]:hidden" aria-hidden="true" />
      {historyMode ? 'Em andamento' : 'Histórico'}
    </button>
  );
}

const STAGE_TABS: Array<{
  key: ActiveOrderBoardLaneKey;
  label: string;
  count: (summary: OrderBoardSummaryDTO) => number;
}> = [
  { key: 'NEW', label: 'Novos', count: (summary) => summary.newCount },
  { key: 'PREPARATION', label: 'Preparo', count: (summary) => summary.preparingCount },
  {
    key: 'READY_AND_DELIVERY',
    label: 'Saída',
    count: (summary) => summary.readyCount + summary.deliveryCount,
  },
];

/** Celular: Novos / Preparo / Saída, uma etapa por vez. */
export function OrdersStageTabs({
  summary,
  value,
  onChange,
}: {
  summary: OrderBoardSummaryDTO;
  value: ActiveOrderBoardLaneKey;
  onChange: (lane: ActiveOrderBoardLaneKey) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Etapa visível do quadro"
      className="bg-surface-tertiary grid grid-cols-3 gap-1 rounded-2xl p-1 md:hidden"
    >
      {STAGE_TABS.map((stage) => {
        const selected = value === stage.key;
        const count = stage.count(summary);
        return (
          <button
            key={stage.key}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`orders-lane-section-${stage.key}`}
            onClick={() => onChange(stage.key)}
            className={cn(
              'focus-visible:ring-brand-500 flex h-12 items-center justify-center gap-2 rounded-xl text-base transition-colors focus-visible:ring-2 focus-visible:outline-none',
              selected
                ? 'bg-surface text-text-primary font-bold shadow-sm'
                : 'text-text-secondary font-semibold',
            )}
          >
            {stage.label}
            <span
              aria-label={orderCountLabel(count)}
              className={cn(
                'inline-flex min-w-6 items-center justify-center rounded-full px-1.5 text-[0.8125rem] leading-6 font-bold tabular-nums',
                stage.key === 'NEW' && count > 0
                  ? 'bg-brand-600 text-white'
                  : 'text-text-primary bg-[rgb(28_25_21/0.1)]',
              )}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Faixa amarela com um botão: só aparece quando algo pede atenção. */
function OrdersNotice({
  icon: Icon,
  action,
  disabled,
  onAction,
  children,
  className,
}: {
  icon: typeof BellOff;
  action: string;
  disabled: boolean;
  onAction: () => void;
  children: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        'bg-mostarda-light flex min-h-[3.25rem] items-center gap-3 rounded-xl py-1 pr-1.5 pl-3.5 text-[#6b4a07]',
        className,
      )}
    >
      <Icon className="size-5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-[0.9375rem] leading-snug font-medium">{children}</p>
      <Button
        type="button"
        variant="ghost"
        onClick={onAction}
        disabled={disabled}
        className="h-11 shrink-0 rounded-[0.625rem] px-3.5 font-bold text-[#6b4a07] hover:bg-[rgb(107_74_7/0.1)] hover:text-[#6b4a07]"
      >
        {action}
      </Button>
    </div>
  );
}

/** Celular e tablet: o som está desligado. Com o som ligado não há faixa. */
export function OrdersSoundNotice({
  activating,
  onEnable,
}: {
  activating: boolean;
  onEnable: () => void;
}) {
  return (
    <OrdersNotice
      icon={BellOff}
      action={activating ? 'Ativando…' : 'Ativar'}
      disabled={activating}
      onAction={onEnable}
      className="xl:hidden"
    >
      Som desligado
    </OrdersNotice>
  );
}

/** Tempo real só aparece quando há problema. */
export function OrdersConnectionNotice({
  refreshing,
  onRefresh,
}: {
  refreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <OrdersNotice
      icon={WifiOff}
      // Presa abaixo do topo: vale também para quem está no meio da lista.
      className="sticky top-[var(--orders-notice-top)] z-[25] shadow-sm"
      action={refreshing ? 'Atualizando…' : 'Atualizar'}
      disabled={refreshing}
      onAction={onRefresh}
    >
      Sem conexão
    </OrdersNotice>
  );
}

/** Celular e tablet: lupa que abre "Buscar e filtrar", marcada com filtro ligado. */
export function OrdersSearchButton({
  active,
  open,
  onOpen,
}: {
  active: boolean;
  open: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      id="orders-search-trigger"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls="orders-search-sheet"
      aria-label={active ? 'Buscar e filtrar, filtro ligado' : 'Buscar e filtrar'}
      onClick={onOpen}
      className={cn(
        'focus-visible:ring-brand-500 relative inline-flex size-11 shrink-0 items-center justify-center rounded-xl border focus-visible:ring-2 focus-visible:outline-none xl:hidden',
        active
          ? 'border-garrafa-900! bg-garrafa-900 text-white'
          : 'border-border bg-surface text-text-primary hover:bg-surface-secondary',
      )}
    >
      <Search className="size-5" aria-hidden="true" />
      {active ? (
        <span
          className="border-surface-secondary bg-brand-600 absolute -top-1 -right-1 size-3.5 rounded-full border-2"
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}

/** Celular e tablet: o que está filtrado e como limpar, sem abrir a folha. */
export function OrdersActiveFilters({
  descriptions,
  onClear,
}: {
  descriptions: string[];
  onClear: () => void;
}) {
  return (
    <div className="flex items-center gap-2 xl:hidden">
      <p className="text-text-secondary min-w-0 flex-1 truncate text-sm">
        Mostrando <strong className="text-text-primary">{descriptions.join(' · ')}</strong>
      </p>
      <Button
        type="button"
        variant="ghost"
        onClick={onClear}
        className="text-brand-700 h-11 shrink-0 px-3 font-bold"
      >
        Limpar
      </Button>
    </div>
  );
}

/** Os antigos em uma linha: no fim da lista ou, no computador, ao lado dos filtros. */
export function OrdersStaleLine({ total, inline = false }: { total: number; inline?: boolean }) {
  if (inline) {
    return (
      <Link
        href="/dashboard/orders/antigos"
        aria-label={`Revisar ${total} ${total === 1 ? 'pedido antigo' : 'pedidos antigos'}`}
        className="text-text-primary hover:bg-surface-tertiary focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-[0.9375rem] font-semibold focus-visible:ring-2 focus-visible:outline-none"
      >
        <Archive className="size-[1.125rem]" aria-hidden="true" />
        {total} {total === 1 ? 'antigo' : 'antigos'}
        <span className="text-brand-700 font-bold">Revisar</span>
      </Link>
    );
  }
  return (
    <Link
      href="/dashboard/orders/antigos"
      className="border-border bg-surface text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-14 w-full items-center gap-3 rounded-[0.875rem] border px-4 text-left text-[0.9375rem] focus-visible:ring-2 focus-visible:outline-none xl:hidden"
    >
      <Archive className="text-text-secondary size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 font-semibold">
        {total} {total === 1 ? 'pedido antigo' : 'pedidos antigos'}
      </span>
      <span className="text-brand-700 font-bold">Revisar</span>
    </Link>
  );
}

type QuickFilterKey = 'all' | 'DELIVERY' | 'PICKUP' | 'payment';

/** Computador: filtros rápidos que usam os mesmos filtros avançados do servidor. */
export function OrdersQuickFilters({
  filters,
  counts,
  onChange,
}: {
  filters: OrderBoardFilters;
  counts?: OrderBoardFilterCountsDTO;
  onChange: (update: (current: OrderBoardFilters) => OrderBoardFilters) => void;
}) {
  const pendingPayment = filters.paymentStatus === 'TO_COLLECT';
  const active: Record<QuickFilterKey, boolean> = {
    all: !filters.modality && !filters.paymentStatus,
    DELIVERY: filters.modality === 'DELIVERY',
    PICKUP: filters.modality === 'PICKUP',
    payment: pendingPayment,
  };
  const chips: Array<{ key: QuickFilterKey; label: string; count?: number; apply: () => void }> = [
    {
      key: 'all',
      label: 'Todos',
      count: counts?.all,
      apply: () =>
        onChange((current) => ({ ...current, modality: undefined, paymentStatus: undefined })),
    },
    {
      key: 'DELIVERY',
      label: 'Entrega',
      count: counts?.delivery,
      apply: () =>
        onChange((current) => ({
          ...current,
          modality: current.modality === 'DELIVERY' ? undefined : 'DELIVERY',
        })),
    },
    {
      key: 'PICKUP',
      label: 'Retirada',
      count: counts?.pickup,
      apply: () =>
        onChange((current) => ({
          ...current,
          modality: current.modality === 'PICKUP' ? undefined : 'PICKUP',
        })),
    },
    {
      key: 'payment',
      label: 'A receber',
      count: counts?.toCollect,
      apply: () =>
        onChange((current) => ({
          ...current,
          paymentStatus: current.paymentStatus === 'TO_COLLECT' ? undefined : 'TO_COLLECT',
        })),
    },
  ];
  return (
    <div role="group" aria-label="Filtros rápidos" className="flex flex-wrap items-center gap-2">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          aria-pressed={active[chip.key]}
          onClick={chip.apply}
          className={cn(
            'focus-visible:ring-brand-500 inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-[0.9375rem] transition-colors focus-visible:ring-2 focus-visible:outline-none',
            active[chip.key]
              ? 'bg-surface-inverse border-transparent! font-bold text-white'
              : 'border-border bg-surface text-text-primary hover:bg-surface-secondary font-semibold',
          )}
        >
          {chip.label}
          {chip.count === undefined ? null : <span className="tabular-nums">{chip.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Nenhum pedido em andamento. */
export function OrdersEmptyState({
  storeOpen = true,
  onTestSound,
  onShowHistory,
}: {
  storeOpen?: boolean;
  onTestSound: () => void;
  onShowHistory: () => void;
}) {
  return (
    <div className="flex flex-col items-center px-4 py-14 text-center">
      <span className="bg-success-light text-success flex size-16 items-center justify-center rounded-2xl">
        <PackageCheck className="size-8" aria-hidden="true" />
      </span>
      <h2 className="font-display text-text-primary mt-5 text-[1.625rem] leading-8 font-semibold">
        Nenhum pedido agora
      </h2>
      <p className="text-text-secondary mt-2 max-w-sm text-[0.9375rem] leading-relaxed">
        {storeOpen ? 'A loja está aberta. ' : ''}Quando chegar um pedido, ele aparece aqui na hora,
        com som.
      </p>
      <div className="mt-6 flex w-full max-w-xs flex-col gap-2">
        <Button type="button" onClick={onTestSound} className="h-12 rounded-xl font-bold">
          <Volume2 aria-hidden="true" /> Testar o som
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={onShowHistory}
          className="h-12 rounded-xl font-semibold"
        >
          <Clock aria-hidden="true" /> Ver histórico de hoje
        </Button>
      </div>
    </div>
  );
}
