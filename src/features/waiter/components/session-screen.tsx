'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  Check,
  Combine,
  Ellipsis,
  Hand,
  Plus,
  Smartphone,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Textarea } from '@/components/ui/textarea';
import { tableTitle } from '@/domain/waiter-table';
import { TableBillPanel } from '@/features/table-bill/table-bill-panel';
import { cn, formatCurrency } from '@/lib/utils';
import type { TableBillDto } from '@/types/table-bill';
import type { WaiterItemDto, WaiterSessionDto } from '@/types/waiter';

import { callWaiter, WaiterOfflineError } from '../client';
import { draftFor, linesCount, moveDraft } from '../device-orders';
import { formatSince, itemsLabel, peopleLabel, SERVING_GROUP } from '../presentation';
import { useDeviceOrders, useWaiter, waiterKeys } from '../waiter-context';
import { BottomBar, GuestPicker, Notice, ScreenHeader, Sheet } from './ui';
import { UnsentOrders } from './unsent-orders';

export type SessionTarget = 'tables' | 'items' | 'bill' | { sessionId: string };

export function SessionScreen({
  sessionId,
  showBill,
  now,
  refreshEvery,
  onNavigate,
}: {
  sessionId: string;
  showBill: boolean;
  now: number;
  refreshEvery: number;
  onNavigate: (target: SessionTarget) => void;
}) {
  const { storeId, device } = useWaiter();
  const query = useQuery({
    queryKey: waiterKeys.session(storeId, sessionId),
    queryFn: async ({ signal }) => {
      const result = await callWaiter(storeId, 'session', { sessionId }, signal);
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
    staleTime: 2_000,
    retry: false,
    refetchInterval: refreshEvery,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });

  // Outra pessoa juntou esta mesa: segue para a comanda principal com o que faltava enviar.
  const rootId = query.data?.sessionId;
  const followRoot = useEffectEvent((id: string) => {
    moveDraft(device, sessionId, id);
    onNavigate({ sessionId: id });
  });
  useEffect(() => {
    if (rootId && rootId !== sessionId) followRoot(rootId);
  }, [rootId, sessionId]);

  const gone = query.isError && !(query.error instanceof WaiterOfflineError);
  if (gone || !query.data) {
    return (
      <>
        <ScreenHeader title="Comanda" subtitle="" onBack={() => onNavigate('tables')} />
        <div className="mx-auto w-full max-w-3xl space-y-4 px-4">
          <UnsentOrders sessionId={sessionId} onReview={() => onNavigate('items')} />
          {query.isError ? (
            <EmptyState
              title="Não foi possível abrir a comanda"
              description={query.error.message}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button
                    variant="outline"
                    className="h-12"
                    onClick={() => void query.refetch()}
                    disabled={query.isFetching}
                  >
                    Tentar de novo
                  </Button>
                  <Button className="h-12" onClick={() => onNavigate('tables')}>
                    Ver as mesas
                  </Button>
                </div>
              }
            />
          ) : (
            <div role="status" aria-label="Carregando a comanda" className="space-y-3">
              <div className="bg-surface-tertiary h-24 animate-pulse rounded-2xl" />
              <div className="bg-surface-tertiary h-40 animate-pulse rounded-2xl" />
            </div>
          )}
        </div>
      </>
    );
  }
  return showBill ? (
    <BillScreen session={query.data} onNavigate={onNavigate} />
  ) : (
    <Comanda session={query.data} now={now} onNavigate={onNavigate} />
  );
}

