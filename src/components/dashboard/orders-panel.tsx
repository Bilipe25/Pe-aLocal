'use client';

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type SetStateAction,
} from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  BellRing,
  CalendarClock,
  Check,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type { OrderStatus, PaymentStatus } from '@prisma/client';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  orderQueryKeys,
  orderPollingInterval,
  useOrderBoard,
  useOrderBoardTemporalSummary,
  useOrderNotificationSignals,
} from '@/hooks/use-orders';
import { useOrderNotificationSound } from '@/hooks/use-order-notification-sound';
import { OPEN_ORDER_EVENT } from '@/features/notifications/client';
import { useNotifications } from '@/features/notifications/components/notifications-provider';
import { useOrderRealtime } from '@/hooks/use-order-realtime';
import { collectOrderSignals, type IncomingOrderSignal } from '@/lib/orders/order-notifications';
import { invalidateOperationalOrderData } from '@/lib/query/invalidation';
import { isOrderVersionOnBoard } from '@/lib/query/order-cache';
import { getNextStoreMidnight, getStoreLocalDate } from '@/lib/time/store-time';
import { cn } from '@/lib/utils';
import { runOrderQuery } from '@/features/orders/query-client';
import {
  ORDER_ACTIVE_STATUSES,
  ORDER_BOARD_LANE_PAGE_SIZE,
  ORDER_FINISHED_STATUSES,
} from '@/features/orders/query-constants';
import type {
  OrderBoardFilters,
  OrderBoardLaneKey,
  OrderBoardSnapshotDTO,
  OrderNotificationSignalsDTO,
  OrderQueueItemDTO,
} from '@/types/order-query';
import { OrderCard } from './order-card';
import { PrintAlerts } from '@/features/printing/print-alerts';
import { OrderCardMenu } from './order-card-menu';
import { OrderCardPrimaryAction } from './order-card-primary-action';
import {
  FirstOrderCelebration,
  isFirstStoreOrder,
  markFirstOrderCelebrated,
  wasFirstOrderCelebrated,
} from './first-order-celebration';
import { OrderLaneLoadMoreButton } from './order-lane-load-more-button';
import { StaleOrdersSection } from './stale-orders-section';
import {
  appendLanePage,
  emptyLanePagination,
  laneCursorForPagination,
  lanePaginationForRevision,
  resetChangedLanePages,
  type LanePaginationState,
} from './order-board-pagination';
import { getAdvancedFilterCount, initialOrderBoardFilters, OrderFilters } from './order-filters';
import {
  type ActiveOrderBoardLaneKey,
  orderCountLabel,
  OrdersEmptyState,
  OrdersHistoryButton,
  OrdersLiveLine,
  OrdersQuickFilters,
  OrdersSoundNotice,
  OrdersStageTabs,
  OrdersViewSwitch,
} from './orders-board-parts';
import { useDashboardOperations } from './dashboard-operations-context';
import { requestMerchantPushReconciliation } from './store-push-subscription';

const OrderDetailModal = dynamic(
  () => import('./order-detail-modal').then((module) => module.OrderDetailModal),
  { ssr: false },
);

const ALL_STATUSES: OrderStatus[] = [
  'PENDING',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
];
const ALL_PAYMENT_STATUSES: PaymentStatus[] = [
  'PENDING',
  'CUSTOMER_REPORTED_PAID',
  'PAID',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
];

const ACTIVE_LANE_DEFINITIONS: Array<{
  key: OrderBoardLaneKey;
  title: string;
  description: string;
  tone: string;
}> = [
  {
    key: 'NEW',
    title: 'Novos pedidos',
    description: 'Aguardando aceite',
    tone: 'orders-lane-new',
  },
  {
    key: 'PREPARATION',
    title: 'Em preparo',
    description: 'Confirmados e na cozinha',
    tone: 'orders-lane-preparation',
  },
  {
    key: 'READY_AND_DELIVERY',
    title: 'Prontos e em rota',
    description: 'Saída e entrega',
    tone: 'orders-lane-ready',
  },
];

/**
 * No computador o quadro tem quatro colunas. O servidor entrega "Prontos" e "Em entrega"
 * na mesma faixa (paginação única), então a tela separa os dois pelo status do pedido.
 */
interface BoardColumn {
  key: string;
  lane: OrderBoardLaneKey;
  title: string;
  description: string;
  dot: string;
  count: (summary: OrderBoardSnapshotDTO['summary']) => number;
  only?: OrderStatus;
}

const BOARD_COLUMNS: BoardColumn[] = [
  {
    key: 'NEW',
    lane: 'NEW',
    title: 'Novos',
    description: 'Aguardando aceite',
    dot: 'bg-brand-600',
    count: (summary) => summary.newCount,
  },
  {
    key: 'PREPARATION',
    lane: 'PREPARATION',
    title: 'Em preparo',
    description: 'Confirmados e na cozinha',
    dot: 'bg-mostarda',
    count: (summary) => summary.preparingCount,
  },
  {
    key: 'READY',
    lane: 'READY_AND_DELIVERY',
    title: 'Prontos',
    description: 'Esperando sair',
    dot: 'bg-success',
    count: (summary) => summary.readyCount,
    only: 'READY',
  },
  {
    key: 'DELIVERY',
    lane: 'READY_AND_DELIVERY',
    title: 'Em entrega',
    description: 'A caminho do cliente',
    dot: 'bg-info',
    count: (summary) => summary.deliveryCount,
    only: 'OUT_FOR_DELIVERY',
  },
];

