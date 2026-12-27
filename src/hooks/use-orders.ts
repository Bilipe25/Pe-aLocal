'use client';

import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { runOrderQuery } from '@/features/orders/query-client';
import { ORDER_NOTIFICATION_SEEN_EVENT_LIMIT } from '@/features/orders/query-constants';
import type { OrderRealtimeState } from '@/hooks/use-order-realtime';
import { orderQueryKeys, safeOrderBoardFilterKey } from '@/lib/query/keys/orders';
import type {
  OrderBoardFilters,
  OrderBoardSnapshotDTO,
  OrderNotificationSignalsDTO,
  OrderQueueFilters,
} from '@/types/order-query';
import { useEffect, useEffectEvent, useRef } from 'react';

const NOTIFICATION_CLIENT_EVENT_WINDOW = 200;

export { orderQueryKeys } from '@/lib/query/keys/orders';

export function orderPollingInterval(state: OrderRealtimeState) {
  return state === 'connected' ? 25_000 : 15_000;
}

function actionData<T>(
  result: { success: true; data: T } | { success: false; error: { message: string } },
): T {
  if (!result.success) throw new Error(result.error.message);
  return result.data;
}

export function useOrderQueue(
  storeId: string | null,
  authorizationScope: string,
  filters: Omit<OrderQueueFilters, 'cursor'>,
  searchToken = 'none',
) {
  const queryKey = orderQueryKeys.queue(storeId, authorizationScope, filters, searchToken);
  return useInfiniteQuery({
    queryKey,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
      const result = await runOrderQuery(
        'orderQueue',
        { ...filters, cursor: pageParam ?? undefined },
        signal,
      );
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
      return actionData(result);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(storeId),
    staleTime: 15_000,
    retry: 2,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
}

export function useOrderBoard(
  storeId: string | null,
  authorizationScope: string,
  filters: OrderBoardFilters,
  searchToken = 'none',
  initial?: { filters: OrderBoardFilters; snapshot: OrderBoardSnapshotDTO },
) {
  const initialMatches =
    initial &&
    JSON.stringify(safeOrderBoardFilterKey(initial.filters)) ===
      JSON.stringify(safeOrderBoardFilterKey(filters)) &&
    !filters.query;

  return useQuery({
    queryKey: orderQueryKeys.board(storeId, authorizationScope, filters, searchToken),
    queryFn: async ({ signal }) => {
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
      const result = actionData(await runOrderQuery('orderBoardSnapshot', filters, signal));
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
      return result;
    },
    enabled: Boolean(storeId),
    initialData: initialMatches ? initial.snapshot : undefined,
    staleTime: 15_000,
    retry: 2,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
}

export function useStaleOrders(storeId: string, authorizationScope: string, limit: number) {
  return useQuery({
    queryKey: orderQueryKeys.stale(storeId, authorizationScope, limit),
    queryFn: async ({ signal }) =>
      actionData(await runOrderQuery('staleOrders', { limit }, signal)),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}

export function useOrderBoardTemporalSummary(
  storeId: string | null,
  authorizationScope: string,
  filters: OrderBoardFilters,
  searchToken: string,
) {
  return useQuery({
    queryKey: orderQueryKeys.boardTemporalSummary(
      storeId,
      authorizationScope,
      filters,
      searchToken,
    ),
    queryFn: async ({ signal }) => {
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
      const result = actionData(await runOrderQuery('orderBoardTemporalSummary', filters, signal));
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
      return result;
    },
    enabled: Boolean(storeId),
    staleTime: 55_000,
    retry: 1,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}

export function useOrderNotificationSignals(
  storeId: string | null,
  authorizationScope: string,
  initialBaseline: OrderNotificationSignalsDTO,
  pollingInterval: number,
  onSignals: (
    signals: Array<{
      eventId: string;
      orderId: string;
      orderNumber: number;
      isNew: boolean;
    }>,
  ) => void,
  onReconcileRequired: () => void,
) {
  const emitSignals = useEffectEvent(onSignals);
  const reconcile = useEffectEvent(onReconcileRequired);
  const getPollingInterval = useEffectEvent(() => pollingInterval);
  const getInitialBaseline = useEffectEvent(() => initialBaseline);
  const rescheduleRef = useRef<((interval: number) => void) | null>(null);

  useEffect(() => {
    if (!storeId) return;
    const baseline = getInitialBaseline();
    let cursor = baseline.nextCursor;
    let initialized = true;
    let stopped = false;
    let running = false;
    let consecutiveFailures = 0;
    let timeout: number | undefined;
    let nextPollAt: number | undefined;
    const processedEventIds = new Map(
      baseline.processedEventIds
        .slice(-NOTIFICATION_CLIENT_EVENT_WINDOW)
        .map((eventId) => [eventId, Date.now()]),
    );

    const poll = async () => {
      if (stopped || running || document.visibilityState === 'hidden') return;
      if (timeout !== undefined) {
        window.clearTimeout(timeout);
        timeout = undefined;
        nextPollAt = undefined;
      }
      running = true;
      const pendingSignals: Array<{
        eventId: string;
        orderId: string;
        orderNumber: number;
        isNew: boolean;
      }> = [];
      try {
        let hasMore = false;
        let pages = 0;
        do {
          const data = actionData(
            await runOrderQuery('orderNotificationSignals', {
              cursor,
              seenEventIds: [...processedEventIds.keys()],
            }),
          );
          if (stopped) return;
          cursor = data.nextCursor;
          const observedAt = Date.now();
          for (const eventId of data.processedEventIds) processedEventIds.set(eventId, observedAt);
          for (const [eventId, firstObservedAt] of processedEventIds) {
            if (firstObservedAt < observedAt - 6 * 60 * 1_000) processedEventIds.delete(eventId);
          }
          if (processedEventIds.size >= ORDER_NOTIFICATION_SEEN_EVENT_LIMIT) {
            while (processedEventIds.size > NOTIFICATION_CLIENT_EVENT_WINDOW) {
              const oldest = processedEventIds.keys().next().value;
              if (!oldest) break;
              processedEventIds.delete(oldest);
            }
            reconcile();
          }
          if (initialized && data.items.length) pendingSignals.push(...data.items);
          initialized = true;
          hasMore = data.hasMore;
          pages += 1;
        } while (hasMore && pages < 10 && !stopped);
        if (hasMore && !stopped) {
          nextPollAt = Date.now();
          timeout = window.setTimeout(poll, 0);
          return;
        }
        consecutiveFailures = 0;
      } catch {
        consecutiveFailures += 1;
        if (consecutiveFailures >= 3) {
          consecutiveFailures = 0;
          reconcile();
        }
      } finally {
        running = false;
        if (!stopped && pendingSignals.length) emitSignals(pendingSignals);
        if (!stopped && timeout === undefined) {
          const interval = getPollingInterval();
          nextPollAt = Date.now() + interval;
          timeout = window.setTimeout(poll, interval);
        }
      }
    };

    const pollWhenVisible = () => {
      if (document.visibilityState === 'visible') void poll();
    };
    rescheduleRef.current = (interval) => {
      const proposedPollAt = Date.now() + interval;
      if (nextPollAt !== undefined && nextPollAt <= proposedPollAt) return;
      if (timeout !== undefined) window.clearTimeout(timeout);
      nextPollAt = proposedPollAt;
      timeout = window.setTimeout(poll, interval);
    };
    void poll();
    window.addEventListener('focus', pollWhenVisible);
    document.addEventListener('visibilitychange', pollWhenVisible);
    return () => {
      stopped = true;
      rescheduleRef.current = null;
      if (timeout !== undefined) window.clearTimeout(timeout);
      window.removeEventListener('focus', pollWhenVisible);
      document.removeEventListener('visibilitychange', pollWhenVisible);
    };
  }, [authorizationScope, storeId]);

  useEffect(() => {
    rescheduleRef.current?.(pollingInterval);
  }, [pollingInterval]);
}

export function useOrderDetails(
  storeId: string | null,
  authorizationScope: string,
  orderId: string | null,
) {
  return useQuery({
    queryKey: orderQueryKeys.details(storeId, authorizationScope, orderId),
    queryFn: async ({ signal }) => {
      if (!orderId) throw new Error('Pedido não selecionado.');
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
      return actionData(await runOrderQuery('orderDetails', { orderId }, signal));
    },
    enabled: Boolean(storeId && orderId),
    staleTime: 10_000,
    retry: 1,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}

export function useOrderHistory(
  storeId: string | null,
  authorizationScope: string,
  orderId: string | null,
  enabled: boolean,
) {
  return useInfiniteQuery({
    queryKey: orderQueryKeys.history(storeId, authorizationScope, orderId),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      if (!orderId) throw new Error('Pedido não selecionado.');
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
      return actionData(
        await runOrderQuery(
          'orderHistory',
          { orderId, cursor: pageParam ?? undefined, pageSize: 20 },
          signal,
        ),
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(enabled && storeId && orderId),
    staleTime: 30_000,
    retry: 1,
  });
}

export function useOrderInternalNotes(
  storeId: string | null,
  authorizationScope: string,
  orderId: string | null,
  enabled: boolean,
) {
  return useInfiniteQuery({
    queryKey: orderQueryKeys.internalNotes(storeId, authorizationScope, orderId),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      if (!orderId) throw new Error('Pedido não selecionado.');
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
      return actionData(
        await runOrderQuery(
          'orderInternalNotes',
          { orderId, cursor: pageParam ?? undefined, pageSize: 20 },
          signal,
        ),
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(enabled && storeId && orderId),
    staleTime: 15_000,
    retry: 1,
  });
}

export function useOrderMetrics(
  storeId: string | null,
  authorizationScope: string,
  localDate: string,
  pollingInterval = 20_000,
) {
  return useQuery({
    queryKey: orderQueryKeys.metrics(storeId, authorizationScope, localDate),
    queryFn: async ({ signal }) => {
      if (signal.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
      return actionData(await runOrderQuery('dailyOrderMetrics', { localDate }, signal));
    },
    enabled: Boolean(storeId && localDate),
    staleTime: 30_000,
    retry: 2,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: pollingInterval,
    refetchIntervalInBackground: false,
  });
}
