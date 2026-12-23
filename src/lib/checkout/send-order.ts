import type { CreateOrderData } from '@/features/orders/actions';
import type { ActionResult } from '@/server/errors';

/**
 * Envia o pedido. Sem resposta legível, lança erro: a chave do pedido continua guardada
 * e tentar de novo não cria outro.
 */
export async function sendOrder(
  storeSlug: string,
  order: unknown,
  payment: { deviceSessionId?: string },
): Promise<ActionResult<CreateOrderData>> {
  const response = await fetch(`/api/storefront/${encodeURIComponent(storeSlug)}/checkout/order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    credentials: 'same-origin',
    body: JSON.stringify({ order, payment }),
  });
  const result = (await response.json()) as ActionResult<CreateOrderData> | null;
  if (typeof result?.success !== 'boolean') throw new Error('order_response_invalid');
  return result;
}
