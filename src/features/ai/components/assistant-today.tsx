import Link from 'next/link';
import { BarChart3, ClipboardList, Gift, UtensilsCrossed } from 'lucide-react';

import { formatCurrency } from '@/lib/utils';
import type { DailyOrderMetricsDTO } from '@/types/order-query';

export interface AssistantShortcuts {
  orders: boolean;
  reports: boolean;
  catalog: boolean;
  offers: boolean;
}

/**
 * Coluna ao lado do chat: os números de hoje (sem gastar IA) e atalhos para
 * as telas que as respostas costumam indicar.
 */
export function AssistantToday({
  metrics,
  shortcuts,
}: {
  metrics: DailyOrderMetricsDTO | null;
  shortcuts: AssistantShortcuts;
}) {
  const values = metrics
    ? [
        { label: 'Pedidos', value: String(metrics.orderCount) },
        ...(metrics.financialMetricsVisible
          ? [
              { label: 'Total bruto', value: formatCurrency(metrics.grossSales ?? 0) },
              {
                label: 'Ticket bruto',
                value: metrics.averageTicket === null ? '—' : formatCurrency(metrics.averageTicket),
              },
            ]
          : [{ label: 'Concluídos', value: String(metrics.completedCount) }]),
        { label: 'Em andamento', value: String(metrics.activeCount) },
      ]
    : [];
  const links = [
    shortcuts.orders && { href: '/dashboard/orders', label: 'Pedidos', icon: ClipboardList },
    shortcuts.reports && { href: '/dashboard/reports', label: 'Relatórios', icon: BarChart3 },
    shortcuts.catalog && { href: '/dashboard/catalog', label: 'Catálogo', icon: UtensilsCrossed },
    shortcuts.offers && { href: '/dashboard/offers', label: 'Ofertas', icon: Gift },
  ].filter((item) => item !== false);

  if (values.length === 0 && links.length === 0) return null;

  return (
    <section
      aria-labelledby="assistant-today-heading"
      className="border-border bg-surface rounded-xl border p-4"
    >
      {values.length > 0 ? (
        <>
          <h2 id="assistant-today-heading" className="text-text-primary text-sm font-semibold">
            Hoje na loja
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3">
            {values.map((item) => (
              <div key={item.label} className="min-w-0">
                <dt className="text-text-secondary text-xs">{item.label}</dt>
                <dd className="text-text-primary mt-0.5 truncate text-lg font-semibold tabular-nums">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-text-secondary text-xs">
            Pedidos criados hoje. O bruto inclui pedidos em andamento e exclui cancelados. O chat
            considera vendas entregues e pagas.
          </p>
        </>
      ) : (
        <h2 id="assistant-today-heading" className="sr-only">
          Atalhos
        </h2>
      )}
      {links.length > 0 ? (
        <nav
          aria-label="Atalhos do assistente"
          className={`grid grid-cols-2 gap-2 ${values.length > 0 ? 'border-border mt-4 border-t pt-4' : ''}`}
        >
          {links.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="border-border text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <Icon className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
      ) : null}
    </section>
  );
}