function ItemRow({
  item,
  now,
  action,
  onSelect,
}: {
  item: WaiterItemDto;
  now: number;
  action?: ReactNode;
  onSelect?: () => void;
}) {
  const extra = [...item.details, item.notes].filter(Boolean).join(', ');
  const time = item.group === 'KITCHEN' ? `Enviado ${formatSince(item.since, now)}`.trim() : null;
  const content = (
    <>
      <span className="text-brand-800 w-8 shrink-0 font-bold tabular-nums">{item.quantity}×</span>
      <span className="min-w-0 flex-1">
        <span className="text-text-primary block leading-tight font-semibold wrap-anywhere">
          {item.name}
        </span>
        {extra ? (
          <span className="text-text-secondary block text-sm wrap-anywhere">{extra}</span>
        ) : null}
        {time ? <span className="text-text-secondary block text-sm">{time}</span> : null}
      </span>
      {action ?? (
        <span className="text-text-primary shrink-0 text-sm">
          {formatCurrency(item.totalCents)}
        </span>
      )}
    </>
  );
  const className = 'flex min-h-14 w-full items-center gap-2 px-4 py-2.5 text-left';
  return onSelect ? (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        className,
        'focus-visible:ring-brand-600 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
      )}
    >
      {content}
      <Ellipsis className="text-text-muted size-5 shrink-0" aria-hidden="true" />
      <span className="sr-only">Mais opções</span>
    </button>
  ) : (
    <div className={className}>{content}</div>
  );
}

