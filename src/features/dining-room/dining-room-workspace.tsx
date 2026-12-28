'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  Bell,
  Check,
  Clock3,
  Loader2,
  ReceiptText,
  RefreshCw,
  Store,
  Utensils,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Textarea } from '@/components/ui/textarea';
import {
  closeDiningSessionAction,
  receiveDiningBillAction,
  resolveDiningServiceRequestAction,
  transferDiningSessionAction,
} from '@/features/dining-room/actions';
import { DiningSessionBill } from '@/features/dining-room/dining-session-bill';
import { acceptOrderAction, completeOrderAction } from '@/features/orders/admin-actions';
import {
  diningRoomQueryKeys,
  useDiningRoom,
  useDiningSessionDetail,
} from '@/hooks/use-dining-room';
import { useOrderNotificationSound } from '@/hooks/use-order-notification-sound';
import { useOrderRealtime } from '@/hooks/use-order-realtime';
import { invalidateDiningRoomData, invalidateOperationalOrderData } from '@/lib/query/invalidation';
import { formatCurrency } from '@/lib/utils';
import type {
  DiningRoomSnapshotDto,
  DiningRoomTableDto,
  DiningSessionDetailDto,
} from '@/types/dining-room';
import type { TablePaymentMethod } from '@/types/table-bill';

type RoomFilter = 'ALL' | 'OPEN' | 'ATTENTION' | 'BILL';

