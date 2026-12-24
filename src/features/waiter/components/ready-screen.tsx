'use client';

import { useState } from 'react';

import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import { tableTitle } from '@/domain/waiter-table';
import type { WaiterReadyDto } from '@/types/waiter';

import { formatSince } from '../presentation';
import { useWaiter } from '../waiter-context';

export function ReadyScreen({
  ready,
  now,
  onOpenSession,
}: {
  ready: WaiterReadyDto[];
  now: number;
  onOpenSession: (sessionId: string) => void;
}) {
  const { run } = useWaiter();
  const [busyId, setBusyId] = useState<string | null>(null);
  if (!ready.length) {
    return (
      <EmptyState
        title="Nada pronto agora"
        description="Quando a cozinha terminar um item, ele aparece aqui."
      />
    );
  }

  async function serve(table: WaiterReadyDto) {
    setBusyId(table.sessionId);
    await run('serve', {
      sessionId: table.sessionId,
      itemIds: table.items.map((item) => item.id),
    });
    setBusyId(null);
  }

  return (
    <>
      <h1 className="font-display text-text-primary text-title font-semibold">Prontos</h1>
      <ul className="mt-3 grid gap-3 md:grid-cols-2">
        {ready.map((table) => (
          <li
            key={table.sessionId}
            className="border-success! bg-surface flex flex-col rounded-2xl border-2 p-4"
          >
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-text-primary text-xl font-bold wrap-anywhere">
                {tableTitle(table.tableLabel)}
              </h2>
              <span className="text-text-secondary shrink-0 text-sm">
                {formatSince(table.readyAt, now)}
              </span>
            </div>
            <p className="text-text-secondary text-sm">
              {table.mine ? 'Sua mesa' : (table.waiterName ?? 'Sem garçom')}
            </p>
            <ul className="text-text-primary mt-2 flex-1">
              {table.items.map((item) => (
                <li key={item.id}>
                  <strong>{item.quantity}×</strong> {item.name}
                  {item.details.length || item.notes ? (
                    <span className="text-text-secondary block text-sm">
                      {[...item.details, item.notes].filter(Boolean).join(', ')}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="mt-3 flex gap-2">
              <Button
                variant="outline"
                className="h-12"
                onClick={() => onOpenSession(table.sessionId)}
              >
                Ver comanda
              </Button>
              <Button
                className="bg-success hover:bg-success/90 h-12 flex-1 text-base"
                disabled={busyId !== null}
                onClick={() => void serve(table)}
              >
                {busyId === table.sessionId ? 'Registrando…' : 'Entreguei'}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