const FINISHED_LANE_DEFINITION = {
  key: 'FINISHED' as const,
  title: 'Histórico do dia',
  description: 'Concluídos e cancelados',
  tone: 'orders-lane-finished',
};

function sameStatuses(current: OrderStatus[] | undefined, expected: OrderStatus[]) {
  return (
    current?.length === expected.length && expected.every((status) => current.includes(status))
  );
}

function isHistoryStatusFilter(statuses: OrderStatus[] | undefined) {
  return Boolean(
    statuses?.length && statuses.every((status) => ORDER_FINISHED_STATUSES.includes(status)),
  );
}

function laneFromStatuses(statuses: OrderStatus[] | undefined): ActiveOrderBoardLaneKey | null {
  if (statuses?.length === 1 && statuses[0] === 'PENDING') return 'NEW';
  if (sameStatuses(statuses, ['CONFIRMED', 'PREPARING'])) return 'PREPARATION';
  if (
    statuses?.length &&
    statuses.every((status) => status === 'READY' || status === 'OUT_FOR_DELIVERY')
  ) {
    return 'READY_AND_DELIVERY';
  }
  return null;
}

function validLocalDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? value
    : null;
}

function filtersFromUrl(searchParams: URLSearchParams, localDate: string): OrderBoardFilters {
  const statuses = searchParams
    .get('statuses')
    ?.split(',')
    .filter((status): status is OrderStatus => ALL_STATUSES.includes(status as OrderStatus));
  const rawPayment = searchParams.get('paymentStatus');
  const rawModality = searchParams.get('modality');
  const resolvedStatuses = statuses?.length ? statuses : [...ORDER_ACTIVE_STATUSES];

  return {
    localDate: validLocalDate(searchParams.get('date')) ?? localDate,
    statuses: resolvedStatuses,
    paymentStatus:
      rawPayment && ALL_PAYMENT_STATUSES.includes(rawPayment as PaymentStatus)
        ? (rawPayment as PaymentStatus)
        : undefined,
    modality:
      rawModality === 'DELIVERY' || rawModality === 'PICKUP' || rawModality === 'DINE_IN'
        ? rawModality
        : undefined,
    delayedOnly:
      !isHistoryStatusFilter(resolvedStatuses) && searchParams.get('delayed') === '1'
        ? true
        : undefined,
  };
}

function filtersToUrl(filters: OrderBoardFilters, orderId: string | null) {
  const params = new URLSearchParams();
  if (filters.localDate) params.set('date', filters.localDate);
  if (filters.statuses?.length && !sameStatuses(filters.statuses, ORDER_ACTIVE_STATUSES)) {
    params.set('statuses', filters.statuses.join(','));
  }
  if (filters.paymentStatus) params.set('paymentStatus', filters.paymentStatus);
  if (filters.modality) params.set('modality', filters.modality);
  if (filters.delayedOnly) params.set('delayed', '1');
  if (orderId) params.set('order', orderId);
  return params.toString();
}

function isOrderId(value: string | null) {
  return Boolean(
    value &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value),
  );
}

function OrdersBoardSkeleton({ historyMode }: { historyMode: boolean }) {
  const columns = historyMode ? 1 : 4;
  return (
    <div aria-label="Carregando quadro de pedidos" role="status" className="flex gap-3.5">
      {Array.from({ length: columns }, (_, index) => (
        <section
          key={index}
          className={cn(
            'bg-surface-tertiary min-w-0 flex-1 rounded-[0.875rem] p-2.5',
            index > 0 && 'hidden xl:block',
          )}
        >
          <div className="bg-surface h-10 animate-pulse rounded-lg" />
          <div className="mt-3 space-y-3">
            <div className="bg-surface h-44 animate-pulse rounded-[0.875rem]" />
            <div className="bg-surface h-36 animate-pulse rounded-[0.875rem]" />
          </div>
        </section>
      ))}
    </div>
  );
}

function uniqueOrders(first: OrderQueueItemDTO[], extra: OrderQueueItemDTO[]) {
  const seen = new Set<string>();
  return [...first, ...extra].filter((order) => {
    if (seen.has(order.id)) return false;
    seen.add(order.id);
    return true;
  });
}

