'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, LayoutGrid, UserRound, type LucideIcon } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { tableTitle } from '@/domain/waiter-table';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import { useOrderNotificationSound } from '@/hooks/use-order-notification-sound';
import { useOrderRealtime } from '@/hooks/use-order-realtime';
import { cn, getInitials } from '@/lib/utils';
import type { WaiterReadyDto, WaiterSnapshotDto } from '@/types/waiter';

import { callWaiter, WaiterOfflineError } from '../client';
import { formatSince } from '../presentation';
import { useOnline, useWaiter, waiterKeys, WaiterProvider } from '../waiter-context';
import { AddItemsScreen } from './add-items-screen';
import { ReadyScreen } from './ready-screen';
import { SessionScreen } from './session-screen';
import { ShiftScreen } from './shift-screen';
import { TablesScreen } from './tables-screen';
import { Notice } from './ui';

const TABS = [
  ['mesas', 'Mesas', LayoutGrid],
  ['prontos', 'Prontos', BellRing],
  ['turno', 'Meu turno', UserRound],
] as const satisfies ReadonlyArray<readonly [string, string, LucideIcon]>;

/** A tela fica no endereço: o botão voltar do celular funciona como se espera. */
function go(params: Record<string, string>, mode: 'push' | 'replace' = 'push') {
  const query = new URLSearchParams(params).toString();
  const url = `${window.location.pathname}${query ? `?${query}` : ''}`;
  if (mode === 'push') window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
}

/** Avisa quem cuida da mesa; mesa sem garçom avisa todos. */
const concernsMe = (table: { mine: boolean; waiterName: string | null }) =>
  table.mine || table.waiterName === null;

function alertKeys(snapshot: WaiterSnapshotDto) {
  return [
    ...snapshot.ready.filter(concernsMe).flatMap((table) => table.items.map((item) => item.id)),
    ...snapshot.tables
      .filter(
        (table) => (table.state === 'CALLING' || table.state === 'NEW_ORDER') && concernsMe(table),
      )
      .map((table) => `${table.state}:${table.sessionId}`),
  ];
}

function ReadyBanner({ table, now }: { table: WaiterReadyDto; now: number }) {
  const { run } = useWaiter();
  const [busy, setBusy] = useState(false);
  return (
    <section
      role="status"
      className="bg-success mb-4 flex items-center gap-3 rounded-2xl p-3 text-white"
    >
      <BellRing className="size-6 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-bold wrap-anywhere">{tableTitle(table.tableLabel)} está pronta</p>
        <p className="line-clamp-2 text-sm">
          {table.items.map((item) => `${item.quantity} ${item.name}`).join(', ')}
          {now ? ` · ${formatSince(table.readyAt, now)}` : ''}
        </p>
      </div>
      <button
        type="button"
        disabled={busy}
        className="text-success h-12 shrink-0 rounded-xl bg-white px-4 font-bold focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#276b43] focus-visible:outline-none disabled:opacity-70"
        onClick={async () => {
          setBusy(true);
          await run('serve', {
            sessionId: table.sessionId,
            itemIds: table.items.map((item) => item.id),
          });
          setBusy(false);
        }}
      >
        Entreguei
      </button>
    </section>
  );
}

interface WaiterAppProps {
  storeId: string;
  userId: string;
  userName: string;
  initialSnapshot: WaiterSnapshotDto;
  canSwitchStore: boolean;
}

export function WaiterApp(props: WaiterAppProps) {
  return (
    <WaiterProvider storeId={props.storeId} userId={props.userId}>
      <WaiterScreens {...props} />
    </WaiterProvider>
  );
}

