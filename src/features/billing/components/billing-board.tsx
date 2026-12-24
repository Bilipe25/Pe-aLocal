import { AlertTriangle, Search } from 'lucide-react';
import Link from 'next/link';

import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  BILLING_FILTERS,
  formatBillingDay,
  storeBillingStatusLabel,
  type BillingFilter,
} from '@/domain/billing/store-billing-status';
import { STATUS_BADGE } from '@/features/billing/components/store-billing-panel';
import { cn, formatCurrency } from '@/lib/utils';
import type { BillingBoard as Board } from '@/server/services/admin-billing.service';

export function billingHref(input: {
  filter: BillingFilter;
  query: string;
  page?: number;
  storeId?: string;
}) {
  const params = new URLSearchParams();
  if (input.filter !== 'all') params.set('filter', input.filter);
  if (input.query) params.set('q', input.query);
  if (input.page && input.page > 1) params.set('page', String(input.page));
  if (input.storeId) params.set('store', input.storeId);
  const query = params.toString();
  return query ? `/admin/billing?${query}` : '/admin/billing';
}

function invoices(count: number) {
  return `${count} ${count === 1 ? 'fatura' : 'faturas'}`;
}

function joinWithAnd(items: string[]) {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
}

export function MissingSetupNotice({ missing }: { missing: string[] }) {
  if (missing.length === 0) return null;
  return (
    <div className="bg-warning-light text-warning mb-5 flex flex-col gap-3 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <p className="text-sm">
          <strong className="block">Falta configurar a cobrança</strong>
          <span className="text-text-primary">
            Falta preencher {joinWithAnd(missing)}. Sem isso, a fatura não é gerada.
          </span>
        </p>
      </div>
      <Link href="/admin/settings" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
        Abrir configurações
      </Link>
    </div>
  );
}

export function BillingTotals({ totals }: { totals: Board['totals'] }) {
  const cards = [
    {
      label: 'Recebido no mês',
      value: formatCurrency(totals.received.cents),
      note: invoices(totals.received.count),
      className: 'text-success',
    },
    {
      label: 'A receber',
      value: formatCurrency(totals.receivable.cents),
      note: invoices(totals.receivable.count),
      className: 'text-text-primary',
    },
    {
      label: 'Atrasado',
      value: formatCurrency(totals.overdue.cents),
      note: invoices(totals.overdue.count),
      className: totals.overdue.count > 0 ? 'text-error' : 'text-text-primary',
    },
    {
      label: 'Testes acabando',
      value: `${totals.trialsEnding} ${totals.trialsEnding === 1 ? 'loja' : 'lojas'}`,
      note: 'nos próximos 5 dias',
      className: 'text-text-primary',
    },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {cards.map((card) => (
        <div key={card.label} className="bg-surface shadow-card min-w-0 rounded-xl p-4">
          <dt className="text-text-secondary text-sm">{card.label}</dt>
          <dd>
            <span
              className={cn(
                'block text-xl font-semibold tracking-[-0.02em] sm:text-2xl',
                card.className,
              )}
            >
              {card.value}
            </span>
            <span className="text-text-muted text-xs">{card.note}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function BillingList({
  board,
  filter,
  query,
  selectedId,
}: {
  board: Board;
  filter: BillingFilter;
  query: string;
  selectedId?: string;
}) {
  return (
    <div className="mt-5 space-y-3">
      <nav aria-label="Filtrar lojas" className="-mx-4 overflow-x-auto px-4 py-1 sm:mx-0 sm:px-1">
        <ul className="flex w-max gap-2">
          {(Object.keys(BILLING_FILTERS) as BillingFilter[]).map((key) => (
            <li key={key}>
              <Link
                href={billingHref({ filter: key, query })}
                aria-current={key === filter ? 'page' : undefined}
                className={cn(
                  'focus-visible:ring-brand-600 flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none pointer-coarse:h-11',
                  key === filter
                    ? 'bg-tinta text-white'
                    : 'bg-surface text-text-primary shadow-card hover:bg-surface-tertiary',
                )}
              >
                {BILLING_FILTERS[key].label}
                {key !== 'all' && board.counts[key] > 0 ? (
                  <span className="tabular-nums">{board.counts[key]}</span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <form action="/admin/billing" className="flex gap-2">
        {filter !== 'all' ? <input type="hidden" name="filter" value={filter} /> : null}
        <Input
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Buscar loja"
          aria-label="Buscar loja"
        />
        <Button type="submit" variant="outline" size="icon" aria-label="Buscar">
          <Search aria-hidden="true" />
        </Button>
      </form>

      {board.rows.length === 0 ? (
        <EmptyState
          title="Nenhuma loja aqui"
          description={
            query ? 'Nenhuma loja com esse nome neste filtro.' : 'Nenhuma loja nesta situação.'
          }
        />
      ) : (
        <ul className="bg-surface shadow-card divide-border divide-y overflow-hidden rounded-xl">
          {board.rows.map((row) => (
            <li key={row.id}>
              <Link
                href={billingHref({ filter, query, page: board.page, storeId: row.id })}
                aria-current={row.id === selectedId ? 'true' : undefined}
                className={cn(
                  'focus-visible:ring-brand-600 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3.5 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset sm:grid-cols-[minmax(0,1fr)_9.5rem_9rem_5.5rem] sm:px-5',
                  row.id === selectedId ? 'bg-brand-50' : 'hover:bg-surface-secondary',
                )}
              >
                <span className="text-text-primary truncate text-sm font-semibold">{row.name}</span>
                <div className="justify-self-end sm:justify-self-start">
                  <Badge variant={STATUS_BADGE[row.status.kind]}>
                    {storeBillingStatusLabel(row.status)}
                  </Badge>
                </div>
                <span className="text-text-secondary text-sm">
                  {row.status.day
                    ? `${row.status.kind === 'TRIAL' ? 'Teste até ' : ''}${formatBillingDay(row.status.day, board.today)}`
                    : 'Sem cobrança'}
                </span>
                <span className="text-text-primary justify-self-end text-sm font-semibold">
                  {row.amountCents === null ? '' : formatCurrency(row.amountCents)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {board.pageCount > 1 ? (
        <nav aria-label="Páginas" className="flex items-center justify-between gap-3 text-sm">
          {board.page > 1 ? (
            <Link
              href={billingHref({ filter, query, page: board.page - 1 })}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              Anterior
            </Link>
          ) : (
            <span />
          )}
          <span className="text-text-secondary">
            Página {board.page} de {board.pageCount}
          </span>
          {board.page < board.pageCount ? (
            <Link
              href={billingHref({ filter, query, page: board.page + 1 })}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              Próxima
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
