'use client';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { ORDER_ACTIVE_STATUSES } from '@/features/orders/query-constants';
import type { OrderBoardFilters } from '@/types/order-query';
import { cn } from '@/lib/utils';

export function initialOrderBoardFilters(localDate: string): OrderBoardFilters {
  return { localDate, statuses: [...ORDER_ACTIVE_STATUSES] };
}

interface OrderFiltersProps {
  filters: OrderBoardFilters;
  timeZone: string;
  historyMode: boolean;
  /** O botão que abre fica no cabeçalho do quadro. */
  open: boolean;
  onChange: (filters: OrderBoardFilters) => void;
}

export function getAdvancedFilterCount(filters: OrderBoardFilters, historyMode: boolean) {
  return [filters.paymentStatus, filters.modality, !historyMode && filters.delayedOnly].filter(
    Boolean,
  ).length;
}

interface OrderFilterFieldsProps {
  idPrefix: string;
  filters: OrderBoardFilters;
  historyMode: boolean;
  filterCount: number;
  onUpdate: (patch: Partial<OrderBoardFilters>) => void;
  onClear: () => void;
  className: string;
}

function OrderFilterFields({
  idPrefix,
  filters,
  historyMode,
  filterCount,
  onUpdate,
  onClear,
  className,
}: OrderFilterFieldsProps) {
  const paymentId = `${idPrefix}-payment`;
  const modalityId = `${idPrefix}-modality`;

  return (
    <div className={className}>
      <div className="min-w-40 flex-1 sm:max-w-52">
        <label htmlFor={paymentId} className="text-text-secondary mb-1 block text-xs font-medium">
          Pagamento
        </label>
        <select
          id={paymentId}
          value={filters.paymentStatus ?? ''}
          onChange={(event) =>
            onUpdate({
              paymentStatus: event.target.value
                ? (event.target.value as OrderBoardFilters['paymentStatus'])
                : undefined,
            })
          }
          className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 min-h-11 w-full rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <option value="">Todos</option>
          <option value="TO_COLLECT">A receber</option>
          <option value="PENDING">Pendente</option>
          <option value="CUSTOMER_REPORTED_PAID">Informado pelo cliente</option>
          <option value="PAID">Pago</option>
          <option value="FAILED">Falhou</option>
          <option value="REFUNDED">Reembolsado</option>
          <option value="CANCELLED">Cancelado</option>
        </select>
      </div>

      <div className="min-w-40 flex-1 sm:max-w-48">
        <label htmlFor={modalityId} className="text-text-secondary mb-1 block text-xs font-medium">
          Recebimento
        </label>
        <select
          id={modalityId}
          value={filters.modality ?? ''}
          onChange={(event) =>
            onUpdate({
              modality: event.target.value
                ? (event.target.value as OrderBoardFilters['modality'])
                : undefined,
            })
          }
          className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 min-h-11 w-full rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <option value="">Todos</option>
          <option value="DELIVERY">Entrega</option>
          <option value="PICKUP">Retirada</option>
          <option value="DINE_IN">Salão</option>
        </select>
      </div>

      {historyMode ? null : (
        <label className="text-text-primary flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium sm:self-end">
          <Switch
            checked={Boolean(filters.delayedOnly)}
            onCheckedChange={(checked) => onUpdate({ delayedOnly: checked || undefined })}
            aria-label="Mostrar somente pedidos atrasados"
          />
          <span>Somente atrasados</span>
        </label>
      )}

      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onClear}
        disabled={filterCount === 0}
        className={cn('text-text-secondary sm:self-end', filterCount === 0 && 'opacity-60')}
      >
        Limpar filtros
      </Button>
    </div>
  );
}

/** Computador: filtros avançados. No celular e no tablet é a folha `OrdersSearchSheet`. */
export function OrderFilters({
  filters,
  timeZone,
  historyMode,
  open,
  onChange,
}: OrderFiltersProps) {
  const filterCount = getAdvancedFilterCount(filters, historyMode);

  function update(patch: Partial<OrderBoardFilters>) {
    onChange({ ...filters, ...patch });
  }

  function clearFilters() {
    onChange({
      localDate: filters.localDate,
      statuses: historyMode ? filters.statuses : [...ORDER_ACTIVE_STATUSES],
    });
  }

  if (!open) return null;

  return (
    <section
      aria-label="Filtros da central de pedidos"
      className="border-border bg-surface hidden rounded-[0.875rem] border p-3.5 xl:block"
    >
      <OrderFilterFields
        idPrefix="orders-inline-filter"
        filters={filters}
        historyMode={historyMode}
        filterCount={filterCount}
        onUpdate={update}
        onClear={clearFilters}
        className="flex flex-wrap items-end gap-3"
      />
      <p className="sr-only">Datas e métricas usam o fuso {timeZone}.</p>
    </section>
  );
}
