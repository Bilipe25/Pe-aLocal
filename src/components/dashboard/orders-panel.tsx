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
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarClock, Check, RefreshCw, SlidersHorizontal } from 'lucide-react';
import type { OrderStatus } from '@prisma/client';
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
import { useConnectionProblem } from '@/hooks/use-connection-problem';
import { useOrderRealtime } from '@/hooks/use-order-realtime';
import { collectOrderSignals, type IncomingOrderSignal } from '@/lib/orders/order-notifications';
import { invalidateOperationalOrderData } from '@/lib/query/invalidation';
import { isOrderVersionOnBoard } from '@/lib/query/order-cache';
import { addLocalDays } from '@/features/stores/availability';
import {
  businessDate,
  businessDayStart,
  type StoreSchedule,
} from '@/features/stores/next-business-day';
import { cn } from '@/lib/utils';
import { runOrderQuery } from '@/features/orders/query-client';
import {
  ORDER_ACTIVE_STATUSES,
  ORDER_BOARD_LANE_PAGE_SIZE,
  ORDER_FINISHED_STATUSES,
  ORDER_HISTORY_PAGE_SIZE,
} from '@/features/orders/query-constants';
import type {
  OrderBoardFilters,
  OrderBoardLaneKey,
  OrderBoardPaymentFilter,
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
import {
  OrderHistoryDay,
  OrderHistoryList,
  OrderHistoryLoadMore,
  OrderHistorySkeleton,
  OrderHistoryStatusFilter,
  historySummaryLine,
} from './order-history';
import { StaleOrderList } from './stale-order-list';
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
  OrdersActiveFilters,
  OrdersConnectionNotice,
  OrdersEmptyState,
  OrdersHistoryButton,
  OrdersLiveLine,
  OrdersQuickFilters,
  OrdersSearchButton,
  OrdersSoundNotice,
  OrdersStageTabs,
  OrdersStaleLine,
  OrdersViewSwitch,
} from './orders-board-parts';
import { describeActiveFilters, OrdersSearchSheet } from './orders-search-sheet';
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
const ALL_PAYMENT_FILTERS: OrderBoardPaymentFilter[] = [
  'TO_COLLECT',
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
}> = [
  {
    key: 'NEW',
    title: 'Novos pedidos',
  },
  {
    key: 'PREPARATION',
    title: 'Em preparo',
  },
  {
    key: 'READY_AND_DELIVERY',
    title: 'Prontos e em rota',
  },
];

/**
 * No computador o quadro tem quatro colunas; no tablet, três. O servidor entrega "Prontos" e "Em entrega"
 * na mesma faixa (paginação única), então a tela separa os dois pelo status do pedido.
 */
interface BoardColumn {
  key: string;
  lane: OrderBoardLaneKey;
  title: string;
  dot: string;
  count: (summary: OrderBoardSnapshotDTO['summary']) => number;
  only?: OrderStatus;
}

const BOARD_COLUMNS: BoardColumn[] = [
  {
    key: 'NEW',
    lane: 'NEW',
    title: 'Novos',
    dot: 'bg-brand-600',
    count: (summary) => summary.newCount,
  },
  {
    key: 'PREPARATION',
    lane: 'PREPARATION',
    title: 'Em preparo',
    dot: 'bg-mostarda',
    count: (summary) => summary.preparingCount,
  },
  {
    key: 'READY',
    lane: 'READY_AND_DELIVERY',
    title: 'Prontos',
    dot: 'bg-success',
    count: (summary) => summary.readyCount,
    only: 'READY',
  },
  {
    key: 'DELIVERY',
    lane: 'READY_AND_DELIVERY',
    title: 'Em entrega',
    dot: 'bg-info',
    count: (summary) => summary.deliveryCount,
    only: 'OUT_FOR_DELIVERY',
  },
];

const BOARD_COLUMN_GROUPS = [
  ...BOARD_COLUMNS.slice(0, 2).map((column) => [column]),
  BOARD_COLUMNS.slice(2),
];

