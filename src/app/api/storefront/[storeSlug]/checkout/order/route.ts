import { z } from 'zod';

import { createOrderAction } from '@/features/orders/actions';
import { slugSchema } from '@/schemas/store';
import { actionError, ValidationError } from '@/server/errors';
import {
  applyConsumerHeaders,
  assertConsumerMutationRequest,
  readConsumerJson,
} from '@/server/http/consumer-route';

export const dynamic = 'force-dynamic';

const MAX_ORDER_BODY_BYTES = 256 * 1_024;
const paramsSchema = z.object({ storeSlug: slugSchema }).strict();

/**
 * Envio do pedido do cardápio. Por uma rota, e não direto pela Server Action: gravar o
 * cookie do aparelho dentro da action faz o Next remontar a página do checkout antes de
 * responder, e o cliente espera por uma página que vai deixar.
 */
export async function POST(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  try {
    assertConsumerMutationRequest(request, MAX_ORDER_BODY_BYTES);
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) throw new ValidationError('Loja inválida.');
    const body = await readConsumerJson(request, MAX_ORDER_BODY_BYTES);
    const { order, payment } = (body ?? {}) as { order?: unknown; payment?: unknown };
    // Recusas do pedido (valor mudou, fora da área) são respostas normais, com `success: false`.
    return applyConsumerHeaders(
      Response.json(await createOrderAction(params.data.storeSlug, order, payment)),
    );
  } catch (error) {
    return applyConsumerHeaders(Response.json(actionError(error), { status: 400 }));
  }
}