function Comanda({
  session,
  now,
  onNavigate,
}: {
  session: WaiterSessionDto;
  now: number;
  onNavigate: (target: SessionTarget) => void;
}) {
  const { run, device } = useWaiter();
  const drafts = useDeviceOrders();
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'menu' | 'guests' | 'transfer' | 'merge' | null>(null);
  const [selected, setSelected] = useState<WaiterItemDto | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const title = tableTitle(session.tableLabel);
  const byGroup = (group: WaiterItemDto['group']) =>
    session.items.filter((item) => item.group === group);
  const ready = byGroup('READY');
  const waiting = byGroup('WAITING_ACCEPT');
  const draftCount = linesCount(draftFor(drafts, session.sessionId).lines);
  const { bill } = session;

  /** Um botão por vez, para o toque duplo não virar duas ações. */
  async function act<T>(key: string, action: () => Promise<T>) {
    setBusy(key);
    try {
      return await action();
    } finally {
      setBusy(null);
    }
  }

  const serve = (items: WaiterItemDto[], key: string) =>
    act(key, () =>
      run('serve', { sessionId: session.sessionId, itemIds: items.map((item) => item.id) }),
    );

  async function acceptOrders() {
    await act('accept', async () => {
      for (const order of session.newOrders) {
        const result = await run('accept', {
          sessionId: session.sessionId,
          orderId: order.id,
          expectedVersion: order.version,
        });
        if (!result) return;
      }
      toast.success('Pedido aceito e enviado para a cozinha.');
    });
  }

  async function transfer(table: { id: string; label: string }) {
    const result = await act('transfer', () =>
      run('transfer', {
        sessionId: session.sessionId,
        expectedVersion: session.version,
        destinationTableId: table.id,
      }),
    );
    if (!result) return;
    toast.success(`${title} foi para a ${tableTitle(table.label)}.`);
    setSheet(null);
  }

  async function merge(target: { label: string; sessionId?: string; tableId?: string }) {
    const merged = await act('merge', async () => {
      const source =
        target.sessionId ??
        (target.tableId ? (await run('open', { tableId: target.tableId }))?.sessionId : undefined);
      if (!source) return null;
      const result = await run('merge', { sessionId: source, intoSessionId: session.sessionId });
      if (result) moveDraft(device, source, session.sessionId);
      return result;
    });
    if (!merged) return;
    toast.success(`${tableTitle(target.label)} agora está junto com a ${title}.`);
    setSheet(null);
  }

  async function cancelItem() {
    if (!selected) return;
    const result = await act('cancel', () =>
      run('cancelItem', { sessionId: session.sessionId, itemId: selected.id, reason }),
    );
    if (!result) return;
    toast.success('Item cancelado.');
    closeItem();
  }

  function closeItem() {
    setSelected(null);
    setCancelling(false);
    setReason('');
  }

  const subtitle = [
    session.guestCount ? peopleLabel(session.guestCount) : null,
    now ? `aberta ${formatSince(session.openedAt, now)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const empty = session.items.length === 0;

  return (
    <>
      <ScreenHeader
        title={title}
        subtitle={subtitle}
        onBack={() => onNavigate('tables')}
        action={
          <button
            type="button"
            aria-label="Mais opções da mesa"
            onClick={() => setSheet('menu')}
            className="bg-surface-tertiary text-text-primary focus-visible:ring-brand-600 flex size-12 shrink-0 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <Ellipsis className="size-5" aria-hidden="true" />
          </button>
        }
      />

      <div className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 pb-6">
        {bill.mergedLabels.length ? (
          <p className="text-text-secondary text-sm">
            Junto com {bill.mergedLabels.map(tableTitle).join(', ')}
          </p>
        ) : null}
        <UnsentOrders sessionId={session.sessionId} onReview={() => onNavigate('items')} />

        {session.requests
          .filter((request) => request.type === 'ASSISTANCE')
          .map((request) => (
            <Notice
              key={request.id}
              action={
                <Button
                  variant="outline"
                  className="h-12"
                  disabled={busy !== null}
                  onClick={() =>
                    void act('request', () =>
                      run('resolveRequest', {
                        requestId: request.id,
                        expectedVersion: request.version,
                      }),
                    )
                  }
                >
                  <Check aria-hidden="true" /> Já atendi
                </Button>
              }
            >
              <strong className="flex items-center gap-2">
                <Hand className="size-5" aria-hidden="true" /> O cliente chamou
              </strong>
              {formatSince(request.createdAt, now)}
            </Notice>
          ))}
        {bill.sentToCashier ? (
          <Notice
            action={
              <Button variant="outline" className="h-12" onClick={() => onNavigate('bill')}>
                Ver conta
              </Button>
            }
          >
            <strong>Conta pedida.</strong> Se entrar item novo, o total muda.
          </Notice>
        ) : null}

        {session.newOrders.length ? (
          <section
            aria-labelledby="new-orders"
            className="border-info! bg-surface overflow-hidden rounded-2xl border-2"
          >
            <h2 id="new-orders" className="text-info flex items-center gap-2 px-4 pt-3 font-bold">
              <Smartphone className="size-5" aria-hidden="true" /> Pedido novo pelo celular
            </h2>
            {session.needsPresenceCheck ? (
              <p className="text-text-primary px-4 pt-1 text-sm">
                Primeiro pedido da mesa: confira se há alguém nela.
              </p>
            ) : null}
            {waiting.map((item) => (
              <ItemRow key={item.id} item={item} now={now} />
            ))}
            <div className="p-4 pt-1">
              <Button
                className="h-12 w-full text-base"
                disabled={busy !== null}
                onClick={() => void acceptOrders()}
              >
                {busy === 'accept' ? 'Enviando…' : 'Aceitar e mandar para a cozinha'}
              </Button>
            </div>
          </section>
        ) : null}

        {(['READY', 'KITCHEN', 'SERVED'] as const).map((group) => {
          const items = byGroup(group);
          if (!items.length) return null;
          const { title: heading, icon: Icon, tone } = SERVING_GROUP[group];
          const selectable = group === 'KITCHEN' || session.canCancelItems;
          return (
            <section key={group} aria-labelledby={`group-${group}`}>
              <div className="flex min-h-8 items-center justify-between gap-2">
                <h2
                  id={`group-${group}`}
                  className={cn('flex items-center gap-2 px-1 font-bold', tone)}
                >
                  <Icon className="size-5" aria-hidden="true" />
                  {heading}
                </h2>
                {group === 'READY' && ready.length > 1 ? (
                  <Button
                    variant="ghost"
                    className="text-success h-12"
                    disabled={busy !== null}
                    onClick={() => void serve(ready, 'serve-all')}
                  >
                    Entreguei tudo
                  </Button>
                ) : null}
              </div>
              <ul
                className={cn(
                  'bg-surface divide-border mt-1.5 divide-y overflow-hidden rounded-2xl border',
                  group === 'READY' ? 'border-success! border-2' : 'border-border',
                )}
              >
                {items.map((item) => (
                  <li key={item.id}>
                    {group === 'READY' ? (
                      <ItemRow
                        item={item}
                        now={now}
                        action={
                          <span className="flex shrink-0 items-center gap-1">
                            {session.canCancelItems ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-12"
                                aria-label={`Mais opções de ${item.name}`}
                                onClick={() => setSelected(item)}
                              >
                                <Ellipsis aria-hidden="true" />
                              </Button>
                            ) : null}
                            <Button
                              className="bg-success hover:bg-success/90 h-12"
                              disabled={busy !== null}
                              onClick={() => void serve([item], item.id)}
                            >
                              Entreguei
                              <span className="sr-only"> {item.name}</span>
                            </Button>
                          </span>
                        }
                      />
                    ) : (
                      <ItemRow
                        item={item}
                        now={now}
                        onSelect={selectable ? () => setSelected(item) : undefined}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        {empty ? (
          <EmptyState
            title="Mesa aberta"
            description="Ainda não tem nada na comanda. Adicione os primeiros itens."
          />
        ) : (
          <p className="bg-surface border-border text-text-primary flex items-baseline justify-between gap-3 rounded-2xl border p-4 text-lg font-bold">
            Total até agora
            <span>{formatCurrency(bill.consumptionCents)}</span>
          </p>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <Button variant="outline" className="h-12 px-2" onClick={() => setSheet('transfer')}>
            <ArrowRightLeft aria-hidden="true" /> Trocar mesa
          </Button>
          <Button variant="outline" className="h-12 px-2" onClick={() => setSheet('merge')}>
            <Combine aria-hidden="true" /> Juntar mesas
          </Button>
        </div>
      </div>

      <BottomBar>
        <div className="flex gap-2.5">
          <Button
            variant="outline"
            className="h-14 flex-[2] px-2 text-base"
            onClick={() => onNavigate('bill')}
          >
            Fechar conta
          </Button>
          <Button className="h-14 flex-[3] px-2 text-base" onClick={() => onNavigate('items')}>
            <Plus aria-hidden="true" />
            {draftCount ? `Continuar (${itemsLabel(draftCount)})` : 'Adicionar itens'}
          </Button>
        </div>
      </BottomBar>

      <Sheet open={sheet === 'menu'} onOpenChange={() => setSheet(null)} title={title}>
        <div className="grid gap-2">
          <Button
            variant="outline"
            className="h-14 justify-start text-base"
            onClick={() => setSheet('guests')}
          >
            <Users aria-hidden="true" />
            {session.guestCount ? 'Mudar número de pessoas' : 'Informar número de pessoas'}
          </Button>
          {session.mine ? (
            <p className="text-text-secondary px-1 py-2 text-sm">Esta mesa é sua.</p>
          ) : (
            <Button
              variant="outline"
              className="h-14 justify-start text-base"
              disabled={busy !== null}
              onClick={async () => {
                const done = await act('assume', () =>
                  run('assume', { sessionId: session.sessionId }),
                );
                if (done) setSheet(null);
              }}
            >
              <UserCheck aria-hidden="true" />
              <span className="min-w-0 truncate">
                Assumir esta mesa{session.waiterName ? ` (está com ${session.waiterName})` : ''}
              </span>
            </Button>
          )}
          {bill.consumptionCents === 0 && !bill.closeBlockedReason ? (
            <ConfirmDialog
              title={`Liberar a ${title}?`}
              description="A mesa volta a ficar livre."
              confirmLabel="Liberar mesa"
              onConfirm={async () => {
                const closed = await run('close', {
                  sessionId: session.sessionId,
                  expectedVersion: session.version,
                });
                if (closed) onNavigate('tables');
                return closed !== null;
              }}
              trigger={
                <Button variant="outline" className="h-14 justify-start text-base">
                  <X aria-hidden="true" /> Liberar mesa sem consumo
                </Button>
              }
            />
          ) : null}
        </div>
      </Sheet>

      <Sheet
        open={sheet === 'guests'}
        onOpenChange={() => setSheet(null)}
        title="Quantas pessoas?"
        description={title}
      >
        <GuestPicker
          current={session.guestCount}
          disabled={busy !== null}
          onPick={async (guestCount) => {
            const done = await act('guests', () =>
              run('guests', { sessionId: session.sessionId, guestCount }),
            );
            if (done) setSheet(null);
          }}
        />
      </Sheet>

      <Sheet
        open={sheet === 'transfer'}
        onOpenChange={() => setSheet(null)}
        title="Trocar mesa"
        description={`Os pedidos da ${title} vão todos para a mesa que você escolher.`}
      >
        <TableChoices
          empty="Nenhuma mesa livre agora."
          disabled={busy !== null}
          groups={[
            {
              title: 'Mesas livres',
              tables: session.freeTables.map((table) => ({
                key: table.id,
                label: table.label,
                onPick: () => void transfer(table),
              })),
            },
          ]}
        />
      </Sheet>

      <Sheet
        open={sheet === 'merge'}
        onOpenChange={() => setSheet(null)}
        title="Juntar mesas"
        description={`A mesa escolhida passa para a conta da ${title} até fechar. Não dá para separar depois.`}
      >
        <TableChoices
          empty="Nenhuma outra mesa para juntar."
          disabled={busy !== null}
          groups={[
            {
              title: 'Mesas ocupadas',
              tables: session.mergeTargets.map((table) => ({
                key: table.sessionId,
                label: table.label,
                onPick: () => void merge(table),
              })),
            },
            {
              title: 'Mesas livres',
              tables: session.freeTables.map((table) => ({
                key: table.id,
                label: table.label,
                onPick: () => void merge({ label: table.label, tableId: table.id }),
              })),
            },
          ]}
        />
      </Sheet>

      <Sheet
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) closeItem();
        }}
        title={selected ? `${selected.quantity}× ${selected.name}` : ''}
        description={selected?.sentBy ? `Enviado por ${selected.sentBy}` : undefined}
      >
        {cancelling ? (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void cancelItem();
            }}
          >
            <label className="text-text-primary block text-sm font-semibold">
              Por que cancelar?
              <Textarea
                className="mt-2 text-base"
                value={reason}
                maxLength={200}
                placeholder="Ex.: o cliente desistiu"
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <p className="text-text-secondary text-sm">
              O item sai da conta. O motivo e o seu nome ficam registrados.
            </p>
            <Button
              type="submit"
              variant="destructive"
              className="h-14 w-full text-base"
              disabled={reason.trim().length < 3 || busy !== null}
            >
              {busy === 'cancel' ? 'Cancelando…' : 'Cancelar o item'}
            </Button>
          </form>
        ) : (
          <div className="grid gap-2">
            {selected?.group === 'KITCHEN' || selected?.group === 'READY' ? (
              <Button
                className="bg-success hover:bg-success/90 h-14 text-base"
                disabled={busy !== null}
                onClick={async () => {
                  if (await serve([selected], selected.id)) closeItem();
                }}
              >
                <Check aria-hidden="true" /> Entreguei
              </Button>
            ) : null}
            {session.canCancelItems ? (
              <Button
                variant="outline"
                className="text-error h-14 text-base"
                onClick={() => setCancelling(true)}
              >
                <X aria-hidden="true" /> Cancelar item
              </Button>
            ) : (
              <p className="text-text-secondary text-sm">
                Para cancelar um item já enviado, peça ao caixa ou ao gerente.
              </p>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
}

function TableChoices({
  groups,
  empty,
  disabled,
}: {
  groups: Array<{
    title: string;
    tables: Array<{ key: string; label: string; onPick: () => void }>;
  }>;
  empty: string;
  disabled: boolean;
}) {
  const [picked, setPicked] = useState<{ key: string; label: string; onPick: () => void } | null>(
    null,
  );
  const filled = groups.filter((group) => group.tables.length > 0);
  if (!filled.length) return <p className="text-text-secondary text-sm">{empty}</p>;
  return (
    <div className="space-y-4">
      {filled.map((group) => (
        <div key={group.title}>
          <h3 className="text-text-secondary mb-2 text-sm font-semibold">{group.title}</h3>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {group.tables.map((table) => (
              <button
                key={table.key}
                type="button"
                aria-pressed={picked?.key === table.key}
                onClick={() => setPicked(table)}
                className={cn(
                  'border-border-strong text-text-primary focus-visible:ring-brand-600 min-h-14 rounded-xl border px-2 font-bold wrap-anywhere focus-visible:ring-2 focus-visible:outline-none',
                  picked?.key === table.key && 'border-brand-600! bg-brand-50 text-brand-800',
                )}
              >
                {tableTitle(table.label)}
              </button>
            ))}
          </div>
        </div>
      ))}
      <Button
        className="h-14 w-full text-base"
        disabled={!picked || disabled}
        onClick={() => picked?.onPick()}
      >
        {disabled
          ? 'Mudando…'
          : picked
            ? `Confirmar ${tableTitle(picked.label)}`
            : 'Escolha a mesa'}
      </Button>
    </div>
  );
}

function BillScreen({
  session,
  onNavigate,
}: {
  session: WaiterSessionDto;
  onNavigate: (target: SessionTarget) => void;
}) {
  const { run, storeId } = useWaiter();
  const drafts = useDeviceOrders();
  const queryClient = useQueryClient();
  const { bill } = session;
  const unsent =
    linesCount(draftFor(drafts, session.sessionId).lines) +
    drafts.queue
      .filter((order) => order.sessionId === session.sessionId)
      .reduce((total, order) => total + linesCount(order.lines), 0);

  async function change(action: Promise<TableBillDto | null>) {
    const next = await action;
    if (!next) return false;
    queryClient.setQueryData<WaiterSessionDto>(
      waiterKeys.session(storeId, session.sessionId),
      (current) => current && { ...current, version: next.version, bill: next },
    );
    return true;
  }

  const { sessionId } = session;
  const subtitle = [
    tableTitle(session.tableLabel),
    ...bill.mergedLabels.map(tableTitle),
    session.guestCount ? peopleLabel(session.guestCount) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <ScreenHeader
        title="Fechar conta"
        subtitle={subtitle}
        onBack={() => onNavigate({ sessionId })}
      />
      <div className="mx-auto w-full max-w-3xl flex-1 space-y-3 px-4 pb-6">
        {unsent ? (
          <Notice
            action={
              <Button variant="outline" className="h-12" onClick={() => onNavigate({ sessionId })}>
                Ver comanda
              </Button>
            }
          >
            <strong>{itemsLabel(unsent)}</strong> ainda não{' '}
            {unsent === 1 ? 'foi enviado e não está' : 'foram enviados e não estão'} nesta conta.
          </Notice>
        ) : null}
        <TableBillPanel
          bill={bill}
          onUpdate={(input) => change(run('updateBill', { sessionId, ...input }))}
          onPay={(input) => change(run('pay', { sessionId, ...input }))}
          onCancelPayment={(paymentId) => change(run('cancelPayment', { sessionId, paymentId }))}
        />
      </div>
      <BottomBar>
        <p className="text-text-primary mb-2 flex items-baseline justify-between gap-3">
          Falta receber
          <strong className="text-lg">
            {formatCurrency(bill.remainingCents + bill.waitingCents)}
          </strong>
        </p>
        {!bill.canReceive && bill.consumptionCents > 0 ? (
          <Button
            className="h-14 w-full text-base"
            disabled={bill.sentToCashier || bill.settled || unsent > 0}
            onClick={async () => {
              const sent = await change(
                run('requestBill', {
                  sessionId,
                  people: bill.people,
                  expectedTotalCents: bill.totalCents,
                }),
              );
              if (sent) toast.success('Conta enviada para o caixa.');
            }}
          >
            {bill.settled
              ? 'Conta paga. O caixa fecha a mesa'
              : bill.sentToCashier
                ? 'Conta enviada para o caixa'
                : 'Enviar conta para o caixa'}
          </Button>
        ) : (
          <>
            {bill.closeBlockedReason ? (
              <p className="text-text-secondary mb-2 text-sm">{bill.closeBlockedReason}</p>
            ) : null}
            <ConfirmDialog
              title={`Fechar a ${tableTitle(session.tableLabel)}?`}
              description="O atendimento termina e a mesa fica livre."
              confirmLabel="Fechar mesa"
              pendingLabel="Fechando…"
              onConfirm={async () => {
                const closed = await run('close', {
                  sessionId,
                  expectedVersion: session.version,
                });
                if (!closed) return false;
                toast.success('Mesa fechada.');
                onNavigate('tables');
                return true;
              }}
              trigger={
                <Button
                  className="h-14 w-full text-base"
                  disabled={bill.closeBlockedReason !== null || unsent > 0}
                >
                  Fechar mesa
                </Button>
              }
            />
          </>
        )}
      </BottomBar>
    </>
  );
}
