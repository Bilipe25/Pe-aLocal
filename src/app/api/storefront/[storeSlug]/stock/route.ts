import { z } from 'zod';

import { slugSchema } from '@/schemas/store';
import { errorToResponse, NotFoundError, ValidationError } from '@/server/errors';
import { getPublicStoreScopeBySlug } from '@/server/queries/public-store';
import { getStorefrontStamp } from '@/server/queries/storefront-stamp';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ storeSlug: slugSchema }).strict();

const headers = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
} as const;

/**
 * Carimbo do que acabou hoje e do tempo extra. O cardápio aberto confere a cada poucos segundos
 * e só recarrega quando ele muda; as leituras vêm do cache, sem ir ao banco.
 */
export async function GET(_request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  try {
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) throw new ValidationError();
    const store = await getPublicStoreScopeBySlug(params.data.storeSlug);
    if (!store) throw new NotFoundError('Loja');
    const stamp = await getStorefrontStamp({ ...store, slug: params.data.storeSlug });
    return Response.json({ stamp }, { headers });
  } catch (error) {
    const response = errorToResponse(error);
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    return response;
  }
}
