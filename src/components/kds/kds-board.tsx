'use client';

/*
 * KDS-RAIL-V1
 * THESIS: uma passagem de comandas legível sob pressão, sem kanban genérico ou estado paralelo.
 * OWN-WORLD: Papel/Tinta com Kraft, Azulejo e Erva por etapa; Pimenta somente para ação.
 * STORY: ver o mais antigo, ler restrições, avançar uma etapa e confiar na sincronização.
 * FIRST VIEWPORT: cabeçalho compacto e três trilhos; número, tempo, itens e uma ação por ticket.
 * FORM: pass-through de cozinha aprovado no protótipo 1440/1024/390.
 * FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, and DESIGN.md
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import Link from 'next/link';
import {
  unstable_isUnrecognizedActionError as isUnrecognizedActionError,
  useRouter,
} from 'next/navigation';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Expand,
  LogOut,
  Moon,
  ClockPlus,
  PackageX,
  RefreshCw,
  Rows3,
  Store,
  Sun,
  TriangleAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { toast } from 'sonner';

import { PratocaLogo } from '@/components/brand/pratoca-logo';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { SignOutButton } from '@/components/dashboard/sign-out-button';
import { KdsCancelledCard } from '@/components/kds/kds-cancelled-card';
import { KdsClockProvider, useCreateKdsClock } from '@/components/kds/kds-clock';
import { KdsLaneTab } from '@/components/kds/kds-lane-tab';
import { KdsOrderCard } from '@/components/kds/kds-order-card';
import { KdsSyncBanner } from '@/components/kds/kds-sync-banner';
import { InstallAppButton } from '@/components/pwa/install-app-button';
import { KDS_LANES, applyConfirmedKdsTransition, getKdsLaneEntries } from '@/domain/orders/kds';
import {
  markOrderReadyAction,
  startOrderPreparationAction,
  undoLastOrderTransitionAction,
} from '@/features/orders/admin-actions';
import { OptionStockSheet } from '@/features/catalog/components/option-stock-sheet';
import { ExtraPrepSheet } from '@/features/stores/components/extra-prep-sheet';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import type { ExtraPrepSummaryDto } from '@/types/extra-prep';
import { useAcknowledgedIds } from '@/hooks/use-acknowledged-ids';
import { useKdsAlerts } from '@/hooks/use-kds-alerts';
import { useKdsOrders, kdsQueryKeys } from '@/hooks/use-kds-orders';
import { useDeviceFlag } from '@/hooks/use-device-flag';
import { useDeviceTheme } from '@/hooks/use-device-theme';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useOrderNotificationSound } from '@/hooks/use-order-notification-sound';
import { NotificationBell } from '@/features/notifications/components/notification-bell';
import { useOrderRealtime, type OrderRealtimeState } from '@/hooks/use-order-realtime';
import { useScreenWakeLock } from '@/hooks/use-screen-wake-lock';
import { invalidateOperationalOrderData } from '@/lib/query/invalidation';
import { cn } from '@/lib/utils';
import { isTimeoutError, withTimeout } from '@/lib/with-timeout';
import type { KdsCancelledOrderDTO, KdsLaneKey, KdsOrderDTO, KdsSnapshotDTO } from '@/types/kds';

const LANE_META: Record<
  KdsLaneKey,
  { title: string; description: string; icon: typeof ClipboardList }
> = {
  TODO: { title: 'A fazer', description: 'Pedidos confirmados', icon: ClipboardList },
  MAKING: { title: 'Em preparo', description: 'Mais antigos primeiro', icon: ChefHat },
  READY: { title: 'Prontos', description: 'Aguardando retirada ou saída', icon: CheckCircle2 },
};

const REALTIME_PRESENTATION: Record<OrderRealtimeState, { label: string; tone: string }> = {
  unavailable: { label: 'Atualização automática', tone: 'info' },
  connecting: { label: 'Conectando…', tone: 'warning' },
  connected: { label: 'Em tempo real', tone: 'success' },
  degraded: { label: 'Conexão degradada', tone: 'warning' },
};

/** Alvo de toque de 44 px: o padrão do aviso é pequeno demais para a cozinha. */
const TOAST_ACTION_STYLE = { minHeight: '2.75rem', paddingInline: '1rem', fontSize: '0.9375rem' };

