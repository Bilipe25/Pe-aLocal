'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useOrderRealtime } from '@/hooks/use-order-realtime';
import type { StoreDayView } from '@/types/store-day';

import { getStoreDayAction } from './actions';

export const CONNECTION_ERROR = 'Sem resposta do servidor. Confira a conexão e tente de novo.';
const REFRESH_MS = 30_000;

/** Os números do dia, sempre do servidor. Atualiza com os pedidos e a cada 30 segundos. */
export function useStoreDay(storeId: string, initial: StoreDayView, date?: string) {
  const client = useQueryClient();
  const queryKey = ['store-day', storeId, date ?? 'current'];
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const result = await getStoreDayAction({ storeId, date });
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
    initialData: initial,
    refetchInterval: REFRESH_MS,
    retry: 1,
  });
  const refresh = () => void client.invalidateQueries({ queryKey: ['store-day', storeId] });
  useOrderRealtime(storeId, {
    onNewOrder: refresh,
    onOrderUpdated: refresh,
    onPaymentUpdated: refresh,
    onDiningRoomUpdated: refresh,
    onReconcileRequired: refresh,
  });
  return {
    view: query.data,
    /** Os números na tela continuam; só avisa que podem estar velhos. */
    offline: query.isError,
    refresh: () => query.refetch(),
    setView: (view: StoreDayView) => client.setQueryData(queryKey, view),
  };
}
