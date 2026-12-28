'use client';

import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

import type { Workspace } from '../pos-types';

/** Mesa do pedido. */
export function PosTableForm({
  tables,
  tableId,
  setTableId,
  customerName,
  setCustomerName,
}: {
  tables: Workspace['tables'];
  tableId: string | undefined;
  setTableId: (id: string) => void;
  customerName: string;
  setCustomerName: (value: string) => void;
}) {
  return (
    <section
      className="border-border bg-surface rounded-2xl border p-4"
      aria-labelledby="table-heading"
    >
      <h2 id="table-heading" className="font-bold">
        Escolha a mesa
      </h2>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {tables.map((table) => (
          <button
            key={table.id}
            type="button"
            aria-pressed={tableId === table.id}
            onClick={() => setTableId(table.id)}
            className={cn(
              'border-border bg-surface focus-visible:ring-brand-500 min-h-16 rounded-xl border px-3 text-left focus-visible:ring-2 focus-visible:outline-none',
              tableId === table.id && 'border-garrafa-900! bg-garrafa-50',
            )}
          >
            <strong className="block">{table.label}</strong>
            <span className={cn('text-xs', table.session ? 'text-info' : 'text-success')}>
              {table.session ? 'Em atendimento' : 'Livre'}
            </span>
          </button>
        ))}
      </div>
      <label className="mt-3 block text-sm font-semibold">
        Nome do cliente (opcional)
        <Input
          className="mt-1"
          value={customerName}
          onChange={(event) => setCustomerName(event.target.value)}
        />
      </label>
    </section>
  );
}
