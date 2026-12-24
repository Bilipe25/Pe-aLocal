'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { LogOut, Store } from 'lucide-react';

import { SignOutButton } from '@/components/dashboard/sign-out-button';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { tableTitle } from '@/domain/waiter-table';

import { callWaiter } from '../client';
import { formatElapsed, formatSince, itemsLabel, peopleLabel } from '../presentation';
import { useDeviceOrders, useWaiter, waiterKeys } from '../waiter-context';
import { Notice } from './ui';

export function ShiftScreen({
  now,
  sound,
  canSwitchStore,
}: {
  now: number;
  sound: {
    enabled: boolean;
    isActivating: boolean;
    error: string | null;
    toggle: () => Promise<void>;
  };
  canSwitchStore: boolean;
}) {
  const { storeId } = useWaiter();
  const { queue } = useDeviceOrders();
  const shift = useQuery({
    queryKey: waiterKeys.shift(storeId),
    queryFn: async ({ signal }) => {
      const result = await callWaiter(storeId, 'shift', undefined, signal);
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-text-primary text-title font-semibold">Meu turno</h1>
        <p className="text-text-secondary text-sm">O que você atendeu nas últimas 12 horas</p>
      </div>

      {shift.data ? (
        <>
          <dl className="grid grid-cols-3 gap-2">
            {(
              [
                ['Mesas', shift.data.tables.length],
                ['Pedidos', shift.data.orders.length],
                ['Itens entregues', shift.data.servedItemCount],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="bg-surface border-border rounded-2xl border p-3">
                <dt className="text-text-secondary text-xs leading-tight">{label}</dt>
                <dd className="text-text-primary mt-1 text-2xl font-bold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>

          <section aria-labelledby="shift-tables">
            <h2 id="shift-tables" className="text-text-primary font-bold">
              Suas mesas
            </h2>
            {shift.data.tables.length ? (
              <ul className="bg-surface border-border divide-border mt-2 divide-y rounded-2xl border px-4">
                {shift.data.tables.map((table) => (
                  <li key={table.sessionId} className="flex min-h-12 items-center gap-3 py-2">
                    <span className="text-text-primary min-w-0 flex-1 font-semibold wrap-anywhere">
                      {tableTitle(table.label)}
                      {table.guestCount ? (
                        <span className="text-text-secondary block text-sm font-normal">
                          {peopleLabel(table.guestCount)}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-text-secondary shrink-0 text-sm">
                      {table.closedAt
                        ? 'Fechada'
                        : `Aberta · ${formatElapsed(table.openedAt, now)}`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-text-secondary mt-1 text-sm">Nenhuma mesa ainda.</p>
            )}
          </section>

          {shift.data.orders.length ? (
            <section aria-labelledby="shift-orders">
              <h2 id="shift-orders" className="text-text-primary font-bold">
                Pedidos que você enviou
              </h2>
              <ul className="bg-surface border-border divide-border mt-2 divide-y rounded-2xl border px-4">
                {shift.data.orders.map((order) => (
                  <li key={order.id} className="flex min-h-12 items-center gap-3 py-2 text-sm">
                    <span className="text-text-primary min-w-0 flex-1 wrap-anywhere">
                      <strong>#{order.orderNumber}</strong> · {tableTitle(order.tableLabel)} ·{' '}
                      {itemsLabel(order.itemCount)}
                    </span>
                    <span className="text-text-secondary shrink-0">
                      {formatSince(order.createdAt, now)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : shift.isError ? (
        <Notice
          action={
            <Button variant="outline" className="h-12" onClick={() => void shift.refetch()}>
              Tentar de novo
            </Button>
          }
        >
          Não foi possível carregar o seu turno.
        </Notice>
      ) : (
        <div
          role="status"
          aria-label="Carregando o seu turno"
          className="bg-surface-tertiary h-40 animate-pulse rounded-2xl"
        />
      )}

      <section className="bg-surface border-border divide-border divide-y rounded-2xl border px-4">
        <div className="flex min-h-16 items-center justify-between gap-3 py-2">
          <div>
            <Label htmlFor="waiter-sound" className="font-semibold">
              Som quando ficar pronto
            </Label>
            {sound.error ? <p className="text-warning mt-1 text-sm">{sound.error}</p> : null}
          </div>
          <Switch
            className="pointer-coarse:h-12 pointer-coarse:before:inset-y-3"
            id="waiter-sound"
            checked={sound.enabled}
            disabled={sound.isActivating}
            onCheckedChange={() => void sound.toggle()}
          />
        </div>
        {canSwitchStore ? (
          <Button asChild variant="ghost" className="h-14 w-full justify-start px-0">
            <Link href="/dashboard/waiter?loja=escolher">
              <Store aria-hidden="true" /> Trocar de loja
            </Link>
          </Button>
        ) : null}
        <SignOutButton
          trigger={
            <Button variant="ghost" className="text-error h-14 w-full justify-start px-0">
              <LogOut aria-hidden="true" /> Sair
            </Button>
          }
        />
      </section>
      {queue.length ? (
        <p className="text-warning text-sm">
          Você tem pedido não enviado neste aparelho. Envie antes de sair.
        </p>
      ) : null}
    </div>
  );
}
