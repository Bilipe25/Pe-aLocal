import { z } from 'zod';

import { slugSchema } from '@/schemas/store';
import { errorToResponse, NotFoundError, ValidationError } from '@/server/errors';
import { getStoreStockEffect } from '@/server/queries/out-of-stock';
import { getPublicStoreScopeBySlug } from '@/server/queries/public-store';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ storeSlug: slugSchema }).strict();

const headers = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
} as const;

/**
 * Carimbo do que acabou hoje. O cardápio aberto confere a cada poucos segundos
 * e só recarrega quando ele muda; as leituras vêm do cache, sem ir ao banco.
 */
export async function GET(_request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  try {
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) throw new ValidationError();
    const store = await getPublicStoreScopeBySlug(params.data.storeSlug);
    if (!store) throw new NotFoundError('Loja');
    const { stamp } = await getStoreStockEffect(store.id, store.tenantId);
    return Response.json({ stamp }, { headers });
  } catch (error) {
    const response = errorToResponse(error);
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    return response;
  }
}