/** Prazo para o servidor confirmar uma mudança antes de liberar o botão e avisar. */
const KDS_MUTATION_TIMEOUT_MS = 15_000;

/** O servidor aceita desfazer por 2 min; a folga evita oferecer um botão que já vai falhar. */
const KDS_UNDO_WINDOW_MS = 110_000;

/** Depois que um cartão sai, o seguinte sobe para o mesmo lugar: o segundo toque não vale. */
const ECHO_TAP_MS = 1_000;
const ECHO_TAP_RADIUS_PX = 120;

/** Mesmo limite do CSS que troca as três colunas por abas. */
const TABS_QUERY = '(max-width: 47.9375rem)';

function KdsBrand() {
  return (
    <>
      <PratocaLogo variant="symbol" tone="dark" alt="" />
      <span>
        <strong>{MERCHANT_BRAND_NAME}</strong>
        <span>Tela da cozinha</span>
      </span>
    </>
  );
}

export function KdsBoard({
  storeId,
  storeName,
  timeZone,
  authorizationScope,
  initialSnapshot,
  outToday = 0,
  extraPrep = null,
  kitchenOnly,
}: {
  storeId: string;
  storeName: string;
  timeZone: string;
  authorizationScope: string;
  initialSnapshot: KdsSnapshotDTO;
  /** Quantos adicionais estão em falta agora. */
  outToday?: number;
  extraPrep?: ExtraPrepSummaryDto | null;
  /** Quem só tem esta tela: sem volta ao painel, com troca de loja e saída na barra. */
  kitchenOnly?: { canSwitchStore: boolean };
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [stockOpen, setStockOpen] = useState(false);
  const [prepOpen, setPrepOpen] = useState(false);
  const minute = useMinuteClock();
  const extra = extraPrep && Date.parse(extraPrep.until) > minute ? extraPrep : null;
  // A cozinha fica aberta o turno inteiro: a tela não pode apagar sozinha.
  useScreenWakeLock();
  const [activeLane, setActiveLane] = useState<KdsLaneKey>('TODO');
  const [pendingOrderIds, setPendingOrderIds] = useState<Set<string>>(() => new Set());
  const [fullscreen, setFullscreen] = useState(false);
  const kdsTheme = useDeviceTheme('pedidolocal:kds-theme');
  const compact = useDeviceFlag('pedidolocal:kds-compact');
  const usesTabs = useMediaQuery(TABS_QUERY);
  const [announcement, setAnnouncement] = useState('');
  const [undoable, setUndoable] = useState<Record<string, { version: number; until: number }>>({});
  const cancelledNotices = useAcknowledgedIds(`pedidolocal:kds-cancelled:v1:${storeId}`);
  const online = useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
    () => true,
  );
  const movedTapsRef = useRef<{ x: number; y: number; at: number }[]>([]);
  const invalidateOperationalData = () => {
    void invalidateOperationalOrderData(queryClient, { storeId });
  };
  const realtimeState = useOrderRealtime(storeId, {
    onNewOrder: invalidateOperationalData,
    onOrderUpdated: invalidateOperationalData,
    onPaymentUpdated: invalidateOperationalData,
    onDiningRoomUpdated: invalidateOperationalData,
    onCatalogStockUpdated: () => router.refresh(),
    onReconcileRequired: invalidateOperationalData,
  });
  const orders = useKdsOrders(storeId, authorizationScope, initialSnapshot, realtimeState);
  const sound = useOrderNotificationSound(`kds:${storeId}`, {
    warnWhenBlocked: true,
    strong: true,
  });
  const snapshot = orders.data;
  const clock = useCreateKdsClock(
    new Date(initialSnapshot.updatedAt).getTime(),
    snapshot.updatedAt,
  );
  const realtime =
    orders.isError || !online
      ? { label: 'Sem sincronizar', tone: 'warning' }
      : REALTIME_PRESENTATION[realtimeState];

  useEffect(() => {
    const onFullscreenChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useKdsAlerts({
    snapshot,
    play: () => void sound.play(),
    onArrived: (arrived) =>
      setAnnouncement(
        arrived.length === 1
          ? `Novo pedido #${arrived[0].orderNumber} em A fazer.`
          : `${arrived.length} novos pedidos em A fazer.`,
      ),
    onCancelled: (order) => {
      if (cancelledNotices.isAcknowledged(order.id)) return;
      toast.error(
        order.lane === 'READY'
          ? `Pedido #${order.orderNumber} cancelado. Não entregue.`
          : `Pedido #${order.orderNumber} cancelado. Pare o preparo.`,
        { duration: 15_000 },
      );
    },
  });

  function rememberMovedTap(tap: { x: number; y: number }) {
    movedTapsRef.current = [...movedTapsRef.current.slice(-5), { ...tap, at: performance.now() }];
  }

  /** Segundo toque no lugar de um cartão que acabou de sair. O teclado (`detail` 0) não entra. */
  function isEchoTap(event: MouseEvent) {
    if (event.detail === 0) return false;
    const now = performance.now();
    return movedTapsRef.current.some(
      (tap) =>
        now - tap.at < ECHO_TAP_MS &&
        Math.hypot(tap.x - event.clientX, tap.y - event.clientY) < ECHO_TAP_RADIUS_PX,
    );
  }

  function setPending(orderId: string, pending: boolean) {
    setPendingOrderIds((current) => {
      const next = new Set(current);
      if (pending) next.add(orderId);
      else next.delete(orderId);
      return next;
    });
  }

  function acknowledgeCancelled(order: KdsCancelledOrderDTO, event: MouseEvent) {
    if (isEchoTap(event)) return;
    rememberMovedTap({ x: event.clientX, y: event.clientY });
    cancelledNotices.acknowledge(order.id);
  }

  async function refreshAll(orderId?: string) {
    await invalidateOperationalOrderData(queryClient, { storeId, orderId });
  }

  function applyServerTransition(input: {
    orderId: string;
    status: string;
    version: number;
    statusChangedAt: string;
  }) {
    queryClient.setQueryData<KdsSnapshotDTO>(
      kdsQueryKeys.snapshot(storeId, authorizationScope),
      (current) => (current ? applyConfirmedKdsTransition(current, input) : current),
    );
  }

  /** Espera a confirmação com prazo; se ela chegar atrasada, a tela confere de novo. */
  function confirmWithDeadline<T>(orderId: string, mutation: Promise<T>) {
    return withTimeout(mutation, KDS_MUTATION_TIMEOUT_MS, () => {
      const reconcile = () => void refreshAll(orderId);
      mutation.then(reconcile, reconcile);
    });
  }

  function reportMutationFailure(orderId: string, error: unknown) {
    if (isUnrecognizedActionError(error)) {
      toast.error('O sistema foi atualizado. Recarregue a tela para continuar.', {
        duration: 30_000,
        action: {
          label: 'Recarregar',
          onClick: () => window.location.reload(),
        },
        actionButtonStyle: TOAST_ACTION_STYLE,
      });
    } else if (isTimeoutError(error)) {
      toast.error('O servidor não respondeu. Confira a etapa do pedido antes de tentar de novo.', {
        duration: 15_000,
        action: { label: 'Recarregar', onClick: () => window.location.reload() },
        actionButtonStyle: TOAST_ACTION_STYLE,
      });
    } else {
      toast.error('Não foi possível atualizar o pedido. Verifique a conexão e tente novamente.');
    }
    // A mudança pode ter sido gravada mesmo sem a resposta chegar.
    void refreshAll(orderId);
  }

  async function undo(orderId: string, expectedVersion: number, event?: MouseEvent) {
    if (pendingOrderIds.has(orderId) || (event && isEchoTap(event))) return;
    const tap = event ? { x: event.clientX, y: event.clientY } : null;
    setPending(orderId, true);
    let result: Awaited<ReturnType<typeof undoLastOrderTransitionAction>>;
    try {
      result = await confirmWithDeadline(
        orderId,
        undoLastOrderTransitionAction({ orderId, expectedVersion, expectedStoreId: storeId }),
      );
    } catch (error) {
      reportMutationFailure(orderId, error);
      return;
    } finally {
      setPending(orderId, false);
    }
    if (!result.success) {
      toast.error(
        result.error.code === 'CONFLICT'
          ? 'Este pedido já foi atualizado em outro dispositivo.'
          : result.error.message,
      );
      await refreshAll(orderId);
      return;
    }
    if (tap) rememberMovedTap(tap);
    applyServerTransition(result.data);
    void refreshAll(orderId);
    toast.success('Alteração desfeita.');
  }

  async function advance(order: KdsOrderDTO, event: MouseEvent) {
    if (pendingOrderIds.has(order.id) || isEchoTap(event)) return;
    const tap = { x: event.clientX, y: event.clientY };
    setPending(order.id, true);
    try {
      const input = {
        orderId: order.id,
        expectedVersion: order.version,
        expectedStoreId: storeId,
      };
      const result = await confirmWithDeadline(
        order.id,
        order.status === 'CONFIRMED'
          ? startOrderPreparationAction(input)
          : markOrderReadyAction(input),
      );
      if (!result.success) {
        toast.error(
          result.error.code === 'CONFLICT'
            ? 'Este pedido já foi atualizado em outro dispositivo.'
            : result.error.message,
        );
        await refreshAll(order.id);
        return;
      }
      rememberMovedTap(tap);
      applyServerTransition(result.data);
      setUndoable((current) => ({
        ...Object.fromEntries(
          Object.entries(current).filter(([, change]) => change.until > clock.now()),
        ),
        [order.id]: { version: result.data.version, until: clock.now() + KDS_UNDO_WINDOW_MS },
      }));
      void refreshAll(order.id);
      if (result.data.notificationPending) {
        toast.warning('Pedido atualizado. A sincronização em tempo real está sendo repetida.');
      }
      toast.success(
        order.status === 'CONFIRMED'
          ? `Pedido #${order.orderNumber} em preparo.`
          : `Pedido #${order.orderNumber} pronto.`,
        {
          duration: 10_000,
          action: {
            label: 'Desfazer',
            onClick: () => void undo(order.id, result.data.version),
          },
          actionButtonStyle: TOAST_ACTION_STYLE,
        },
      );
    } catch (error) {
      reportMutationFailure(order.id, error);
    } finally {
      setPending(order.id, false);
    }
  }

  // Os cartões são memorizados: recebem sempre a mesma função, que chama a versão atual.
  const handlersRef = useRef({ advance, undo, acknowledgeCancelled });
  useEffect(() => {
    handlersRef.current = { advance, undo, acknowledgeCancelled };
  });
  const onAdvance = useCallback((order: KdsOrderDTO, event: MouseEvent) => {
    void handlersRef.current.advance(order, event);
  }, []);
  const onUndo = useCallback((order: KdsOrderDTO, event: MouseEvent) => {
    void handlersRef.current.undo(order.id, order.version, event);
  }, []);
  const onAcknowledge = useCallback((order: KdsCancelledOrderDTO, event: MouseEvent) => {
    handlersRef.current.acknowledgeCancelled(order, event);
  }, []);

  function selectLane(lane: KdsLaneKey, focus = false) {
    setActiveLane(lane);
    if (focus) requestAnimationFrame(() => document.getElementById(`kds-tab-${lane}`)?.focus());
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, lane: KdsLaneKey) {
    const index = KDS_LANES.indexOf(lane);
    const target =
      event.key === 'ArrowRight'
        ? KDS_LANES[(index + 1) % KDS_LANES.length]
        : event.key === 'ArrowLeft'
          ? KDS_LANES[(index - 1 + KDS_LANES.length) % KDS_LANES.length]
          : event.key === 'Home'
            ? KDS_LANES[0]
            : event.key === 'End'
              ? KDS_LANES.at(-1)
              : null;
    if (!target) return;
    event.preventDefault();
    selectLane(target, true);
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast.error('O navegador não permitiu abrir a tela cheia.');
    }
  }

  return (
    <KdsClockProvider clock={clock}>
      <div
        className="kds-workspace"
        data-theme={kdsTheme.theme}
        data-density={compact.enabled ? 'compact' : undefined}
      >
        <p className="sr-only" role="status">
          {announcement}
        </p>
        <header className="kds-topbar">
          {kitchenOnly ? (
            <div className="kds-brand">
              <KdsBrand />
            </div>
          ) : (
            <Link
              href="/dashboard"
              className="kds-brand"
              aria-label={`${MERCHANT_BRAND_NAME} — voltar ao painel`}
            >
              <KdsBrand />
            </Link>
          )}

          <p className="kds-store-name">
            <span>Cozinha de</span> {storeName}
          </p>

          <div className="kds-global-actions">
            <NotificationBell tone="kitchen" />
            <InstallAppButton
              appName="Cozinha"
              appearance="dark"
              compact
              className="kds-install-action"
            />
            <button
              type="button"
              className="kds-icon-action"
              data-active={extra ? true : undefined}
              onClick={() => setPrepOpen(true)}
              aria-label={
                extra ? `Mais tempo: +${extra.minutes} min ligado` : 'Mais tempo: aumentar o prazo'
              }
            >
              <ClockPlus aria-hidden="true" />
              <span>{extra ? `+${extra.minutes} min` : 'Mais tempo'}</span>
            </button>
            <button
              type="button"
              className="kds-icon-action"
              data-active={outToday > 0 || undefined}
              onClick={() => setStockOpen(true)}
              aria-label={
                outToday > 0 ? `Acabou hoje: ${outToday} em falta` : 'Acabou hoje: tirar adicional'
              }
            >
              <PackageX aria-hidden="true" />
              <span>{outToday > 0 ? `${outToday} em falta` : 'Acabou hoje'}</span>
            </button>
            <div className="kds-connection" role="status" aria-label={realtime.label}>
              <span data-tone={realtime.tone} aria-hidden="true" />
              <strong>{realtime.label}</strong>
            </div>
            <button
              type="button"
              className="kds-icon-action"
              onClick={() => void sound.toggle()}
              disabled={sound.isActivating}
              aria-pressed={sound.enabled}
              aria-label={
                sound.blocked
                  ? 'Liberar som da cozinha'
                  : sound.enabled
                    ? 'Desativar som da cozinha'
                    : 'Ativar som da cozinha'
              }
            >
              {sound.enabled && !sound.blocked ? (
                <Volume2 aria-hidden="true" />
              ) : (
                <VolumeX aria-hidden="true" />
              )}
              <span>
                {sound.isActivating
                  ? 'Ativando…'
                  : sound.blocked
                    ? 'Som bloqueado'
                    : sound.enabled
                      ? 'Som ativo'
                      : 'Ativar som'}
              </span>
            </button>
            <button
              type="button"
              className="kds-icon-action"
              onClick={kdsTheme.toggle}
              aria-pressed={kdsTheme.theme === 'dark'}
              aria-label={kdsTheme.theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
            >
              {kdsTheme.theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
              <span>{kdsTheme.theme === 'dark' ? 'Tema claro' : 'Modo escuro'}</span>
            </button>
            <button
              type="button"
              className="kds-icon-action kds-density-action"
              onClick={compact.toggle}
              aria-pressed={compact.enabled}
              aria-label={compact.enabled ? 'Usar cartões grandes' : 'Usar cartões compactos'}
            >
              <Rows3 aria-hidden="true" />
              <span>{compact.enabled ? 'Cartões grandes' : 'Compacto'}</span>
            </button>
            <button
              type="button"
              className="kds-icon-action kds-fullscreen-action"
              onClick={() => void toggleFullscreen()}
              aria-label={fullscreen ? 'Sair da tela cheia' : 'Entrar em tela cheia'}
            >
              <Expand aria-hidden="true" />
              <span>{fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}</span>
            </button>
            {kitchenOnly?.canSwitchStore ? (
              <Link
                href="/dashboard/kds?loja=escolher"
                className="kds-icon-action"
                aria-label="Trocar de loja"
              >
                <Store aria-hidden="true" />
                <span>Trocar loja</span>
              </Link>
            ) : null}
            {kitchenOnly ? (
              <SignOutButton
                trigger={
                  <button type="button" className="kds-icon-action" aria-label="Sair da conta">
                    <LogOut aria-hidden="true" />
                    <span>Sair</span>
                  </button>
                }
              />
            ) : null}
          </div>
        </header>

        <div className="kds-mobile-tabs" aria-label="Etapas da cozinha" role="tablist">
          {KDS_LANES.map((lane) => (
            <KdsLaneTab
              key={lane}
              lane={snapshot.lanes[lane]}
              title={LANE_META[lane].title}
              selected={activeLane === lane}
              onSelect={() => selectLane(lane)}
              onKeyDown={(event) => onTabKeyDown(event, lane)}
            />
          ))}
        </div>

        {realtimeState === 'degraded' || realtimeState === 'unavailable' ? (
          <div className="kds-system-banner" role="status">
            <TriangleAlert aria-hidden="true" />
            <span>
              A conexão em tempo real está indisponível. A tela continua atualizando
              automaticamente.
            </span>
            <button
              type="button"
              onClick={() => void orders.refetch()}
              disabled={orders.isFetching}
            >
              <RefreshCw
                className={orders.isFetching ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
              Atualizar agora
            </button>
          </div>
        ) : null}

        {sound.error ? (
          <div className="kds-system-banner" role="alert">
            <TriangleAlert aria-hidden="true" />
            <span>{sound.error}</span>
          </div>
        ) : null}

        <KdsSyncBanner
          error={orders.error}
          online={online}
          lastSyncMs={orders.dataUpdatedAt}
          timeZone={timeZone}
          retrying={orders.isFetching}
          onRetry={() => void orders.refetch()}
        />

        {snapshot.truncated ? (
          <div className="kds-system-banner" role="status">
            <TriangleAlert aria-hidden="true" />
            <span>
              Há mais de 200 pedidos ativos. Os mais antigos estão visíveis; conclua a fila para
              carregar os demais.
            </span>
          </div>
        ) : null}

        <main className="kds-board" aria-label="Pedidos da cozinha" aria-busy={orders.isFetching}>
          {KDS_LANES.map((lane) => {
            const meta = LANE_META[lane];
            const LaneIcon = meta.icon;
            const laneData = snapshot.lanes[lane];
            const entries = getKdsLaneEntries(snapshot, lane, cancelledNotices.isAcknowledged);
            return (
              <section
                key={lane}
                id={`kds-lane-${lane}`}
                role={usesTabs ? 'tabpanel' : undefined}
                aria-labelledby={usesTabs ? `kds-tab-${lane}` : `kds-title-${lane}`}
                className={cn('kds-lane', activeLane === lane && 'kds-lane-mobile-active')}
                data-lane={lane}
              >
                <header className="kds-lane-header">
                  <div>
                    <LaneIcon aria-hidden="true" />
                    <span>
                      <h2 id={`kds-title-${lane}`}>{meta.title}</h2>
                      <p>{meta.description}</p>
                    </span>
                  </div>
                  <strong aria-label={`${laneData.total} pedidos`}>{laneData.total}</strong>
                </header>

                <div className="kds-lane-scroll">
                  {entries.length > 0 ? (
                    <div className="kds-ticket-list">
                      {entries.map((entry) =>
                        entry.kind === 'cancelled' ? (
                          <KdsCancelledCard
                            key={entry.order.id}
                            order={entry.order}
                            onAcknowledge={onAcknowledge}
                          />
                        ) : (
                          <KdsOrderCard
                            key={entry.order.id}
                            order={entry.order}
                            timeZone={timeZone}
                            pending={pendingOrderIds.has(entry.order.id)}
                            undoUntil={
                              undoable[entry.order.id]?.version === entry.order.version
                                ? undoable[entry.order.id].until
                                : null
                            }
                            onAdvance={onAdvance}
                            onUndo={onUndo}
                          />
                        ),
                      )}
                    </div>
                  ) : (
                    <div className="kds-empty-state">
                      <Archive aria-hidden="true" />
                      <h3>Nenhum pedido aqui</h3>
                      <p>A etapa será atualizada automaticamente quando um pedido mudar.</p>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </main>
        <ExtraPrepSheet
          storeId={storeId}
          open={prepOpen}
          onOpenChange={setPrepOpen}
          onChanged={() => router.refresh()}
        />
        <OptionStockSheet
          storeId={storeId}
          open={stockOpen}
          onOpenChange={setStockOpen}
          onChanged={() => router.refresh()}
        />
      </div>
    </KdsClockProvider>
  );
}
