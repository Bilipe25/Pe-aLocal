'use client';

import { Volume2 } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { tableShortLabel, tableTitle } from '@/domain/waiter-table';
import { cn } from '@/lib/utils';
import type { WaiterSnapshotDto, WaiterTableDto } from '@/types/waiter';

import { formatElapsed, formatSince, TABLE_STATE } from '../presentation';
import { useWaiter } from '../waiter-context';
import { GuestPicker, Notice, Sheet } from './ui';
import { UnsentOrders } from './unsent-orders';

const FILTERS = [
  ['ALL', 'Todas', () => true],
  ['MINE', 'Minhas', (table: WaiterTableDto) => table.mine],
  ['FREE', 'Livres', (table: WaiterTableDto) => table.state === 'FREE'],
  ['BILL', 'Conta', (table: WaiterTableDto) => table.billRequested],
] as const;

function tileDetail(table: WaiterTableDto, now: number) {
  if (table.mergedInto) return `com a ${tableTitle(table.mergedInto.label)}`;
  if (table.state === 'BILL' || table.state === 'CALLING') {
    const since = formatSince(table.requestedAt, now);
    return since && (table.state === 'BILL' ? `pediu ${since}` : since);
  }
  return [
    table.guestCount ? `${table.guestCount} pess.` : null,
    formatElapsed(table.openedAt, now) || null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function TableTile({
  table,
  now,
  onSelect,
}: {
  table: WaiterTableDto;
  now: number;
  onSelect: () => void;
}) {
  const state = TABLE_STATE[table.state];
  const Icon = state.icon;
  const detail = tileDetail(table, now);
  const shortLabel = tableShortLabel(table.label);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={[tableTitle(table.label), state.label, detail, table.mine ? 'sua mesa' : null]
        .filter(Boolean)
        .join(', ')}
      className={cn(
        'focus-visible:ring-brand-600 flex min-h-[6.25rem] min-w-0 flex-col justify-between gap-2 rounded-2xl border p-2.5 text-left focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none min-[25rem]:p-3 sm:min-h-32 sm:p-4',
        state.className,
      )}
    >
      <span className="flex w-full items-start justify-between gap-1">
        <span
          className={cn(
            'min-w-0 leading-none font-bold wrap-anywhere',
            shortLabel.length <= 3
              ? 'text-2xl sm:text-3xl'
              : 'line-clamp-2 text-base leading-tight',
          )}
        >
          {shortLabel}
        </span>
        {table.mine ? (
          <span className="shrink-0 rounded-full border border-current px-1.5 text-[0.6875rem] leading-4 font-semibold">
            sua
          </span>
        ) : null}
      </span>
      <span className="w-full">
        <span className="flex items-center gap-1.5 text-sm leading-tight font-bold">
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          {state.label}
        </span>
        {detail ? (
          <span className="mt-0.5 block text-xs leading-tight tracking-tight">{detail}</span>
        ) : null}
      </span>
    </button>
  );
}

export function TablesScreen({
  snapshot,
  now,
  sound,
  onOpenSession,
  onReviewItems,
}: {
  snapshot: WaiterSnapshotDto;
  now: number;
  sound: { enabled: boolean; isActivating: boolean; toggle: () => Promise<void> };
  onOpenSession: (sessionId: string) => void;
  onReviewItems: (sessionId: string) => void;
}) {
  const { run } = useWaiter();
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('ALL');
  const [opening, setOpening] = useState<WaiterTableDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [soundHint, setSoundHint] = useState(true);
  const matches = FILTERS.find(([key]) => key === filter)![2];
  const visible = snapshot.tables.filter(matches);

  async function openTable(guestCount?: number) {
    if (!opening) return;
    setBusy(true);
    const result = await run('open', { tableId: opening.tableId, guestCount });
    setBusy(false);
    if (!result) return;
    setOpening(null);
    onOpenSession(result.sessionId);
  }

  return (
    <div className="space-y-4">
      <UnsentOrders onReview={onReviewItems} />
      {!sound.enabled && soundHint ? (
        <Notice
          tone="info"
          action={
            <span className="flex gap-1">
              <Button variant="ghost" className="h-12" onClick={() => setSoundHint(false)}>
                Agora não
              </Button>
              <Button
                variant="outline"
                className="h-12"
                disabled={sound.isActivating}
                onClick={() => void sound.toggle()}
              >
                <Volume2 aria-hidden="true" /> Ligar som
              </Button>
            </span>
          }
        >
          Ligue o som para saber quando um item ficar pronto.
        </Notice>
      ) : null}

      <div
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
        role="group"
        aria-label="Filtrar mesas"
      >
        {FILTERS.map(([key, label, test]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={cn(
              'border-border-strong bg-surface text-text-primary focus-visible:ring-brand-600 h-12 shrink-0 rounded-full border px-3.5 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none',
              filter === key && 'bg-tinta border-tinta! text-white',
            )}
          >
            {label} {snapshot.tables.filter(test).length}
          </button>
        ))}
      </div>

      {visible.length ? (
        <>
          <ul className="grid grid-cols-3 gap-2 min-[25rem]:gap-2.5 sm:grid-cols-4 md:grid-cols-5">
            {visible.map((table) => (
              <li key={table.tableId} className="grid">
                <TableTile
                  table={table}
                  now={now}
                  onSelect={() =>
                    table.sessionId
                      ? onOpenSession(table.mergedInto?.sessionId ?? table.sessionId)
                      : setOpening(table)
                  }
                />
              </li>
            ))}
          </ul>
          <p className="text-text-secondary text-center text-sm">
            Toque em uma mesa para abrir ou ver a comanda
          </p>
        </>
      ) : (
        <p className="text-text-secondary bg-surface rounded-2xl p-6 text-center text-sm">
          {snapshot.tables.length === 0
            ? 'Esta loja ainda não cadastrou mesas. Avise o proprietário.'
            : filter === 'MINE'
              ? 'Você ainda não abriu nem assumiu nenhuma mesa.'
              : filter === 'BILL'
                ? 'Nenhuma mesa pediu a conta.'
                : 'Nenhuma mesa livre agora.'}
        </p>
      )}

      <Sheet
        open={opening !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setOpening(null);
        }}
        title={opening ? `Abrir ${tableTitle(opening.label)}` : ''}
        description="Quantas pessoas?"
      >
        <GuestPicker disabled={busy} onPick={(count) => void openTable(count)} />
        <Button
          variant="ghost"
          className="mt-3 h-12 w-full"
          disabled={busy}
          onClick={() => void openTable()}
        >
          {busy ? 'Abrindo…' : 'Pular e abrir a mesa'}
        </Button>
      </Sheet>
    </div>
  );
}
