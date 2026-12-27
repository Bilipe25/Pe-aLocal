'use client';

import { useRef } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Search, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import type { OrderBoardFilters } from '@/types/order-query';

const MODALITIES = [
  { value: undefined, label: 'Todos' },
  { value: 'DELIVERY', label: 'Entrega' },
  { value: 'PICKUP', label: 'Retirada' },
  { value: 'DINE_IN', label: 'Salão' },
] as const;

const PAYMENTS = [
  { value: undefined, label: 'Todos' },
  { value: 'TO_COLLECT', label: 'A receber' },
  { value: 'CUSTOMER_REPORTED_PAID', label: 'Pix para conferir' },
  { value: 'PAID', label: 'Pago' },
] as const;

function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: T | undefined; label: string }>;
  value: string | undefined;
  onChange: (value: T | undefined) => void;
}) {
  return (
    <fieldset>
      <legend className="text-text-primary text-base font-bold">{label}</legend>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.label}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(option.value)}
              className={cn(
                'focus-visible:ring-brand-500 inline-flex h-11 items-center rounded-full border px-4 text-[0.9375rem] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none',
                selected
                  ? 'bg-garrafa-900 border-garrafa-900! text-white'
                  : 'border-border bg-surface text-text-primary hover:bg-surface-secondary',
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Filtros ligados, em palavras, para mostrar por que a lista está menor. */
export function describeActiveFilters(
  filters: OrderBoardFilters,
  search: string,
  historyMode: boolean,
) {
  return [
    search.trim() ? `“${search.trim()}”` : null,
    MODALITIES.find((option) => option.value && option.value === filters.modality)?.label,
    filters.paymentStatus
      ? (PAYMENTS.find((option) => option.value === filters.paymentStatus)?.label ??
        'Situação do pagamento')
      : null,
    !historyMode && filters.delayedOnly ? 'Só atrasados' : null,
  ].filter((text): text is string => Boolean(text));
}

/** Celular e tablet: busca e filtros numa folha só, com o resultado no botão. */
export function OrdersSearchSheet({
  open,
  onOpenChange,
  search,
  onSearchChange,
  filters,
  historyMode,
  resultCount,
  onChange,
  onClear,
  onShowResults,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  search: string;
  onSearchChange: (value: string) => void;
  filters: OrderBoardFilters;
  historyMode: boolean;
  /** `null` enquanto o servidor ainda não respondeu ao filtro atual. */
  resultCount: number | null;
  onChange: (patch: Partial<OrderBoardFilters>) => void;
  onClear: () => void;
  onShowResults: () => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const active = describeActiveFilters(filters, search, historyMode).length > 0;
  const resultLabel =
    resultCount === null
      ? 'Buscando…'
      : resultCount === 0
        ? 'Nenhum pedido encontrado'
        : `Ver ${resultCount} ${resultCount === 1 ? 'pedido' : 'pedidos'}`;

  function showResults() {
    onShowResults();
    onOpenChange(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-backdrop fixed inset-0 z-40 bg-[rgb(20_18_15/0.5)]" />
        <Dialog.Content
          ref={contentRef}
          id="orders-search-sheet"
          tabIndex={-1}
          aria-describedby={undefined}
          className="panel-motion panel-motion-sheet bg-surface text-text-primary fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[90dvh] w-full max-w-xl flex-col rounded-t-3xl shadow-lg focus:outline-none sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-2xl"
          onOpenAutoFocus={(event) => {
            // Focar o campo abriria o teclado por cima dos filtros.
            event.preventDefault();
            contentRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById('orders-search-trigger')?.focus({ preventScroll: true });
          }}
        >
          <form
            role="search"
            aria-label="Buscar e filtrar pedidos"
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              inputRef.current?.blur();
              if (resultCount) showResults();
            }}
          >
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pt-2 pb-4 sm:pt-4">
              <div>
                <span
                  className="bg-border-hover mx-auto block h-1 w-10 rounded-full sm:hidden"
                  aria-hidden="true"
                />
                <div className="mt-2 flex items-center justify-between gap-3">
                  <Dialog.Title className="text-xl font-bold">Buscar e filtrar</Dialog.Title>
                  <Dialog.Close asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="bg-surface-tertiary size-11 rounded-full"
                      aria-label="Fechar busca"
                    >
                      <X className="size-5!" aria-hidden="true" />
                    </Button>
                  </Dialog.Close>
                </div>
                <div className="relative mt-3">
                  <Search
                    className="text-text-secondary pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    ref={inputRef}
                    type="search"
                    inputMode="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={80}
                    value={search}
                    onChange={(event) => onSearchChange(event.target.value)}
                    placeholder="Número, nome ou telefone"
                    aria-label="Buscar pedidos"
                    className="border-border bg-surface placeholder:text-text-secondary focus-visible:ring-brand-500 h-[3.25rem] w-full rounded-xl border pr-12 pl-11 text-base focus-visible:ring-2 focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
                  />
                  {search ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute top-1/2 right-1 size-11 -translate-y-1/2"
                      aria-label="Limpar busca"
                      onClick={() => {
                        onSearchChange('');
                        inputRef.current?.focus();
                      }}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              </div>

              <Chips
                label="Tipo"
                options={MODALITIES}
                value={filters.modality}
                onChange={(modality) => onChange({ modality })}
              />
              <Chips
                label="Pagamento"
                options={PAYMENTS}
                value={filters.paymentStatus}
                onChange={(paymentStatus) => onChange({ paymentStatus })}
              />

              {historyMode ? null : (
                <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-base font-bold">
                  Só atrasados
                  <Switch
                    checked={Boolean(filters.delayedOnly)}
                    onCheckedChange={(checked) => onChange({ delayedOnly: checked || undefined })}
                    aria-label="Mostrar só pedidos atrasados"
                  />
                </label>
              )}
            </div>

            <footer className="border-border flex gap-2.5 border-t px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
              <Button
                type="button"
                variant="outline"
                className="h-12 rounded-xl px-5 text-base font-bold"
                disabled={!active}
                onClick={onClear}
              >
                Limpar
              </Button>
              <Button
                type="button"
                className="bg-garrafa-900 hover:bg-garrafa-800 h-12 min-w-0 flex-1 rounded-xl text-base font-bold text-white"
                disabled={!resultCount}
                aria-busy={resultCount === null}
                onClick={showResults}
              >
                {resultLabel}
              </Button>
            </footer>
          </form>
          <p className="sr-only" role="status">
            {resultLabel}
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