function WaiterScreens({
  storeId,
  userId,
  userName,
  initialSnapshot,
  canSwitchStore,
}: WaiterAppProps) {
  const { refresh } = useWaiter();
  const queryClient = useQueryClient();
  const params = useSearchParams();
  const now = useMinuteClock();
  const online = useOnline();
  const sound = useOrderNotificationSound(`waiter:${storeId}:${userId}`, {
    warnWhenBlocked: true,
    strong: true,
  });
  const realtime = useOrderRealtime(storeId, {
    onNewOrder: refresh,
    onOrderUpdated: refresh,
    onPaymentUpdated: refresh,
    onDiningRoomUpdated: refresh,
    onCatalogStockUpdated: () =>
      void queryClient.invalidateQueries({ queryKey: waiterKeys.menu(storeId) }),
    onReconcileRequired: refresh,
  });
  // Sem o canal ao vivo, confere mais vezes para um garçom ver o que o outro fez.
  const refreshEvery = realtime === 'connected' ? 20_000 : 6_000;
  const query = useQuery({
    queryKey: waiterKeys.snapshot(storeId),
    queryFn: async ({ signal }) => {
      const result = await callWaiter(storeId, 'snapshot', undefined, signal);
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
    initialData: initialSnapshot,
    staleTime: 2_000,
    retry: false,
    refetchInterval: refreshEvery,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  const snapshot = query.data;
  const connected = online && !(query.error instanceof WaiterOfflineError);

  const seen = useRef<Set<string> | null>(null);
  const announce = useEffectEvent((next: WaiterSnapshotDto) => {
    const keys = alertKeys(next);
    const known = seen.current;
    seen.current = new Set(keys);
    if (!known || keys.every((key) => known.has(key))) return;
    navigator.vibrate?.([200, 100, 200]);
    void sound.play();
  });
  useEffect(() => announce(snapshot), [snapshot]);

  const sessionId = params.get('mesa');
  const screen = params.get('tela');
  const tab = params.get('aba') ?? 'mesas';
  const openSession = (id: string) => go({ mesa: id });
  const openItems = (id: string) => go({ mesa: id, tela: 'itens' });
  const banner = snapshot.ready.find(concernsMe);

  const connection = (
    <span
      role="status"
      className={cn(
        'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold',
        connected
          ? 'border-success/20! bg-success-light text-success'
          : 'border-warning/40! bg-warning-light text-warning',
      )}
    >
      <span
        className={cn('size-2 rounded-full', connected ? 'bg-success' : 'bg-warning')}
        aria-hidden="true"
      />
      {connected ? 'Conectado' : 'Sem conexão'}
    </span>
  );

  if (sessionId) {
    return (
      <main className="waiter-workspace flex min-h-dvh flex-col">
        {connected ? null : (
          <p
            role="status"
            className="bg-warning-light text-warning px-4 py-2 text-center text-sm font-semibold"
          >
            Sem conexão. O que você adicionar fica guardado neste aparelho.
          </p>
        )}
        {screen === 'itens' ? (
          <AddItemsScreen
            key={sessionId}
            sessionId={sessionId}
            tableLabel={
              snapshot.tables.find((table) => table.sessionId === sessionId)?.label ?? 'Mesa'
            }
            onBack={() => go({ mesa: sessionId }, 'replace')}
          />
        ) : (
          <SessionScreen
            key={sessionId}
            sessionId={sessionId}
            showBill={screen === 'conta'}
            now={now}
            refreshEvery={refreshEvery}
            onNavigate={(target) => {
              if (target === 'tables') go({}, 'replace');
              else if (target === 'items') openItems(sessionId);
              else if (target === 'bill') go({ mesa: sessionId, tela: 'conta' });
              else go({ mesa: target.sessionId }, 'replace');
            }}
          />
        )}
      </main>
    );
  }

  return (
    <main className="waiter-workspace flex min-h-dvh flex-col">
      <header className="border-border bg-surface sticky top-0 z-20 border-b">
        <div className="mx-auto flex min-h-16 max-w-3xl items-center gap-3 px-4">
          <span
            aria-hidden="true"
            className="bg-success-light text-text-primary flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold"
          >
            {getInitials(userName)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-text-primary truncate leading-tight font-bold">{userName}</p>
            <p className="text-text-secondary truncate text-sm leading-tight">
              Garçom · {snapshot.storeName}
            </p>
          </div>
          {connection}
        </div>
      </header>

      <div className="mx-auto w-full max-w-3xl flex-1 px-4 py-4">
        {query.isError && connected ? (
          <div className="mb-4">
            <Notice
              tone="error"
              action={
                <Button variant="outline" className="h-12" onClick={() => void query.refetch()}>
                  Atualizar
                </Button>
              }
            >
              {query.error.message}
            </Notice>
          </div>
        ) : null}
        {tab === 'prontos' ? (
          <ReadyScreen ready={snapshot.ready} now={now} onOpenSession={openSession} />
        ) : tab === 'turno' ? (
          <ShiftScreen now={now} sound={sound} canSwitchStore={canSwitchStore} />
        ) : (
          <>
            {banner ? <ReadyBanner key={banner.sessionId} table={banner} now={now} /> : null}
            <TablesScreen
              snapshot={snapshot}
              now={now}
              sound={sound}
              onOpenSession={openSession}
              onReviewItems={openItems}
            />
          </>
        )}
      </div>

      <nav
        aria-label="Telas do garçom"
        className="border-border bg-surface sticky bottom-0 z-20 border-t"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <ul className="mx-auto grid max-w-3xl grid-cols-3">
          {TABS.map(([key, label, Icon]) => {
            const current = tab === key;
            const count = key === 'prontos' ? snapshot.ready.length : 0;
            return (
              <li key={key}>
                <button
                  type="button"
                  aria-current={current ? 'page' : undefined}
                  onClick={() => go(key === 'mesas' ? {} : { aba: key })}
                  className={cn(
                    'focus-visible:ring-brand-600 text-text-secondary flex h-16 w-full flex-col items-center justify-center gap-0.5 text-sm focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
                    current && 'text-brand-800 font-bold',
                  )}
                >
                  <span
                    className={cn(
                      'relative flex h-7 w-14 items-center justify-center rounded-full',
                      current && 'bg-brand-100',
                    )}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                    {count ? (
                      <span
                        aria-hidden="true"
                        className="bg-brand-600 absolute -top-1 right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold text-white"
                      >
                        {count}
                      </span>
                    ) : null}
                  </span>
                  {label}
                  {count ? <span className="sr-only">, {count} para levar</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </main>
  );
}