export function OrdersPanel({
  storeId,
  storeSlug,
  timeZone,
  initialLocalDate,
  authorizationScope,
  notificationBaseline,
  initialBoard,
}: {
  storeId: string;
  storeName: string;
  storeSlug: string;
  timeZone: string;
  initialLocalDate: string;
  authorizationScope: string;
  notificationBaseline: OrderNotificationSignalsDTO;
  initialBoard: OrderBoardSnapshotDTO;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const operations = useDashboardOperations();
  const { search, register, reset } = operations;
  const initialFilters = useMemo(
    () => filtersFromUrl(new URLSearchParams(searchParams.toString()), initialLocalDate),
    [initialLocalDate, searchParams],
  );
  const [localDate, setLocalDate] = useState(initialLocalDate);
  const [staleOnly, setStaleOnly] = useState(() => searchParams.get('stale') === '1');
  const [filterState, setFilterState] = useState(() => ({
    filters: initialFilters,
    searchToken: 'none',
    revision: 0,
  }));
  const { filters, searchToken, revision: filterRevision } = filterState;
  const historyMode = isHistoryStatusFilter(filters.statuses);
  const [mobileLane, setMobileLane] = useState<ActiveOrderBoardLaneKey>(
    () => laneFromStatuses(initialFilters.statuses) ?? 'NEW',
  );
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(() => {
    const orderId = searchParams.get('order');
    return isOrderId(orderId) ? orderId : null;
  });
  const selectedOrderRef = useRef<string | null>(selectedOrderId);
  const [recentNewOrders, setRecentNewOrders] = useState<
    Array<{ orderId: string; orderNumber: number }>
  >([]);
  const [lanePagination, setLanePagination] = useState<LanePaginationState>(() =>
    emptyLanePagination(0),
  );
  const [firstOrderId, setFirstOrderId] = useState<string | null>(null);
  const notifiedOrderIds = useRef(new Set<string>());
  const pendingRefreshIds = useRef(new Set<string>());
  const refreshTimeout = useRef<number | null>(null);
  const notifications = useNotifications();
  const ownSound = useOrderNotificationSound(`${authorizationScope}:${storeId}`);
  // Com o sininho ligado, é ele que toca o pedido novo, em qualquer tela do painel.
  const sound = notifications?.sound ?? ownSound;
  const ringsHere = !notifications;
  const soundRef = useRef(sound);

  useEffect(() => {
    soundRef.current = sound;
  }, [sound]);

  const updateFilters = useCallback((update: SetStateAction<OrderBoardFilters>) => {
    setFilterState((current) => {
      const nextFilters = typeof update === 'function' ? update(current.filters) : update;
      return {
        filters: nextFilters,
        revision: current.revision + 1,
        searchToken:
          nextFilters.query === current.filters.query
            ? current.searchToken
            : nextFilters.query
              ? crypto.randomUUID()
              : 'none',
      };
    });
  }, []);

  const boardQuery = useOrderBoard(storeId, authorizationScope, filters, searchToken, {
    filters: initialOrderBoardFilters(initialLocalDate),
    snapshot: initialBoard,
  });
  const temporalSummaryQuery = useOrderBoardTemporalSummary(
    storeId,
    authorizationScope,
    filters,
    searchToken,
  );

  const flushRefresh = useCallback(() => {
    const orderIds = [...pendingRefreshIds.current];
    pendingRefreshIds.current.clear();
    refreshTimeout.current = null;
    void invalidateOperationalOrderData(queryClient, {
      storeId,
      orderId: orderIds[0],
    });
  }, [queryClient, storeId]);

  const resetChangedPagination = useCallback(
    (orderIds: string[]) => {
      if (orderIds.length === 0) return;
      setLanePagination((current) => resetChangedLanePages(current, orderIds));
    },
    [setLanePagination],
  );
  const handleOrderChanged = useCallback(
    (orderId: string) => resetChangedPagination([orderId]),
    [resetChangedPagination],
  );

  /**
   * No celular só uma coluna aparece. Quando o lojista avança o último pedido da
   * coluna, a tela segue o pedido para a próxima etapa em vez de ficar em
   * "Tudo em dia".
   */
  const handleOrderStatusChanged = useCallback(
    (orderId: string, status: OrderStatus) => {
      if (historyMode || typeof window === 'undefined') return;
      if (!window.matchMedia?.('(max-width: 767px)').matches) return;
      const target = laneFromStatuses(
        status === 'CONFIRMED' || status === 'PREPARING' ? ['CONFIRMED', 'PREPARING'] : [status],
      );
      if (!target || target === mobileLane) return;
      const remaining = (boardQuery.data?.lanes[mobileLane]?.items ?? []).filter(
        (item) => item.id !== orderId,
      );
      if (remaining.length > 0) return;
      setMobileLane(target);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [boardQuery.data, historyMode, mobileLane],
  );

  const scheduleRefresh = useCallback(
    (orderIds: string[] = [], resetAllPages = false) => {
      orderIds.forEach((orderId) => pendingRefreshIds.current.add(orderId));
      if (resetAllPages) setLanePagination(emptyLanePagination(filterRevision));
      else resetChangedPagination(orderIds);
      if (refreshTimeout.current !== null) return;
      refreshTimeout.current = window.setTimeout(flushRefresh, 500);
    },
    [filterRevision, flushRefresh, resetChangedPagination, setLanePagination],
  );

  const processSignals = useCallback(
    (signals: IncomingOrderSignal[]) => {
      const { changedOrderIds, unseenNewOrders } = collectOrderSignals(
        signals,
        notifiedOrderIds.current,
      );
      if (changedOrderIds.length) scheduleRefresh(changedOrderIds);
      if (unseenNewOrders.length) {
        setRecentNewOrders((current) => {
          const incomingIds = new Set(unseenNewOrders.map((order) => order.orderId));
          return [
            ...unseenNewOrders.toReversed(),
            ...current.filter((order) => !incomingIds.has(order.orderId)),
          ].slice(0, 5);
        });
        if (ringsHere) void soundRef.current.play();
        const first = unseenNewOrders.find((order) => isFirstStoreOrder(order.orderNumber));
        if (first && !wasFirstOrderCelebrated(storeId)) {
          markFirstOrderCelebrated(storeId);
          setFirstOrderId(first.orderId);
          try {
            navigator.vibrate?.([80, 60, 80]);
          } catch {
            // Vibração é opcional.
          }
        }
      }
    },
    [ringsHere, scheduleRefresh, storeId],
  );

  const connectionState = useOrderRealtime(storeId, {
    onNewOrder: (event) => processSignals([{ ...event, isNew: true }]),
    onOrderUpdated: (event) => {
      if (isOrderVersionOnBoard(queryClient, storeId, event.orderId, event.version)) return;
      scheduleRefresh([event.orderId]);
    },
    onPaymentUpdated: (event) => {
      if (isOrderVersionOnBoard(queryClient, storeId, event.orderId, event.version)) return;
      scheduleRefresh([event.orderId]);
    },
    onDiningRoomUpdated: (event) => {
      scheduleRefresh([], true);
      if (event.reason !== 'REQUEST_OPENED') return;
      void soundRef.current.play();
      toast.warning('Uma mesa chamou a equipe.', {
        id: `dining-request:${event.sessionId}`,
        duration: 20_000,
        action: { label: 'Abrir Salão', onClick: () => router.push('/dashboard/dining-room') },
      });
    },
    onReconcileRequired: () => scheduleRefresh([], true),
  });
  const pollingInterval = orderPollingInterval(connectionState);
  useOrderNotificationSignals(
    storeId,
    authorizationScope,
    notificationBaseline,
    pollingInterval,
    processSignals,
    () => scheduleRefresh([], true),
  );

  const refresh = useCallback(async () => {
    setLanePagination(emptyLanePagination(filterRevision));
    await boardQuery.refetch();
    if (selectedOrderRef.current) {
      await queryClient.invalidateQueries({
        queryKey: orderQueryKeys.details(storeId, authorizationScope, selectedOrderRef.current),
      });
    }
  }, [authorizationScope, boardQuery, filterRevision, queryClient, setLanePagination, storeId]);
  const refreshRef = useRef(refresh);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  const refreshFromShell = useCallback(() => void refreshRef.current(), []);
  const toggleSoundFromShell = useCallback(() => void soundRef.current.toggle(), []);
  const openLatestOrder = useCallback(() => {
    setRecentNewOrders((current) => {
      const latest = current[0];
      if (latest) setSelectedOrderId(latest.orderId);
      return latest ? current.filter((item) => item.orderId !== latest.orderId) : current;
    });
  }, [setRecentNewOrders, setSelectedOrderId]);
  const openFiltersFromShell = useCallback(() => {
    setStaleOnly(false);
    setMobileFiltersOpen(true);
  }, [setMobileFiltersOpen]);
  const activeFilterCount = getAdvancedFilterCount(filters, localDate, historyMode);

  useEffect(() => {
    register({
      realtimeState: connectionState,
      recentOrderCount: recentNewOrders.length,
      activeFilterCount,
      filtersOpen: mobileFiltersOpen,
      isRefreshing: boardQuery.isFetching,
      soundEnabled: sound.enabled,
      soundActivating: sound.isActivating,
      onRefresh: refreshFromShell,
      onToggleSound: toggleSoundFromShell,
      onOpenLatestOrder: openLatestOrder,
      onOpenFilters: openFiltersFromShell,
    });
  }, [
    activeFilterCount,
    boardQuery.isFetching,
    connectionState,
    mobileFiltersOpen,
    openLatestOrder,
    openFiltersFromShell,
    recentNewOrders.length,
    refreshFromShell,
    register,
    sound.enabled,
    sound.isActivating,
    toggleSoundFromShell,
  ]);

  useEffect(() => () => reset(), [reset]);

  // O sininho abre o pedido aqui mesmo quando a Central já está na tela.
  useEffect(() => {
    const open = (event: Event) => {
      const orderId = (event as CustomEvent<string>).detail;
      if (isOrderId(orderId)) setSelectedOrderId(orderId);
    };
    window.addEventListener(OPEN_ORDER_EVENT, open);
    return () => window.removeEventListener(OPEN_ORDER_EVENT, open);
  }, []);

  // Abrir o pedido por aqui também para o destaque e o som em todos os aparelhos.
  const reportOpened = notifications?.orderOpened;
  const isUnopened = notifications?.summary.newOrders.some(
    (order) => order.orderId === selectedOrderId,
  );
  const onOrderOpened = useEffectEvent((orderId: string) => reportOpened?.(orderId));
  useEffect(() => {
    if (selectedOrderId && isUnopened) onOrderOpened(selectedOrderId);
  }, [isUnopened, selectedOrderId]);

  useEffect(() => {
    const trimmed = search.trim();
    const isOrderNumber = /^#?\d+$/.test(trimmed);
    const delay = isOrderNumber ? 250 : 400;
    const timeout = window.setTimeout(() => {
      updateFilters((current) => ({
        ...current,
        query: isOrderNumber ? trimmed : trimmed.length >= 2 ? trimmed : undefined,
      }));
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [search, updateFilters]);

  useEffect(() => {
    selectedOrderRef.current = selectedOrderId;
    const params = new URLSearchParams(filtersToUrl(filters, selectedOrderId));
    if (staleOnly) params.set('stale', '1');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [filters, pathname, router, selectedOrderId, staleOnly]);

  useEffect(() => {
    let timeout: number;
    const scheduleMidnight = () => {
      const currentDate = new Date();
      const nextMidnight = getNextStoreMidnight(currentDate, timeZone);
      timeout = window.setTimeout(
        () => {
          const nextLocalDate = getStoreLocalDate(new Date(), timeZone);
          setLocalDate((previous) => {
            updateFilters((current) =>
              current.localDate === previous ? { ...current, localDate: nextLocalDate } : current,
            );
            return nextLocalDate;
          });
          scheduleMidnight();
        },
        Math.max(1_000, nextMidnight.getTime() - currentDate.getTime() + 1_000),
      );
    };
    scheduleMidnight();
    return () => window.clearTimeout(timeout);
  }, [timeZone, updateFilters]);

  useEffect(
    () => () => {
      if (refreshTimeout.current !== null) window.clearTimeout(refreshTimeout.current);
    },
    [],
  );

  async function loadMore(laneKey: OrderBoardLaneKey) {
    const revision = filterRevision;
    const lane = boardQuery.data?.lanes[laneKey];
    if (!lane) return;
    const currentPagination = lanePaginationForRevision(lanePagination, revision);
    const cursor = laneCursorForPagination(currentPagination, revision, laneKey, lane.nextCursor);
    if (!cursor || currentPagination.loadingLanes[laneKey]) return;
    setLanePagination((current) => {
      const next = lanePaginationForRevision(current, revision);
      const errorLanes = { ...next.errorLanes };
      delete errorLanes[laneKey];
      return {
        ...next,
        loadingLanes: { ...next.loadingLanes, [laneKey]: true },
        errorLanes,
      };
    });
    try {
      const result = await runOrderQuery('orderBoardLane', {
        ...filters,
        lane: laneKey,
        cursor,
        pageSize: ORDER_BOARD_LANE_PAGE_SIZE,
      });
      if (!result.success) {
        setLanePagination((current) => {
          if (current.revision !== revision) return current;
          return { ...current, errorLanes: { ...current.errorLanes, [laneKey]: true } };
        });
        return;
      }
      setLanePagination((current) =>
        appendLanePage(current, revision, laneKey, result.data.items, result.data.nextCursor),
      );
    } catch {
      setLanePagination((current) => {
        if (current.revision !== revision) return current;
        return { ...current, errorLanes: { ...current.errorLanes, [laneKey]: true } };
      });
    } finally {
      setLanePagination((current) => {
        if (current.revision !== revision) return current;
        const loadingLanes = { ...current.loadingLanes };
        delete loadingLanes[laneKey];
        return { ...current, loadingLanes };
      });
    }
  }

  function closeDetails() {
    const previousId = selectedOrderRef.current;
    setSelectedOrderId(null);
    window.requestAnimationFrame(() => {
      const target = previousId
        ? document.getElementById(`order-card-trigger-${previousId}`)
        : null;
      const fallback = document.getElementById('orders-board-region');
      (target ?? fallback)?.focus();
    });
  }

  function changeBoardView(showHistory: boolean) {
    setStaleOnly(false);
    updateFilters((current) => ({
      ...current,
      statuses: showHistory ? [...ORDER_FINISHED_STATUSES] : [...ORDER_ACTIVE_STATUSES],
      delayedOnly: false,
    }));
  }

  const activeOrderCount = boardQuery.data
    ? boardQuery.data.summary.newCount +
      boardQuery.data.summary.preparingCount +
      boardQuery.data.summary.readyCount +
      boardQuery.data.summary.deliveryCount
    : 0;
  const operationalSla =
    temporalSummaryQuery.data &&
    boardQuery.data &&
    temporalSummaryQuery.dataUpdatedAt > boardQuery.dataUpdatedAt
      ? temporalSummaryQuery.data.operationalSla
      : boardQuery.data?.operationalSla;
  const boardOrderCount = boardQuery.data
    ? historyMode
      ? boardQuery.data.lanes.FINISHED.total
      : ACTIVE_LANE_DEFINITIONS.reduce(
          (total, definition) => total + boardQuery.data.lanes[definition.key].total,
          0,
        )
    : 0;

  useEffect(() => {
    requestMerchantPushReconciliation();
  }, [boardQuery.dataUpdatedAt, boardQuery.data?.summary.newCount]);

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const summary = boardQuery.data?.summary;
  const delayedCount =
    temporalSummaryQuery.data &&
    boardQuery.data &&
    temporalSummaryQuery.dataUpdatedAt > boardQuery.dataUpdatedAt
      ? temporalSummaryQuery.data.delayedCount
      : (summary?.delayedCount ?? 0);
  const staleTotal = boardQuery.data?.stale?.total ?? 0;
  const boardIsEmpty =
    Boolean(boardQuery.data) &&
    !historyMode &&
    !staleOnly &&
    activeOrderCount === 0 &&
    activeFilterCount === 0 &&
    !filters.query &&
    staleTotal === 0 &&
    !(boardQuery.data?.scheduled && boardQuery.data.scheduled.total > 0);
  const detailsOpen = Boolean(selectedOrderId);

  function enableSound() {
    void sound.toggle();
  }

  function testSound() {
    void (sound.enabled ? sound.play() : sound.toggle());
  }

  return (
    <div className="orders-workspace">
      <div className={cn('orders-workspace-main', detailsOpen && 'xl:pr-[27.5rem]')}>
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-text-primary text-[1.875rem] leading-9 font-semibold tracking-[-0.01em] xl:text-4xl xl:leading-11">
              <span className="xl:hidden">Pedidos</span>
              <span className="hidden xl:inline">Central de Pedidos</span>
            </h1>
            <OrdersLiveLine
              activeCount={activeOrderCount}
              delayedCount={delayedCount}
              historyLabel={historyMode ? 'Histórico · concluídos e cancelados do dia' : undefined}
            />
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <OrdersHistoryButton historyMode={historyMode} onChange={changeBoardView} />
            <div className="hidden xl:block">
              <OrdersViewSwitch historyMode={historyMode} onChange={changeBoardView} />
            </div>
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="orders-storefront-link hidden h-11 shrink-0 text-[0.9375rem] font-semibold xl:inline-flex"
            >
              <Link
                href={`/${storeSlug}`}
                target="_blank"
                rel="noreferrer"
                aria-label="Abrir cardápio em nova aba"
              >
                <ExternalLink aria-hidden="true" />
                <span>Ver cardápio</span>
              </Link>
            </Button>
          </div>
        </header>

        {sound.error && (
          <p className="bg-warning-light text-warning rounded-lg px-3 py-2 text-sm" role="status">
            {sound.error}
          </p>
        )}

        {!historyMode ? <PrintAlerts storeId={storeId} /> : null}

        {staleOnly ? (
          <div className="border-border bg-surface flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
            <strong>Pedidos abertos há mais de 24 h</strong>
            <Button type="button" variant="outline" onClick={() => setStaleOnly(false)}>
              Ver todos os pedidos
            </Button>
          </div>
        ) : null}

        {!staleOnly && !historyMode ? (
          summary ? (
            <OrdersStageTabs summary={summary} value={mobileLane} onChange={setMobileLane} />
          ) : (
            <div className="bg-surface-tertiary h-14 animate-pulse rounded-2xl xl:hidden" />
          )
        ) : null}

        {!staleOnly && !historyMode && !sound.enabled && !boardIsEmpty ? (
          <OrdersSoundNotice activating={sound.isActivating} onEnable={enableSound} />
        ) : null}

        {!staleOnly && !historyMode ? (
          <div className="hidden items-center justify-between gap-3 xl:flex">
            <OrdersQuickFilters
              filters={filters}
              totalCount={activeOrderCount}
              onChange={updateFilters}
            />
            <button
              type="button"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((open) => !open)}
              className="text-text-primary hover:bg-surface-tertiary focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-[0.9375rem] font-semibold focus-visible:ring-2 focus-visible:outline-none"
            >
              <SlidersHorizontal className="size-[1.125rem]" aria-hidden="true" />
              Filtros avançados
              {activeFilterCount > 0 ? (
                <span
                  className="bg-brand-600 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs leading-5 font-bold text-white"
                  aria-label={`${activeFilterCount} ${activeFilterCount === 1 ? 'filtro ativo' : 'filtros ativos'}`}
                >
                  {activeFilterCount}
                </span>
              ) : null}
            </button>
          </div>
        ) : null}

        {!staleOnly && (
          <OrderFilters
            filters={filters}
            localDate={localDate}
            timeZone={timeZone}
            historyMode={historyMode}
            mobileOpen={mobileFiltersOpen}
            desktopOpen={historyMode || advancedOpen}
            onMobileOpenChange={setMobileFiltersOpen}
            onChange={updateFilters}
          />
        )}

        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {boardQuery.isFetching
            ? 'Atualizando pedidos.'
            : `${boardOrderCount} ${boardOrderCount === 1 ? 'pedido encontrado' : 'pedidos encontrados'}.`}
        </p>

        {recentNewOrders.length > 0 && (
          <section
            className="orders-new-alert"
            aria-live="polite"
            aria-label="Pedidos recebidos agora"
          >
            <BellRing className="text-info shrink-0" aria-hidden="true" />
            <p className="text-text-primary min-w-0 flex-1 text-sm">
              <strong>
                {recentNewOrders.length === 1 ? 'Novo pedido recebido' : 'Novos pedidos recebidos'}
              </strong>{' '}
              <span className="text-text-secondary">
                Abra para revisar sem perder sua posição no quadro.
              </span>
            </p>
            <Button type="button" size="sm" variant="outline" onClick={openLatestOrder}>
              Abrir mais recente <ChevronRight aria-hidden="true" />
            </Button>
          </section>
        )}

        {activeOrderCount > 500 && (
          <p
            className="border-warning/40 bg-warning-light text-warning rounded-xl border px-4 py-3 text-sm"
            role="status"
          >
            A loja possui {activeOrderCount} pedidos ativos. Revise pedidos antigos e integrações
            pendentes.
          </p>
        )}

        {boardQuery.error && boardQuery.data && (
          <p
            className="border-warning/30 bg-warning-light text-warning rounded-xl border px-4 py-3 text-sm"
            role="status"
          >
            A atualização falhou. Os últimos pedidos confirmados continuam visíveis.
          </p>
        )}

        {!staleOnly &&
        !historyMode &&
        boardQuery.data?.scheduled &&
        boardQuery.data.scheduled.total > 0 ? (
          <section
            className="border-info/30 bg-info-light/40 rounded-xl border p-3"
            aria-labelledby="orders-scheduled-heading"
            data-testid="orders-scheduled-section"
          >
            <header className="mb-2 flex items-center gap-2">
              <CalendarClock className="text-info size-4 shrink-0" aria-hidden="true" />
              <h2 id="orders-scheduled-heading" className="text-text-primary text-sm font-semibold">
                Agendados
              </h2>
              <span
                className="bg-info-light text-info rounded-full px-2 py-0.5 text-xs font-bold"
                aria-label={orderCountLabel(boardQuery.data.scheduled.total)}
              >
                {boardQuery.data.scheduled.total}
              </span>
              <p className="text-text-secondary ml-auto hidden text-xs sm:block">
                Entram no quadro 1 h antes do horário escolhido.
              </p>
            </header>
            <div className="flex gap-3 overflow-x-auto pb-1">
              {boardQuery.data.scheduled.items.map((order) => (
                <div key={order.id} className="w-72 shrink-0">
                  <OrderCard
                    order={order}
                    operationalSla={operationalSla}
                    timeZone={timeZone}
                    onClick={() => setSelectedOrderId(order.id)}
                    selected={selectedOrderId === order.id}
                    footer={
                      <OrderCardPrimaryAction
                        order={order}
                        storeId={storeId}
                        authorizationScope={authorizationScope}
                        onOrderChanged={handleOrderChanged}
                      />
                    }
                    menu={
                      <OrderCardMenu
                        orderId={order.id}
                        orderNumber={order.orderNumber}
                        modality={order.modality}
                        canCancel
                        onOpen={() => setSelectedOrderId(order.id)}
                      />
                    }
                  />
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {!historyMode && boardQuery.data?.stale && boardQuery.data.stale.total > 0 ? (
          <StaleOrdersSection
            expanded={staleOnly}
            stale={boardQuery.data.stale}
            storeId={storeId}
            authorizationScope={authorizationScope}
            operationalSla={operationalSla}
            timeZone={timeZone}
            selectedOrderId={selectedOrderId}
            onSelect={setSelectedOrderId}
            onOrderChanged={handleOrderChanged}
          />
        ) : null}

        {staleOnly && boardQuery.data?.stale?.total === 0 && (
          <p className="bg-surface text-text-secondary rounded-xl border p-4">
            Nenhum pedido aberto há mais de 24 h.
          </p>
        )}
        <div className="min-w-0">
          {boardQuery.isLoading ? (
            <OrdersBoardSkeleton historyMode={historyMode} />
          ) : boardQuery.error && !boardQuery.data ? (
            <div className="border-error/30 bg-error-light rounded-xl border px-4 py-10 text-center">
              <p className="text-error font-semibold">Não foi possível carregar os pedidos.</p>
              <p className="text-error mt-1 text-sm">Verifique sua conexão e tente novamente.</p>
              <Button variant="outline" className="mt-4" onClick={() => boardQuery.refetch()}>
                <RefreshCw aria-hidden="true" /> Tentar novamente
              </Button>
            </div>
          ) : boardIsEmpty ? (
            <OrdersEmptyState onTestSound={testSound} onShowHistory={() => changeBoardView(true)} />
          ) : boardQuery.data && !staleOnly ? (
            <div
              id="orders-board-region"
              role="region"
              aria-label="Quadro operacional de pedidos"
              tabIndex={0}
              className="focus-visible:ring-brand-500 -mx-1 overflow-x-auto px-1 pb-2 focus-visible:ring-2 focus-visible:outline-none"
            >
              <div
                className={cn(
                  'flex flex-col gap-3 xl:flex-row xl:gap-3.5',
                  historyMode && 'xl:max-w-3xl',
                )}
              >
                {(historyMode
                  ? [
                      {
                        key: 'FINISHED',
                        lane: 'FINISHED' as OrderBoardLaneKey,
                        title: FINISHED_LANE_DEFINITION.title,
                        description: FINISHED_LANE_DEFINITION.description,
                        dot: 'bg-text-muted',
                        count: () => boardQuery.data.lanes.FINISHED.total,
                        only: undefined,
                      } satisfies BoardColumn,
                    ]
                  : BOARD_COLUMNS
                ).map((column) => {
                  const lane = boardQuery.data.lanes[column.lane];
                  const paginationIsCurrent = lanePagination.revision === filterRevision;
                  const allItems = uniqueOrders(
                    lane.items,
                    paginationIsCurrent ? (lanePagination.items[column.lane] ?? []) : [],
                  );
                  const items = column.only
                    ? allItems.filter((order) => order.status === column.only)
                    : allItems;
                  const total = historyMode ? lane.total : column.count(boardQuery.data.summary);
                  const nextCursor = laneCursorForPagination(
                    lanePagination,
                    filterRevision,
                    column.lane,
                    lane.nextCursor,
                  );
                  const laneIsLoading = Boolean(
                    paginationIsCurrent && lanePagination.loadingLanes[column.lane],
                  );
                  const laneHasError = Boolean(
                    paginationIsCurrent && lanePagination.errorLanes[column.lane],
                  );
                  // Só a última coluna da faixa mostra "Mais pedidos", que serve à faixa toda.
                  const ownsLoadMore =
                    column.key === 'DELIVERY' ||
                    (!column.only && column.lane !== 'READY_AND_DELIVERY');
                  const splitOnMobile = column.lane === 'READY_AND_DELIVERY' && !historyMode;
                  const hiddenOnMobile =
                    !historyMode &&
                    column.lane !== mobileLane &&
                    !(column.lane === 'READY_AND_DELIVERY' && mobileLane === 'READY_AND_DELIVERY');
                  return (
                    <section
                      key={column.key}
                      id={column.key === 'READY' ? undefined : `orders-lane-section-${column.lane}`}
                      data-order-lane={column.lane}
                      data-order-column={column.key}
                      className={cn(
                        'bg-surface-tertiary flex min-w-0 flex-col rounded-[0.875rem] p-2.5 xl:flex-[1_0_16.875rem]',
                        hiddenOnMobile && 'hidden xl:flex',
                        !splitOnMobile && 'max-xl:bg-transparent max-xl:p-0',
                        historyMode && 'xl:flex-1',
                      )}
                      aria-label={column.title}
                    >
                      <header
                        className={cn(
                          'items-center justify-between gap-2.5 px-1.5 pt-1 pb-2.5',
                          splitOnMobile ? 'flex' : 'hidden xl:flex',
                        )}
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span
                            className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', column.dot)}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <h2
                              id={`orders-lane-${column.key}`}
                              className="text-text-primary truncate text-base leading-5 font-bold"
                            >
                              {column.title}
                            </h2>
                            <p className="text-text-secondary truncate text-[0.8125rem]">
                              {column.description}
                            </p>
                          </div>
                        </div>
                        <span
                          className={cn(
                            'inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-2 text-sm font-bold tabular-nums',
                            column.key === 'NEW' && total > 0
                              ? 'bg-brand-600 text-white'
                              : 'bg-surface text-text-primary',
                          )}
                          aria-label={orderCountLabel(total)}
                        >
                          {total}
                        </span>
                      </header>

                      <div className="space-y-3 md:grid md:grid-cols-2 md:items-start md:gap-3 md:space-y-0 xl:block xl:space-y-3">
                        {items.length ? (
                          items.map((order) => (
                            <OrderCard
                              key={order.id}
                              order={order}
                              operationalSla={operationalSla}
                              timeZone={timeZone}
                              onClick={() => setSelectedOrderId(order.id)}
                              selected={selectedOrderId === order.id}
                              footer={
                                <OrderCardPrimaryAction
                                  order={order}
                                  storeId={storeId}
                                  authorizationScope={authorizationScope}
                                  onOrderChanged={handleOrderChanged}
                                  onStatusChanged={handleOrderStatusChanged}
                                />
                              }
                              menu={
                                <OrderCardMenu
                                  orderId={order.id}
                                  orderNumber={order.orderNumber}
                                  modality={order.modality}
                                  canCancel={Boolean(order.nextActionLabel)}
                                  onOpen={() => setSelectedOrderId(order.id)}
                                />
                              }
                            />
                          ))
                        ) : (
                          <div className="border-border text-text-secondary flex items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-8 text-sm md:col-span-2">
                            <Check className="size-4" aria-hidden="true" />
                            <span>Tudo em dia nesta etapa.</span>
                          </div>
                        )}
                      </div>

                      {laneHasError && ownsLoadMore && (
                        <p className="text-error mt-2 text-center text-sm" role="status">
                          Não foi possível carregar mais pedidos.
                        </p>
                      )}
                      {nextCursor && ownsLoadMore && (
                        <OrderLaneLoadMoreButton
                          laneTitle={column.title}
                          loadedCount={allItems.length}
                          totalCount={lane.total}
                          isLoading={laneIsLoading}
                          disabled={laneIsLoading}
                          onLoadMore={() => void loadMore(column.lane)}
                        />
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <FirstOrderCelebration
        open={firstOrderId !== null}
        onClose={() => setFirstOrderId(null)}
        onOpenOrder={() => {
          if (firstOrderId) setSelectedOrderId(firstOrderId);
          setFirstOrderId(null);
        }}
      />

      {selectedOrderId && (
        <OrderDetailModal
          orderId={selectedOrderId}
          storeId={storeId}
          authorizationScope={authorizationScope}
          timeZone={timeZone}
          open
          onOrderChanged={handleOrderChanged}
          onOpenChange={(open) => {
            if (!open) closeDetails();
          }}
        />
      )}
    </div>
  );
}
