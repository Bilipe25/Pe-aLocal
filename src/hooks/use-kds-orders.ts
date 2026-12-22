'use client';

import { useQuery } from '@tanstack/react-query';

import { runOrderQuery } from '@/features/orders/query-client';
import type { OrderRealtimeState } from '@/hooks/use-order-realtime';
import { kdsQueryKeys } from '@/lib/query/keys/kds';
import { isTimeoutError, withTimeout } from '@/lib/with-timeout';
import type { KdsSnapshotDTO } from '@/types/kds';

export { kdsQueryKeys } from '@/lib/query/keys/kds';

/** Rede ruim não pode segurar a leitura para sempre: aborta, avisa e tenta no próximo ciclo. */
export const KDS_READ_TIMEOUT_MS = 10_000;

/** Falha que o servidor explicou (sessão, permissão, loja): tentar de novo não resolve. */
export class KdsSyncError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'KdsSyncError';
  }
}

export function kdsPollingInterval(state: OrderRealtimeState) {
  return state === 'connected' ? 25_000 : 15_000;
}

export async function fetchKdsSnapshot(
  storeId: string,
  signal?: AbortSignal,
): Promise<KdsSnapshotDTO> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const result = await withTimeout(
      runOrderQuery('kdsSnapshot', { storeId }, controller.signal),
      KDS_READ_TIMEOUT_MS,
      () => controller.abort(),
    );
    if (!result.success) throw new KdsSyncError(result.error.code, result.error.message);
    return result.data;
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}

export function useKdsOrders(
  storeId: string,
  authorizationScope: string,
  initialData: KdsSnapshotDTO,
  realtimeState: OrderRealtimeState,
) {
  return useQuery({
    queryKey: kdsQueryKeys.snapshot(storeId, authorizationScope),
    queryFn: ({ signal }) => fetchKdsSnapshot(storeId, signal),
    initialData,
    staleTime: 5_000,
    // Sem resposta no limite: mostra o aviso já, em vez de esperar mais duas tentativas.
    retry: (failures, error) =>
      !(error instanceof KdsSyncError) && !isTimeoutError(error) && failures < 2,
    refetchInterval: kdsPollingInterval(realtimeState),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
}