const ACTIVE_LANES = ['NEW', 'PREPARATION', 'READY_AND_DELIVERY'] as const;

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

const ORDER_NUMBER = /^#?\d+$/;

/** Número vale desde o primeiro dígito; nome e telefone, a partir de duas letras. */
function searchQuery(search: string) {
  const trimmed = search.trim();
  return ORDER_NUMBER.test(trimmed) || trimmed.length >= 2 ? trimmed : undefined;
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
      rawPayment && ALL_PAYMENT_FILTERS.includes(rawPayment as OrderBoardPaymentFilter)
        ? (rawPayment as OrderBoardPaymentFilter)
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

function OrdersBoardSkeleton() {
  return (
    <div aria-label="Carregando quadro de pedidos" role="status" className="flex gap-3.5">
      {Array.from({ length: 4 }, (_, index) => (
        <section
          key={index}
          className={cn(
            'bg-surface-tertiary min-w-0 flex-1 rounded-[0.875rem] p-2.5',
            index > 0 && (index > 2 ? 'hidden xl:block' : 'hidden md:block'),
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
  schedule,
  initialLocalDate,
  authorizationScope,
  notificationBaseline,
  initialBoard,
}: {
  storeId: string;
  storeName: string;
  schedule: StoreSchedule;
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
  const { search, setSearch, register, reset } = operations;
  const initialFilters = useMemo(
    () => filtersFromUrl(new URLSearchParams(searchParams.toString()), initialLocalDate),
    [initialLocalDate, searchParams],
  );
  const { timeZone } = schedule;
  const [localDate, setLocalDate] = useState(initialLocalDate);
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
  const [searchOpen, setSearchOpen] = useState(false);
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
      if (nextFilters === current.filters) return current;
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
    [ringsHere, scheduleRefresh, setFirstOrderId, setRecentNewOrders, storeId],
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
  const connectionProblem = useConnectionProblem(connectionState);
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
  const toggleSoundFromShell = useCallback(() => void soundRef.current.toggle(), []);
  const openLatestOrder = useCallback(() => {
    setRecentNewOrders((current) => {
      const latest = current[0];
      if (latest) setSelectedOrderId(latest.orderId);
      return latest ? current.filter((item) => item.orderId !== latest.orderId) : current;
    });
  }, [setRecentNewOrders, setSelectedOrderId]);
  const activeFilterCount = getAdvancedFilterCount(filters, historyMode);

  useEffect(() => {
    register({
      recentOrderCount: recentNewOrders.length,
      soundEnabled: sound.enabled,
      soundActivating: sound.isActivating,
      onToggleSound: toggleSoundFromShell,
      onOpenLatestOrder: openLatestOrder,
    });
  }, [
    openLatestOrder,
    recentNewOrders.length,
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
    const query = searchQuery(search);
    const timeout = window.setTimeout(
      () => updateFilters((current) => (current.query === query ? current : { ...current, query })),
      query && ORDER_NUMBER.test(query) ? 250 : 400,
    );
    return () => window.clearTimeout(timeout);
  }, [search, updateFilters]);

  useEffect(() => {
    selectedOrderRef.current = selectedOrderId;
    const query = filtersToUrl(filters, selectedOrderId);
    const url = query ? `${pathname}?${query}` : pathname;
    // Só troca o endereço, sem router.replace: a navegação descarta a server action em
    // andamento e o Next perde a ação tocada até ela terminar (botão preso em "Enviando…").
    // O timer deixa a troca sozinha na fila do Next, depois de ele assumir o histórico.
    const timeout = window.setTimeout(() => {
      if (url === `${window.location.pathname}${window.location.search}`) return;
      window.history.replaceState(null, '', url);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [filters, pathname, selectedOrderId]);

  useEffect(() => {
    let timeout: number;
    const scheduleNextDay = () => {
      const currentDate = new Date();
      const nextDay = businessDayStart(
        schedule,
        addLocalDays(businessDate(schedule, currentDate), 1),
      );
      timeout = window.setTimeout(
        () => {
          const nextLocalDate = businessDate(schedule, new Date());
          setLocalDate((previous) => {
            updateFilters((current) =>
              current.localDate === previous ? { ...current, localDate: nextLocalDate } : current,
            );
            return nextLocalDate;
          });
          scheduleNextDay();
        },
        Math.max(1_000, nextDay.getTime() - currentDate.getTime() + 1_000),
      );
    };
    scheduleNextDay();
    return () => window.clearTimeout(timeout);
  }, [schedule, updateFilters]);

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
        pageSize: laneKey === 'FINISHED' ? ORDER_HISTORY_PAGE_SIZE : ORDER_BOARD_LANE_PAGE_SIZE,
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
      // No histórico a tabela e a lista do celular estão na página; vale a que aparece.
      const target = [
        ...document.querySelectorAll<HTMLElement>(`[data-order-trigger="${previousId}"]`),
      ].find((element) => element.offsetParent !== null);
      const fallback = document.getElementById('orders-board-region');
      // A lista fica onde estava: o foco volta ao cartão sem rolar a tela.
      (target ?? fallback)?.focus({ preventScroll: true });
    });
  }

  function changeBoardView(showHistory: boolean) {
    if (showHistory === historyMode) return;
    updateFilters((current) => ({
      ...current,
      localDate,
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
  // Trocar de filtro recarrega o quadro: os números ficam até chegarem os novos.
  const latestCounts = boardQuery.data?.filterCounts;
  const [filterCounts, setFilterCounts] = useState(latestCounts);
  if (latestCounts && latestCounts !== filterCounts) setFilterCounts(latestCounts);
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
    activeOrderCount === 0 &&
    activeFilterCount === 0 &&
    !filters.query &&
    staleTotal === 0 &&
    !(boardQuery.data?.scheduled && boardQuery.data.scheduled.total > 0);
  // No computador o quadro ocupa a tela e cada coluna rola por dentro.
  // A busca também acha pedidos antigos, que não estão nas colunas. Eles vêm logo
  // abaixo do quadro, ou no lugar dele quando só há antigos.
  const foundStale = !historyMode && Boolean(filters.query) && staleTotal > 0;
  const onlyStaleFound = foundStale && boardOrderCount === 0 && !boardQuery.data?.scheduled?.total;
  const fitsScreen = !historyMode && !boardIsEmpty && !foundStale;
  // Com "Só atrasados", as abas contam os atrasados de cada etapa.
  const tabSummary =
    summary && boardQuery.data && filters.delayedOnly
      ? {
          ...summary,
          newCount: boardQuery.data.lanes.NEW.total,
          preparingCount: boardQuery.data.lanes.PREPARATION.total,
          readyCount: boardQuery.data.lanes.READY_AND_DELIVERY.total,
          deliveryCount: 0,
        }
      : summary;
  const activeFilters = describeActiveFilters(filters, search, historyMode);
  // A busca também alcança agendados e antigos, que ficam fora das colunas.
  const resultCount =
    boardQuery.data && filters.query === searchQuery(search)
      ? boardOrderCount +
        (historyMode ? 0 : (boardQuery.data.scheduled?.total ?? 0)) +
        (historyMode || !filters.query ? 0 : staleTotal)
      : null;

  function clearFilters() {
    setSearch('');
    updateFilters((current) => ({
      localDate: current.localDate,
      statuses: current.statuses,
    }));
  }

  /** Mostra a etapa que tem resultado quando a aba atual ficou vazia. */
  function showResults() {
    if (historyMode || !boardQuery.data) return;
    const { lanes } = boardQuery.data;
    if (lanes[mobileLane].total > 0) return;
    const lane = ACTIVE_LANES.find((key) => lanes[key].total > 0);
    if (lane) setMobileLane(lane);
  }

  function enableSound() {
    void sound.toggle();
  }

  function testSound() {
    void (sound.enabled ? sound.play() : sound.toggle());
  }

  const history = boardQuery.data?.history;
  const historyPagination = lanePaginationForRevision(lanePagination, filterRevision);
  const historyOrders = uniqueOrders(
    boardQuery.data?.lanes.FINISHED.items ?? [],
    historyPagination.items.FINISHED ?? [],
  );
  const historyCursor = laneCursorForPagination(
    lanePagination,
    filterRevision,
    'FINISHED',
    boardQuery.data?.lanes.FINISHED.nextCursor ?? null,
  );
  const filtersButton = (
    <button
      type="button"
      aria-expanded={advancedOpen}
      onClick={() => setAdvancedOpen((open) => !open)}
      className="text-text-primary hover:bg-surface-tertiary focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-[0.9375rem] font-semibold focus-visible:ring-2 focus-visible:outline-none"
    >
      <SlidersHorizontal className="size-[1.125rem]" aria-hidden="true" />
      Filtros
      {activeFilterCount > 0 ? (
        <span
          className="bg-brand-600 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs leading-5 font-bold text-white"
          aria-label={`${activeFilterCount} ${activeFilterCount === 1 ? 'filtro ativo' : 'filtros ativos'}`}
        >
          {activeFilterCount}
        </span>
      ) : null}
    </button>
  );

  return (
    <div className="orders-workspace" data-offline={connectionProblem ? 'true' : undefined}>
      <div className="orders-workspace-main" data-board={fitsScreen ? 'true' : undefined}>
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3">
          <h1 className="font-display text-text-primary text-[1.875rem] leading-9 font-semibold tracking-[-0.01em] xl:text-4xl xl:leading-11">
            Pedidos
          </h1>
          <div className="flex shrink-0 items-center gap-2 md:row-span-2">
            <OrdersSearchButton
              active={activeFilters.length > 0}
              open={searchOpen}
              onOpen={() => setSearchOpen(true)}
            />
            <OrdersHistoryButton historyMode={historyMode} onChange={changeBoardView} />
            <div className="hidden md:block">
              <OrdersViewSwitch historyMode={historyMode} onChange={changeBoardView} />
            </div>
          </div>
          <div className="max-md:col-span-2">
            <OrdersLiveLine
              activeCount={activeOrderCount}
              delayedCount={delayedCount}
              historyLabel={
                historyMode
                  ? history
                    ? historySummaryLine(history)
                    : 'Concluídos e cancelados do dia'
                  : undefined
              }
            />
          </div>
        </header>

        {sound.error && (
          <p className="bg-warning-light text-warning rounded-lg px-3 py-2 text-sm" role="status">
            {sound.error}
          </p>
        )}

        {connectionProblem ? (
          <OrdersConnectionNotice
            refreshing={boardQuery.isRefetching && boardQuery.fetchStatus === 'fetching'}
            onRefresh={() => void refresh()}
          />
        ) : null}

        {!historyMode ? <PrintAlerts storeId={storeId} /> : null}

        {!historyMode ? (
          tabSummary ? (
            <OrdersStageTabs summary={tabSummary} value={mobileLane} onChange={setMobileLane} />
          ) : (
            <div className="bg-surface-tertiary h-14 animate-pulse rounded-2xl md:hidden" />
          )
        ) : null}

        {!historyMode && !sound.enabled && !boardIsEmpty ? (
          <OrdersSoundNotice activating={sound.isActivating} onEnable={enableSound} />
        ) : null}

        {activeFilters.length > 0 ? (
          <OrdersActiveFilters descriptions={activeFilters} onClear={clearFilters} />
        ) : null}

        {!historyMode ? (
          <div className="hidden items-center justify-between gap-3 xl:flex">
            <OrdersQuickFilters filters={filters} counts={filterCounts} onChange={updateFilters} />
            <div className="flex shrink-0 items-center gap-1">
              {staleTotal > 0 && !filters.query ? (
                <OrdersStaleLine inline total={staleTotal} />
              ) : null}
              {filtersButton}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <OrderHistoryDay
              value={filters.localDate}
              today={localDate}
              onChange={(day) => updateFilters((current) => ({ ...current, localDate: day }))}
            />
            <div className="flex items-center gap-1">
              <OrderHistoryStatusFilter
                statuses={filters.statuses}
                summary={history}
                onChange={(statuses) => updateFilters((current) => ({ ...current, statuses }))}
              />
              <div className="hidden xl:block">{filtersButton}</div>
            </div>
          </div>
        )}

        <OrderFilters
          filters={filters}
          timeZone={timeZone}
          historyMode={historyMode}
          open={advancedOpen}
          onChange={updateFilters}
        />

        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {boardQuery.isFetching
            ? 'Atualizando pedidos.'
            : `${boardOrderCount} ${boardOrderCount === 1 ? 'pedido encontrado' : 'pedidos encontrados'}.`}
        </p>

        {activeOrderCount > 500 && (
          <p
            className="border-warning/40 bg-warning-light text-warning rounded-xl border px-4 py-3 text-sm"
            role="status"
          >
            A loja possui {activeOrderCount} pedidos ativos. Revise pedidos antigos e integrações
            pendentes.
          </p>
        )}

        {boardQuery.error && boardQuery.data && !connectionProblem && (
          <p
            className="border-warning/30 bg-warning-light text-warning rounded-xl border px-4 py-3 text-sm"
            role="status"
          >
            A atualização falhou. Os últimos pedidos confirmados continuam visíveis.
          </p>
        )}

        <div className="orders-board-slot min-w-0">
          {boardQuery.isLoading ? (
            historyMode ? (
              <OrderHistorySkeleton />
            ) : (
              <OrdersBoardSkeleton />
            )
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
          ) : boardQuery.data && historyMode ? (
            <div
              id="orders-board-region"
              role="region"
              aria-label="Histórico de pedidos"
              tabIndex={-1}
              className="flex flex-col gap-3 focus:outline-none"
            >
              <OrderHistoryList
                orders={historyOrders}
                timeZone={timeZone}
                selectedOrderId={selectedOrderId}
                filtered={activeFilters.length > 0 || filters.statuses?.length === 1}
                onSelect={setSelectedOrderId}
              />
              {historyPagination.errorLanes.FINISHED ? (
                <p className="text-error text-center text-sm" role="status">
                  Não foi possível carregar mais pedidos.
                </p>
              ) : null}
              {historyCursor ? (
                <OrderHistoryLoadMore
                  loaded={historyOrders.length}
                  total={boardQuery.data.lanes.FINISHED.total}
                  loading={Boolean(historyPagination.loadingLanes.FINISHED)}
                  onLoadMore={() => void loadMore('FINISHED')}
                />
              ) : null}
            </div>
          ) : boardQuery.data && !onlyStaleFound ? (
            <div
              id="orders-board-region"
              role="region"
              aria-label="Quadro operacional de pedidos"
              tabIndex={-1}
              className="focus:outline-none xl:h-full"
            >
              <div className="flex flex-col gap-3 md:grid md:grid-cols-3 md:items-start xl:h-full xl:grid-cols-4 xl:grid-rows-[minmax(0,1fr)] xl:gap-3.5">
                {BOARD_COLUMN_GROUPS.map((group) => {
                  const sections = group.map((column) => {
                    const lane = boardQuery.data.lanes[column.lane];
                    const paginationIsCurrent = lanePagination.revision === filterRevision;
                    const allItems = uniqueOrders(
                      lane.items,
                      paginationIsCurrent ? (lanePagination.items[column.lane] ?? []) : [],
                    );
                    const items = column.only
                      ? allItems.filter((order) => order.status === column.only)
                      : allItems;
                    const total =
                      filters.delayedOnly && !column.only
                        ? lane.total
                        : filters.delayedOnly
                          ? items.length
                          : column.count(boardQuery.data.summary);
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
                    const splitOnMobile = column.lane === 'READY_AND_DELIVERY';
                    const hiddenOnMobile = column.lane !== mobileLane;
                    return (
                      <section
                        key={column.key}
                        id={
                          column.key === 'READY' ? undefined : `orders-lane-section-${column.lane}`
                        }
                        data-order-lane={column.lane}
                        data-order-column={column.key}
                        className={cn(
                          'md:bg-surface-tertiary flex min-w-0 flex-col md:rounded-[0.875rem] xl:max-h-full',
                          hiddenOnMobile && 'hidden md:flex',
                        )}
                        aria-label={column.title}
                      >
                        <header
                          className={cn(
                            'orders-column-header items-center justify-between gap-2.5 pb-2.5 md:px-3.5 md:pt-3',
                            splitOnMobile ? 'flex' : 'hidden md:flex',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={cn('size-2.5 shrink-0 rounded-full', column.dot)}
                              aria-hidden="true"
                            />
                            <h2
                              id={`orders-lane-${column.key}`}
                              className="text-text-primary truncate text-base leading-5 font-bold"
                            >
                              {column.title}
                            </h2>
                          </div>
                          <span
                            className={cn(
                              'inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-2 text-sm font-bold tabular-nums',
                              column.key === 'NEW' && total > 0
                                ? 'bg-brand-600 text-white'
                                : 'text-text-primary bg-[rgb(28_25_21/0.1)]',
                            )}
                            aria-label={orderCountLabel(total)}
                          >
                            {total}
                          </span>
                        </header>

                        <div className="orders-column-list">
                          <div className="space-y-3">
                            {items.length ? (
                              items.map((order) => (
                                <OrderCard
                                  key={order.id}
                                  order={order}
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
                                      canCancel={Boolean(order.nextActionLabel)}
                                      onOpen={() => setSelectedOrderId(order.id)}
                                    />
                                  }
                                />
                              ))
                            ) : (
                              <div className="border-border text-text-secondary flex items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-8 text-center text-sm">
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
                        </div>
                      </section>
                    );
                  });
                  if (group.length === 1) return sections;
                  // Tablet: Prontos e Em entrega dividem a última coluna, "Saída".
                  return (
                    <div
                      key="SAIDA"
                      role="group"
                      aria-label="Saída"
                      className={cn(
                        'flex min-w-0 flex-col gap-3 xl:contents',
                        mobileLane !== 'READY_AND_DELIVERY' && 'max-md:hidden',
                      )}
                    >
                      {sections}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {!historyMode && boardQuery.data?.scheduled && boardQuery.data.scheduled.total > 0 ? (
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

      {historyMode || staleTotal === 0 ? null : foundStale ? (
        <section aria-labelledby="orders-stale-found" className="space-y-2.5 xl:max-w-3xl">
          <h2 id="orders-stale-found" className="text-text-primary text-base font-bold">
            {staleTotal} {staleTotal === 1 ? 'antigo encontrado' : 'antigos encontrados'}
          </h2>
          <StaleOrderList
            orders={boardQuery.data?.stale?.items ?? []}
            now={boardQuery.dataUpdatedAt}
            selectedOrderId={selectedOrderId}
            label="Pedidos antigos encontrados"
            onSelect={setSelectedOrderId}
          />
        </section>
      ) : (
        <div className="xl:hidden">
          <OrdersStaleLine total={staleTotal} />
        </div>
      )}

      <OrdersSearchSheet
        open={searchOpen}
        onOpenChange={setSearchOpen}
        search={search}
        onSearchChange={setSearch}
        filters={filters}
        historyMode={historyMode}
        resultCount={resultCount}
        onChange={(patch) => updateFilters((current) => ({ ...current, ...patch }))}
        onClear={clearFilters}
        onShowResults={showResults}
      />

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
