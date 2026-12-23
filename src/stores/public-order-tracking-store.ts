'use client';

import { create } from 'zustand';

import type { PublicOrderHistoryRecord } from '@/stores/public-order-history-store';
import type { CustomerOrderSummaryDTO } from '@/types/order-tracking';

interface PublicOrderTrackingState {
  /** Último estado conhecido de cada pedido, pelo código do aparelho. */
  byToken: Record<string, CustomerOrderSummaryDTO>;
  /** Relógio do aparelho desde a abertura da página, no momento da resposta. */
  receivedAt: number;
  failed: boolean;
  /** Atualiza e devolve os códigos que a loja não reconhece mais. */
  load: (records: PublicOrderHistoryRecord[], storeSlug: string) => Promise<string[]>;
}

function isSummary(value: unknown): value is CustomerOrderSummaryDTO {
  if (!value || typeof value !== 'object') return false;
  const state = value as Record<string, unknown>;
  return (
    typeof state.orderNumber === 'number' &&
    typeof state.modality === 'string' &&
    typeof state.status === 'string' &&
    typeof state.paymentStatus === 'string' &&
    typeof state.version === 'number'
  );
}

async function fetchSummaries(tokens: string[], storeSlug: string) {
  const response = await fetch('/api/orders/history', {
    method: 'POST',
    cache: 'no-store',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ storeSlug, trackingTokens: tokens }),
  });
  if (!response.ok) throw new Error('Falha ao atualizar pedidos');
  const payload: unknown = await response.json();
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('orders' in payload) ||
    !Array.isArray(payload.orders)
  ) {
    throw new Error('Resposta inválida do histórico');
  }
  return payload.orders as unknown[];
}

let request: { key: string; promise: Promise<string[]> } | null = null;

/**
 * Os pedidos já carregados ficam aqui enquanto a página está aberta: voltar à
 * aba mostra a lista na hora e atualiza por trás. Nada disso vai para o disco.
 */
export const usePublicOrderTrackingStore = create<PublicOrderTrackingState>()((set) => ({
  byToken: {},
  receivedAt: 0,
  failed: false,

  load: (records, storeSlug) => {
    const tokens = records.map((record) => record.trackingToken);
    if (tokens.length === 0) return Promise.resolve([]);
    const key = [storeSlug, ...tokens].join(':');
    if (request?.key === key) return request.promise;

    const promise = fetchSummaries(tokens, storeSlug)
      .then((orders) => {
        const missing: string[] = [];
        const loaded: Record<string, CustomerOrderSummaryDTO> = {};
        tokens.forEach((token, index) => {
          const order = orders[index];
          if (isSummary(order)) loaded[token] = order;
          else missing.push(token);
        });
        set((state) => {
          const byToken = { ...state.byToken, ...loaded };
          for (const token of missing) delete byToken[token];
          return { byToken, receivedAt: performance.now(), failed: false };
        });
        return missing;
      })
      .catch(() => {
        set({ failed: true });
        return [];
      })
      .finally(() => {
        if (request?.promise === promise) request = null;
      });
    request = { key, promise };
    return promise;
  },
}));
