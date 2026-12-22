import type {
  OrderQueryName,
  OrderQueryResult,
} from '@/app/(dashboard)/dashboard/api/orders/query/route';

export const ORDER_QUERY_ENDPOINT = '/dashboard/api/orders/query';

/**
 * Lê dados da Central de pedidos pela rota dedicada, em paralelo com as ações
 * do lojista (veja a rota). Devolve o mesmo resultado das Server Actions.
 */
export async function runOrderQuery<K extends OrderQueryName>(
  query: K,
  input?: unknown,
  signal?: AbortSignal,
): Promise<OrderQueryResult<K>> {
  const response = await fetch(ORDER_QUERY_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, input }),
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
  });
  // Sessão vencida: o middleware manda para o login em vez de responder a consulta.
  if (response.redirected && new URL(response.url).pathname === '/login') {
    return {
      success: false,
      error: { code: 'AUTHENTICATION_ERROR', message: 'Sua sessão expirou. Entre de novo.' },
    } as OrderQueryResult<K>;
  }
  const result = (await response.json().catch(() => null)) as OrderQueryResult<K> | null;
  if (!result || typeof result !== 'object' || !('success' in result)) {
    throw new Error('Não foi possível atualizar os pedidos. Tente de novo.');
  }
  return result;
}
