'use client';

import { BellOff, Clock, History, PackageCheck, Volume2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type {
  OrderBoardFilters,
  OrderBoardLaneKey,
  OrderBoardSummaryDTO,
} from '@/types/order-query';
import { cn } from '@/lib/utils';

export type ActiveOrderBoardLaneKey = Exclude<OrderBoardLaneKey, 'FINISHED'>;

export function orderCountLabel(count: number) {
  return `${count} ${count === 1 ? 'pedido' : 'pedidos'}`;
}

/** "● Ao vivo · 6 em andamento", ou "N atrasado" quando há pedido passando do tempo. */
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
    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
      {delayedCount > 0 ? (
        <span className="text-error inline-flex items-center gap-1.5 font-semibold">
          <span className="bg-error size-2 rounded-full" aria-hidden="true" />
          {delayedCount} {delayedCount === 1 ? 'atrasado' : 'atrasados'}
        </span>
      ) : (
        <span className="text-success inline-flex items-center gap-1.5 font-semibold">
          <span className="orders-live-dot bg-success size-2 rounded-full" aria-hidden="true" />
          Ao vivo
        </span>
      )}
      <span className="text-text-secondary">
        · {activeCount} em andamento
        {delayedCount === 0 ? (
          <span className="text-success hidden font-semibold xl:inline"> · nenhum atrasado</span>
        ) : null}
      </span>
    </p>
  );
}

/** Computador: controle "Em andamento | Histórico". */
export function OrdersViewSwitch({
  historyMode,
  onChange,
}: {
  historyMode: boolean;
  onChange: (historyMode: boolean) => void;
}) {
  const tabs = [
    { history: false, label: 'Em andamento', icon: null },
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
            {Icon ? <Icon className="size-4" aria-hidden="true" /> : null}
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
      className="border-border bg-surface text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center gap-2 rounded-xl border px-3.5 text-[0.9375rem] font-semibold focus-visible:ring-2 focus-visible:outline-none xl:hidden"
    >
      <History className="size-[1.125rem]" aria-hidden="true" />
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
      className="bg-surface-tertiary grid grid-cols-3 gap-1 rounded-2xl p-1 xl:hidden"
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
                stage.key === 'NEW' && count > 0 ? 'bg-brand-600 text-white' : '',
                !(stage.key === 'NEW' && count > 0) && 'text-text-secondary',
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

/** Celular: avisa que o som está desligado e liga com um toque. */
export function OrdersSoundNotice({
  activating,
  onEnable,
}: {
  activating: boolean;
  onEnable: () => void;
}) {
  return (
    <div
      role="status"
      className="bg-info-light text-info flex min-h-[3.25rem] items-center gap-3 rounded-xl px-3.5 py-2 xl:hidden"
    >
      <BellOff className="size-5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-[0.9375rem] leading-snug font-medium">
        Som de novos pedidos desligado neste celular
      </p>
      <Button
        type="button"
        variant="outline"
        onClick={onEnable}
        disabled={activating}
        className="bg-surface text-info h-10 shrink-0 rounded-[0.625rem] px-4 font-bold"
      >
        {activating ? 'Ativando…' : 'Ativar'}
      </Button>
    </div>
  );
}

type QuickFilterKey = 'all' | 'DELIVERY' | 'PICKUP' | 'payment';

/** Computador: filtros rápidos que usam os mesmos filtros avançados do servidor. */
export function OrdersQuickFilters({
  filters,
  totalCount,
  onChange,
}: {
  filters: OrderBoardFilters;
  totalCount: number;
  onChange: (update: (current: OrderBoardFilters) => OrderBoardFilters) => void;
}) {
  const pendingPayment = filters.paymentStatus === 'PENDING';
  const active: Record<QuickFilterKey, boolean> = {
    all: !filters.modality && !filters.paymentStatus,
    DELIVERY: filters.modality === 'DELIVERY',
    PICKUP: filters.modality === 'PICKUP',
    payment: pendingPayment,
  };
  const chips: Array<{ key: QuickFilterKey; label: string; apply: () => void }> = [
    {
      key: 'all',
      label: 'Todos',
      apply: () =>
        onChange((current) => ({ ...current, modality: undefined, paymentStatus: undefined })),
    },
    {
      key: 'DELIVERY',
      label: 'Entrega',
      apply: () =>
        onChange((current) => ({
          ...current,
          modality: current.modality === 'DELIVERY' ? undefined : 'DELIVERY',
        })),
    },
    {
      key: 'PICKUP',
      label: 'Retirada',
      apply: () =>
        onChange((current) => ({
          ...current,
          modality: current.modality === 'PICKUP' ? undefined : 'PICKUP',
        })),
    },
    {
      key: 'payment',
      label: 'Pagamento pendente',
      apply: () =>
        onChange((current) => ({
          ...current,
          paymentStatus: current.paymentStatus === 'PENDING' ? undefined : 'PENDING',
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
            'focus-visible:ring-brand-500 inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[0.9375rem] transition-colors focus-visible:ring-2 focus-visible:outline-none',
            active[chip.key]
              ? 'bg-surface-inverse border-transparent! font-bold text-white'
              : 'border-border bg-surface text-text-primary hover:bg-surface-secondary font-semibold',
          )}
        >
          {chip.label}
          {chip.key === 'all' && active.all ? (
            <span className="text-[0.9375rem] font-semibold tabular-nums opacity-80">
              {totalCount}
            </span>
          ) : null}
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