function elapsedLabel(start: string | null, nowMs: number) {
  if (!start) return null;
  const minutes = Math.max(0, Math.floor((nowMs - new Date(start).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 48) return `${Math.floor(hours / 24)} dias`;
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}min` : `${hours}h`;
}

function statePresentation(table: DiningRoomTableDto) {
  if (!table.isActive && table.state === 'FREE') {
    return { label: 'Desativada', variant: 'secondary' as const, icon: Store };
  }
  if (table.state === 'ASSISTANCE') {
    return { label: 'Precisa de atendimento', variant: 'warning' as const, icon: Bell };
  }
  if (table.state === 'BILL') {
    return { label: 'Conta solicitada', variant: 'default' as const, icon: ReceiptText };
  }
  if (table.isStale) {
    return { label: 'Esquecida aberta', variant: 'warning' as const, icon: Clock3 };
  }
  if (table.readyOrderCount > 0) {
    return { label: 'Pronto para servir', variant: 'warning' as const, icon: Utensils };
  }
  if (table.newOrderCount > 0) {
    return { label: 'Pedido novo', variant: 'warning' as const, icon: Bell };
  }
  if (table.state === 'OPEN') {
    return { label: 'Em atendimento', variant: 'success' as const, icon: Utensils };
  }
  return { label: 'Livre', variant: 'secondary' as const, icon: Check };
}

function needsAttention(table: DiningRoomTableDto) {
  return (
    table.state === 'ASSISTANCE' ||
    table.state === 'BILL' ||
    table.isStale ||
    table.newOrderCount > 0 ||
    table.readyOrderCount > 0
  );
}

/** Quem espera há mais tempo vem primeiro; mesa esquecida não passa na frente de cliente. */
function byWaitingTime(left: DiningRoomTableDto, right: DiningRoomTableDto) {
  if (left.isStale !== right.isStale) return left.isStale ? 1 : -1;
  return (
    Date.parse(left.waitingSince ?? '9999-12-31') -
      Date.parse(right.waitingSince ?? '9999-12-31') || left.sortOrder - right.sortOrder
  );
}

function progressLabels(table: DiningRoomTableDto) {
  const count = (value: number, one: string, many: string) =>
    value > 0 ? [`${value} ${value === 1 ? one : many}`] : [];
  return [
    ...count(table.newOrderCount, 'pedido novo', 'pedidos novos'),
    ...count(table.preparingOrderCount, 'em preparo', 'em preparo'),
    ...count(table.readyOrderCount, 'pronto para servir', 'prontos para servir'),
  ];
}

/** Identifica cada motivo de aviso para tocar o som uma única vez. */
function attentionKeys(tables: readonly DiningRoomTableDto[]) {
  return tables.flatMap((table) => [
    ...(table.openRequest ? [`request:${table.openRequest.id}`] : []),
    ...Array.from(
      { length: table.newOrderCount },
      (_, index) => `new:${table.sessionId}:${table.orderCount - index}`,
    ),
    ...Array.from(
      { length: table.readyOrderCount },
      (_, index) => `ready:${table.sessionId}:${index}`,
    ),
  ]);
}

function RoomTableCard({
  table,
  nowMs,
  busy,
  onOpen,
  onResolve,
}: {
  table: DiningRoomTableDto;
  nowMs: number;
  busy: boolean;
  onOpen: () => void;
  onResolve: () => void;
}) {
  const presentation = statePresentation(table);
  const Icon = presentation.icon;
  const elapsed = elapsedLabel(table.openedAt, nowMs);
  const waiting = elapsedLabel(table.waitingSince, nowMs);
  const progress = progressLabels(table);
  return (
    <article className="border-border bg-surface rounded-xl border p-4">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-text-primary text-lg font-bold break-words">{table.label}</h3>
          <Badge variant={presentation.variant} className="mt-2 gap-1.5 whitespace-normal">
            <Icon aria-hidden="true" className="h-3.5 w-3.5" />
            {presentation.label}
          </Badge>
        </div>
        {elapsed ? (
          <span className="text-text-secondary flex shrink-0 items-center gap-1 text-sm">
            <Clock3 aria-hidden="true" className="h-4 w-4" />
            <span className="sr-only">Mesa aberta há</span> {elapsed}
          </span>
        ) : null}
      </div>
      {waiting && !table.isStale ? (
        <p className="text-text-primary mt-3 text-sm font-semibold">Esperando há {waiting}</p>
      ) : null}
      {progress.length ? (
        <p className="text-text-secondary mt-1 text-sm">{progress.join(' · ')}</p>
      ) : null}
      {table.waitingPixCents > 0 ? (
        <p className="text-text-primary mt-1 text-sm font-semibold">
          Confirme {formatCurrency(table.waitingPixCents)} em Pix
        </p>
      ) : null}
      {table.needsPresenceCheck ? (
        <p className="text-text-primary mt-1 text-sm">
          Primeiro pedido da mesa: confira se há alguém nela.
        </p>
      ) : null}
      <dl className="border-border mt-4 grid grid-cols-2 gap-3 border-t pt-3 text-sm">
        <div>
          <dt className="text-text-muted">Total</dt>
          <dd className="text-text-primary font-mono font-bold">
            {formatCurrency(table.totalConsideredCents)}
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Falta receber</dt>
          <dd className="text-text-primary font-mono font-bold">
            {formatCurrency(table.pendingCents)}
          </dd>
        </div>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        {table.openRequest?.type === 'BILL' ? (
          <Button type="button" aria-label={`Receber conta de ${table.label}`} onClick={onOpen}>
            <ReceiptText aria-hidden="true" /> Receber conta
          </Button>
        ) : table.openRequest ? (
          <Button
            type="button"
            disabled={busy}
            aria-label={`Atender chamado de ${table.label}`}
            onClick={onResolve}
          >
            {busy ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Check aria-hidden="true" />
            )}
            Atender chamado
          </Button>
        ) : null}
        {table.openRequest?.type !== 'BILL' ? (
          <Button
            type="button"
            variant={table.openRequest ? 'outline' : 'default'}
            aria-label={`Abrir ${table.label}`}
            onClick={onOpen}
          >
            Abrir mesa
          </Button>
        ) : null}
      </div>
    </article>
  );
}

/** Mesa que segue sem pendência: uma linha basta, e o celular mostra várias de uma vez. */
function OpenTableRow({
  table,
  nowMs,
  onOpen,
}: {
  table: DiningRoomTableDto;
  nowMs: number;
  onOpen: () => void;
}) {
  const elapsed = elapsedLabel(table.openedAt, nowMs);
  return (
    <li className="border-border bg-surface flex items-center justify-between gap-3 rounded-xl border px-4 py-3">
      <div className="min-w-0">
        <h3 className="text-text-primary font-bold break-words">{table.label}</h3>
        <p className="text-text-secondary text-sm">
          {[elapsed ? `Aberta há ${elapsed}` : null, ...progressLabels(table)]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="text-text-primary text-sm">
          {table.mergedIntoLabel
            ? `Junto com ${table.mergedIntoLabel}`
            : table.pendingCents > 0
              ? `Falta receber ${formatCurrency(table.pendingCents)}`
              : `${formatCurrency(table.totalConsideredCents)} pagos`}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        className="shrink-0"
        aria-label={`Abrir ${table.label}`}
        onClick={onOpen}
      >
        Abrir
      </Button>
    </li>
  );
}

export function DiningRoomWorkspace({
  storeId,
  authorizationScope,
  initialSnapshot,
  initialFilter = 'ALL',
  initialTableId,
}: {
  storeId: string;
  authorizationScope: string;
  initialSnapshot: DiningRoomSnapshotDto;
  initialFilter?: RoomFilter;
  /** Mesa que já abre na tela, vinda do PDV. */
  initialTableId?: string;
}) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<RoomFilter>(initialFilter);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    () =>
      initialSnapshot.tables.find((table) => table.tableId === initialTableId)?.sessionId ?? null,
  );
  const [nowMs, setNowMs] = useState(() => Date.parse(initialSnapshot.generatedAt));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [destinationTableId, setDestinationTableId] = useState('');
  const [confirmingTransfer, setConfirmingTransfer] = useState(false);
  const [staleReason, setStaleReason] = useState('');

  const invalidateRoom = () => {
    void invalidateDiningRoomData(queryClient, storeId);
  };
  const invalidateOperationalData = () => {
    void invalidateOperationalOrderData(queryClient, { storeId });
  };
  const realtimeState = useOrderRealtime(storeId, {
    onNewOrder: invalidateOperationalData,
    onOrderUpdated: invalidateOperationalData,
    onPaymentUpdated: invalidateOperationalData,
    onDiningRoomUpdated: invalidateRoom,
    onReconcileRequired: invalidateOperationalData,
  });
  const room = useDiningRoom(storeId, authorizationScope, initialSnapshot, realtimeState);
  const detail = useDiningSessionDetail(storeId, authorizationScope, selectedSessionId);
  const snapshot = room.data;
  const openRequests = (detail.data?.requests ?? []).filter((request) => request.status === 'OPEN');
  // Mesma preferência de som da Central de pedidos.
  const sound = useOrderNotificationSound(`${authorizationScope}:${storeId}`, {
    warnWhenBlocked: true,
  });
  const seenAttention = useRef<Set<string> | null>(null);
  const announceAttention = useEffectEvent((tables: readonly DiningRoomTableDto[]) => {
    const keys = attentionKeys(tables);
    const seen = seenAttention.current;
    seenAttention.current = new Set(keys);
    if (seen && keys.some((key) => !seen.has(key))) void sound.play();
  });

  useEffect(() => {
    announceAttention(snapshot.tables);
  }, [snapshot.tables]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const attention = useMemo(
    () => snapshot.tables.filter(needsAttention).toSorted(byWaitingTime),
    [snapshot.tables],
  );
  const listed =
    filter === 'BILL' ? attention.filter((table) => table.state === 'BILL') : attention;
  const open = useMemo(
    () => snapshot.tables.filter((table) => table.state === 'OPEN' && !needsAttention(table)),
    [snapshot.tables],
  );
  const free = useMemo(
    () => snapshot.tables.filter((table) => table.state === 'FREE'),
    [snapshot.tables],
  );

  async function resolveRequest(request: NonNullable<DiningRoomTableDto['openRequest']>) {
    setBusyId(request.id);
    try {
      const result = await resolveDiningServiceRequestAction(storeId, {
        requestId: request.id,
        expectedVersion: request.version,
      });
      if (!result.success) {
        toast.error(result.error.message);
        invalidateRoom();
        return;
      }
      toast.success(
        request.type === 'ASSISTANCE' ? 'Chamado atendido.' : 'Aviso de conta dispensado.',
      );
      invalidateRoom();
    } catch {
      toast.error('Não foi possível atualizar a solicitação. Tente novamente.');
      invalidateRoom();
    } finally {
      setBusyId(null);
    }
  }

  async function receiveBill(orders: DiningSessionDetailDto['orders'], method: TablePaymentMethod) {
    if (!detail.data) return false;
    setBusyId('receive');
    try {
      const result = await receiveDiningBillAction(storeId, {
        sessionId: detail.data.sessionId,
        method,
        orders: orders.map((order) => ({ orderId: order.id, expectedVersion: order.version })),
      });
      if (!result.success) {
        toast.error(result.error.message);
        return false;
      }
      toast.success(
        result.data.settled
          ? `${formatCurrency(result.data.receivedCents)} recebidos. A conta está paga.`
          : `${formatCurrency(result.data.receivedCents)} recebidos. Ainda falta valor nesta mesa.`,
      );
      return true;
    } catch {
      toast.error('Não foi possível confirmar o recebimento. Confira a conta e tente novamente.');
      return false;
    } finally {
      setBusyId(null);
      invalidateOperationalData();
    }
  }

  async function runOrderAction(order: DiningSessionDetailDto['orders'][number]) {
    if (!order.nextAction) return;
    const serving = order.nextAction === 'SERVE';
    setBusyId(`order:${order.id}`);
    try {
      const result = await (serving ? completeOrderAction : acceptOrderAction)({
        orderId: order.id,
        expectedVersion: order.version,
        expectedStoreId: storeId,
      });
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success(
        serving
          ? `Pedido #${order.orderNumber} servido.`
          : `Pedido #${order.orderNumber} aceito e enviado para a cozinha.`,
      );
    } catch {
      toast.error('Não foi possível atualizar o pedido. Tente novamente.');
    } finally {
      setBusyId(null);
      invalidateOperationalData();
    }
  }

  const closesStale = Boolean(
    detail.data && detail.data.isStale && !detail.data.closeEvaluation.canClose,
  );

  async function closeSession() {
    if (!detail.data) return false;
    setBusyId(`close:${detail.data.sessionId}`);
    try {
      const result = await closeDiningSessionAction(storeId, {
        sessionId: detail.data.sessionId,
        expectedVersion: detail.data.version,
        staleReason: closesStale ? staleReason.trim() : undefined,
      });
      if (!result.success) {
        toast.error(result.error.message);
        invalidateRoom();
        return false;
      }
      toast.success('Mesa fechada e disponível para um novo atendimento.');
      setSelectedSessionId(null);
      invalidateRoom();
      return true;
    } catch {
      toast.error('Não foi possível fechar a mesa. Tente novamente.');
      invalidateRoom();
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function transferSession() {
    if (!detail.data || !destinationTableId) return;
    setBusyId(`transfer:${detail.data.sessionId}`);
    try {
      const result = await transferDiningSessionAction(storeId, {
        sessionId: detail.data.sessionId,
        destinationTableId,
        expectedVersion: detail.data.version,
      });
      if (!result.success) {
        toast.error(result.error.message);
        setConfirmingTransfer(false);
        invalidateRoom();
        return;
      }
      toast.success(`Atendimento transferido para ${result.data.tableLabel}.`);
      setConfirmingTransfer(false);
      invalidateRoom();
    } catch {
      toast.error('Não foi possível transferir a mesa. Tente novamente.');
      invalidateRoom();
    } finally {
      setBusyId(null);
    }
  }

  const showAttention = filter !== 'OPEN';
  const showOpen = filter === 'ALL' || filter === 'OPEN';
  const showFree = filter === 'ALL';

  function selectSession(sessionId: string | null) {
    setDestinationTableId('');
    setConfirmingTransfer(false);
    setStaleReason('');
    setSelectedSessionId(sessionId);
  }

  return (
    <div className="mx-auto w-full max-w-[92rem] space-y-7 px-4 py-6 sm:px-6 lg:px-8">
      <header className="border-border flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-text-primary text-3xl font-bold tracking-[-0.025em]">
            Salão
          </h1>
          <p className="text-text-secondary mt-2 max-w-[65ch]">
            {snapshot.totals.open} de {snapshot.totals.tables} mesas em atendimento ·{' '}
            {attention.length} {attention.length === 1 ? 'precisa' : 'precisam'} de atenção
          </p>
        </div>
        <div className="text-text-secondary flex items-center gap-2 text-sm">
          <span className="flex items-center gap-2" role="status">
            <span
              className={`h-2.5 w-2.5 rounded-full ${realtimeState === 'connected' ? 'bg-success' : 'bg-warning'}`}
              aria-hidden="true"
            />
            {realtimeState === 'connected'
              ? 'Atualização em tempo real'
              : 'Atualização automática ativa'}
          </span>
          <Button
            type="button"
            variant="ghost"
            aria-pressed={sound.enabled}
            disabled={sound.isActivating}
            onClick={() => void sound.toggle()}
          >
            {sound.enabled ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
            {sound.enabled ? 'Som ligado' : 'Ligar som'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label="Atualizar salão"
            onClick={() => void room.refetch()}
            disabled={room.isFetching}
          >
            <RefreshCw className={room.isFetching ? 'animate-spin' : ''} aria-hidden="true" />
          </Button>
        </div>
      </header>

      {sound.error ? (
        <p className="bg-warning-light text-text-primary rounded-xl p-4 text-sm" role="status">
          {sound.error}
        </p>
      ) : null}

      {!snapshot.enabledForNewOrders ? (
        <div className="bg-warning-light text-text-primary rounded-xl p-4 text-sm" role="status">
          Novos pedidos por QR estão desativados. Atendimentos existentes continuam disponíveis para
          conclusão.
        </div>
      ) : null}

      <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filtrar mesas">
        {(
          [
            ['ALL', 'Todas'],
            ['OPEN', 'Em atendimento'],
            ['ATTENTION', 'Atenção'],
            ['BILL', 'Contas para receber'],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            type="button"
            variant={filter === value ? 'default' : 'outline'}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label}
          </Button>
        ))}
      </div>

      {room.isError ? (
        <section className="border-error/30 bg-error-light rounded-xl border p-5" role="alert">
          <h2 className="text-text-primary font-bold">Não foi possível atualizar o salão</h2>
          <p className="text-text-secondary mt-1 text-sm">
            A última visão segura continua na tela. Tente novamente.
          </p>
          <Button type="button" className="mt-4" onClick={() => void room.refetch()}>
            Tentar novamente
          </Button>
        </section>
      ) : null}

      {snapshot.totals.tables === 0 ? (
        <section className="border-border bg-surface rounded-xl border p-5">
          <h2 className="text-text-primary font-bold">Nenhuma mesa configurada</h2>
          <p className="text-text-secondary mt-1 text-sm">
            Um proprietário ou gerente pode cadastrar mesas em Minha loja → Mesas e QR Code.
          </p>
        </section>
      ) : null}

      {showAttention ? (
        <section aria-labelledby="room-attention-title">
          <div className="mb-3 flex items-center gap-2">
            <Bell className="text-warning h-5 w-5" aria-hidden="true" />
            <h2 id="room-attention-title" className="text-text-primary text-xl font-bold">
              {filter === 'BILL' ? 'Contas para receber' : 'Precisa de você agora'}
            </h2>
            <Badge variant="warning">{listed.length}</Badge>
          </div>
          {listed.length ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {listed.map((table) => (
                <RoomTableCard
                  key={table.tableId}
                  table={table}
                  nowMs={nowMs}
                  busy={busyId === table.openRequest?.id}
                  onOpen={() => selectSession(table.sessionId)}
                  onResolve={() => table.openRequest && void resolveRequest(table.openRequest)}
                />
              ))}
            </div>
          ) : (
            <p className="bg-success-light text-text-primary rounded-xl p-4 text-sm">
              {filter === 'BILL'
                ? 'Nenhuma conta para receber agora.'
                : 'Nenhuma mesa pediu atenção agora.'}
            </p>
          )}
        </section>
      ) : null}

      {showOpen ? (
        <section aria-labelledby="room-open-title">
          <div className="mb-3 flex items-center gap-2">
            <Utensils className="text-success h-5 w-5" aria-hidden="true" />
            <h2 id="room-open-title" className="text-text-primary text-xl font-bold">
              Em atendimento
            </h2>
            <Badge variant="success">{open.length}</Badge>
          </div>
          {open.length ? (
            <ul className="grid gap-2 md:grid-cols-2 md:gap-3 xl:grid-cols-3">
              {open.map((table) => (
                <OpenTableRow
                  key={table.tableId}
                  table={table}
                  nowMs={nowMs}
                  onOpen={() => selectSession(table.sessionId)}
                />
              ))}
            </ul>
          ) : (
            <p className="bg-surface-secondary text-text-secondary rounded-xl p-4 text-sm">
              Nenhuma outra mesa está em atendimento.
            </p>
          )}
        </section>
      ) : null}

      {showFree ? (
        <section aria-labelledby="room-free-title">
          <div className="mb-3 flex items-center gap-2">
            <Check className="text-text-muted h-5 w-5" aria-hidden="true" />
            <h2 id="room-free-title" className="text-text-primary text-xl font-bold">
              Livres
            </h2>
            <Badge variant="secondary">{free.length}</Badge>
          </div>
          {free.length ? (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
              {free.map((table) => (
                <li
                  key={table.tableId}
                  className="border-border bg-surface flex min-h-11 flex-wrap items-center justify-between gap-x-3 rounded-lg border px-3 py-2"
                >
                  <span className="text-text-primary min-w-0 font-semibold break-words">
                    {table.label}
                  </span>
                  {table.isActive ? null : (
                    <span className="text-text-muted shrink-0 text-sm">Desativada</span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <Dialog.Root
        open={Boolean(selectedSessionId)}
        onOpenChange={(openState) => {
          if (!openState) selectSession(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="bg-tinta/55 fixed inset-0 z-50" />
          <Dialog.Content className="bg-surface fixed inset-y-0 right-0 z-50 w-full max-w-[38rem] overflow-y-auto p-5 shadow-xl focus:outline-none sm:p-7">
            <div className="border-border flex items-start justify-between gap-4 border-b pb-5">
              <div className="min-w-0">
                <Dialog.Title className="font-display text-text-primary text-2xl font-bold break-words">
                  {detail.data?.table.label ?? 'Carregando mesa…'}
                </Dialog.Title>
                <Dialog.Description className="text-text-secondary mt-1 text-sm">
                  {detail.data
                    ? `Em atendimento há ${elapsedLabel(detail.data.openedAt, nowMs)}`
                    : 'Buscando o atendimento atual.'}
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Fechar detalhe da mesa"
                >
                  <X aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </div>

            {detail.isLoading ? (
              <div className="space-y-3 py-6" role="status" aria-label="Carregando detalhe da mesa">
                <div className="bg-surface-secondary h-20 animate-pulse rounded-xl" />
                <div className="bg-surface-secondary h-32 animate-pulse rounded-xl" />
                <div className="bg-surface-secondary h-20 animate-pulse rounded-xl" />
              </div>
            ) : detail.isError || !detail.data ? (
              <div className="py-8" role="alert">
                <p className="text-text-primary font-semibold">Não foi possível abrir esta mesa.</p>
                <Button type="button" className="mt-4" onClick={() => void detail.refetch()}>
                  Tentar novamente
                </Button>
              </div>
            ) : (
              <div className="divide-border divide-y">
                {detail.data.mergedIntoLabel || detail.data.bill?.mergedLabels.length ? (
                  <p className="bg-info-light text-text-primary mt-5 rounded-xl p-4 text-sm">
                    {detail.data.mergedIntoLabel
                      ? `Mesa junta com ${detail.data.mergedIntoLabel}. A conta e os pedidos estão lá.`
                      : `Também atende: ${detail.data.bill!.mergedLabels.join(', ')}.`}
                  </p>
                ) : null}
                {openRequests.length ? (
                  <section className="py-6" aria-labelledby="session-requests-title">
                    <h2 id="session-requests-title" className="text-text-primary text-lg font-bold">
                      Chamados
                    </h2>
                    <ul className="mt-3 space-y-3">
                      {openRequests.map((request) => (
                        <li
                          key={request.id}
                          className="bg-warning-light flex flex-wrap items-center justify-between gap-3 rounded-xl p-4"
                        >
                          <span className="text-text-primary text-sm">
                            <strong className="block">
                              {request.type === 'ASSISTANCE'
                                ? 'Pediu atendimento'
                                : 'Pediu a conta'}
                            </strong>
                            há {elapsedLabel(request.createdAt, nowMs)}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busyId !== null}
                            onClick={() => void resolveRequest(request)}
                          >
                            {busyId === request.id ? (
                              <Loader2 className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Check aria-hidden="true" />
                            )}
                            {request.type === 'ASSISTANCE'
                              ? 'Marcar como atendido'
                              : 'Dispensar aviso'}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                <DiningSessionBill
                  key={detail.data.sessionId}
                  storeId={storeId}
                  detail={detail.data}
                  busyId={busyId}
                  onReceive={receiveBill}
                  onOrderAction={(order) => void runOrderAction(order)}
                  onBillChange={(bill) => {
                    if (bill) {
                      queryClient.setQueryData<DiningSessionDetailDto>(
                        diningRoomQueryKeys.detail(storeId, authorizationScope, selectedSessionId),
                        (current) => current && { ...current, bill },
                      );
                    }
                    invalidateOperationalData();
                  }}
                />

                <section className="py-6" aria-labelledby="session-transfer-title">
                  <h2 id="session-transfer-title" className="text-text-primary text-lg font-bold">
                    Transferir mesa
                  </h2>
                  <p className="text-text-secondary mt-1 text-sm">
                    O histórico preserva a mesa original; Central e KDS passam a mostrar a nova
                    mesa.
                  </p>
                  {detail.data.transferDestinations.length ? (
                    <div className="mt-4 space-y-3">
                      <label
                        className="text-text-primary block text-sm font-medium"
                        htmlFor="destination-table"
                      >
                        Mesa de destino
                      </label>
                      <select
                        id="destination-table"
                        value={destinationTableId}
                        onChange={(event) => {
                          setDestinationTableId(event.target.value);
                          setConfirmingTransfer(false);
                        }}
                        className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 min-h-11 w-full rounded-lg border px-3 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                      >
                        <option value="">Selecione uma mesa livre</option>
                        {detail.data.transferDestinations.map((table) => (
                          <option key={table.id} value={table.id}>
                            {table.label}
                          </option>
                        ))}
                      </select>
                      {!confirmingTransfer ? (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={!destinationTableId}
                          onClick={() => setConfirmingTransfer(true)}
                        >
                          <ArrowRightLeft aria-hidden="true" /> Transferir mesa
                        </Button>
                      ) : (
                        <div
                          className="bg-warning-light rounded-xl p-4"
                          role="group"
                          aria-labelledby="transfer-confirm-title"
                        >
                          <strong id="transfer-confirm-title" className="text-text-primary">
                            Confirmar transferência?
                          </strong>
                          <p className="text-text-secondary mt-1 text-sm">
                            A equipe verá a mesa de destino imediatamente.
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <Button
                              type="button"
                              disabled={busyId === `transfer:${detail.data.sessionId}`}
                              onClick={() => void transferSession()}
                            >
                              {busyId === `transfer:${detail.data.sessionId}` ? (
                                <Loader2 className="animate-spin" aria-hidden="true" />
                              ) : (
                                <ArrowRightLeft aria-hidden="true" />
                              )}{' '}
                              Confirmar transferência
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => setConfirmingTransfer(false)}
                            >
                              Cancelar
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-text-muted mt-3 text-sm">
                      Não há outra mesa ativa e livre agora.
                    </p>
                  )}
                </section>

                <section className="py-6" aria-labelledby="session-close-title">
                  <h2 id="session-close-title" className="text-text-primary text-lg font-bold">
                    Encerrar atendimento
                  </h2>
                  <p className="text-text-secondary mt-1 text-sm">
                    Feche a mesa depois de servir os pedidos, receber a conta e atender os chamados.
                  </p>
                  {!detail.data.closeEvaluation.canClose ? (
                    <p
                      className="bg-warning-light text-text-primary mt-3 rounded-lg p-3 text-sm"
                      role="status"
                    >
                      {detail.data.closeEvaluation.message}
                    </p>
                  ) : null}
                  {closesStale ? (
                    <div className="mt-4 space-y-2">
                      <p id="stale-close-help" className="text-text-secondary text-sm">
                        Esta mesa está há horas sem pedido nem chamado. Você pode encerrar mesmo
                        assim: os pedidos e valores pendentes continuam na Central de pedidos.
                      </p>
                      <label
                        className="text-text-primary block text-sm font-medium"
                        htmlFor="stale-close-reason"
                      >
                        Motivo do encerramento
                      </label>
                      <Textarea
                        id="stale-close-reason"
                        aria-describedby="stale-close-help"
                        value={staleReason}
                        maxLength={200}
                        placeholder="Ex.: esqueceram de fechar a mesa ontem"
                        onChange={(event) => setStaleReason(event.target.value)}
                      />
                    </div>
                  ) : null}
                  <ConfirmDialog
                    trigger={
                      <Button
                        type="button"
                        className="mt-4"
                        disabled={
                          (closesStale
                            ? staleReason.trim().length < 3
                            : !detail.data.closeEvaluation.canClose) || busyId !== null
                        }
                      >
                        <Check aria-hidden="true" />{' '}
                        {closesStale ? 'Encerrar mesa esquecida' : 'Fechar mesa'}
                      </Button>
                    }
                    title={`${closesStale ? 'Encerrar' : 'Fechar'} ${detail.data.table.label}?`}
                    description={
                      closesStale
                        ? 'A mesa fica livre e o próximo pedido abre outra conta. As pendências continuam na Central de pedidos.'
                        : 'O atendimento termina e a mesa fica livre. O próximo pedido abre outra conta.'
                    }
                    confirmLabel={closesStale ? 'Encerrar atendimento' : 'Fechar agora'}
                    pendingLabel="Fechando…"
                    onConfirm={closeSession}
                  />
                </section>
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
