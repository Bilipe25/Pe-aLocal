import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import {
  applyConfirmedBoardTransition,
  applyTransitionToItem,
  type ConfirmedOrderTransition,
} from '@/domain/orders/order-board-transition';
import { invalidateOperationalOrderData } from '@/lib/query/invalidation';
import { orderQueryKeys } from '@/lib/query/keys/orders';
import type { OrderBoardSnapshotDTO, OrderQueuePageDTO } from '@/types/order-query';

/**
 * Leva para o quadro e para a lista, sem ida ao servidor, a mudança que a ação
 * acabou de confirmar. As consultas continuam marcadas para recarregar depois.
 */
export function applyConfirmedOrderTransition(
  queryClient: QueryClient,
  storeId: string,
  transition: ConfirmedOrderTransition,
) {
  // Uma consulta já na fila pode responder depois com o quadro de antes da
  // ação e desfazer esta atualização. Descarta as que estão em andamento; a
  // recarga pedida logo em seguida traz o estado novo.
  void queryClient.cancelQueries({ queryKey: orderQueryKeys.boardStore(storeId) });
  void queryClient.cancelQueries({ queryKey: orderQueryKeys.queueStore(storeId) });
  queryClient.setQueriesData<OrderBoardSnapshotDTO>(
    { queryKey: orderQueryKeys.boardStore(storeId) },
    (current) => (current?.lanes ? applyConfirmedBoardTransition(current, transition) : current),
  );
  queryClient.setQueriesData<InfiniteData<OrderQueuePageDTO>>(
    { queryKey: orderQueryKeys.queueStore(storeId) },
    (current) =>
      current?.pages
        ? {
            ...current,
            pages: current.pages.map((page) => ({
              ...page,
              items: page.items.map((item) => applyTransitionToItem(item, transition)),
            })),
          }
        : current,
  );
}

/**
 * Recarrega primeiro o detalhe do pedido (as consultas do painel rodam uma de
 * cada vez) e o resto em segundo plano. Resolve quando o detalhe chega.
 */
export async function refreshAfterConfirmedTransition(queryClient: QueryClient, storeId: string) {
  const details = queryClient.invalidateQueries({
    queryKey: orderQueryKeys.detailsStore(storeId),
  });
  void invalidateOperationalOrderData(queryClient, { storeId }).catch(() => undefined);
  void queryClient
    .invalidateQueries({ queryKey: orderQueryKeys.historyStore(storeId) })
    .catch(() => undefined);
  void queryClient
    .invalidateQueries({ queryKey: orderQueryKeys.internalNotesStore(storeId) })
    .catch(() => undefined);
  await details;
}

/**
 * Diz se o quadro já mostra o pedido nesta versão (ou mais nova). O evento em
 * tempo real de uma ação feita neste aparelho chega depois da atualização
 * local; recarregar de novo só enfileira consultas repetidas.
 */
export function isOrderVersionOnBoard(
  queryClient: QueryClient,
  storeId: string,
  orderId: string,
  version: number | undefined,
) {
  if (typeof version !== 'number') return false;
  return queryClient
    .getQueriesData<OrderBoardSnapshotDTO>({ queryKey: orderQueryKeys.boardStore(storeId) })
    .some(([, snapshot]) =>
      [...Object.values(snapshot?.lanes ?? {}), snapshot?.scheduled, snapshot?.stale].some(
        (section) => section?.items.some((item) => item.id === orderId && item.version >= version),
      ),
    );
}
