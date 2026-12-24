'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { runOrderQuery } from '@/features/orders/query-client';
import type { CourierOptionDTO } from '@/types/courier';

function couriersQuery(storeId: string) {
  return {
    queryKey: ['orders', storeId, 'couriers'] as const,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<CourierOptionDTO[]> => {
      const result = await runOrderQuery('couriers', undefined, signal);
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
    staleTime: 15_000,
    retry: 1,
  };
}

/** Entregadores ativos. A lista já vem pronta antes do toque em "Despachar". */
export function useCouriers(storeId: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const query = useQuery({ ...couriersQuery(storeId), enabled });
  return {
    couriers: query.data ?? [],
    /** Lista atual na hora do toque; sem resposta, segue sem entregador. */
    loadCouriers: () =>
      queryClient.fetchQuery(couriersQuery(storeId)).catch(() => [] as CourierOptionDTO[]),
  };
}
