import { z } from 'zod';

import { slugSchema } from '@/schemas/store';
import { errorToResponse, NotFoundError, ValidationError } from '@/server/errors';
import { getPublicStoreScopeBySlug } from '@/server/queries/public-store';
import { getPublicStoreAvailabilityInputForTenant } from '@/server/services/store-availability.service';

export const dynamic = 'force-dynamic';

const paramsSchema = z.object({ storeSlug: slugSchema }).strict();

const headers = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
} as const;

/**
 * Entradas atuais de disponibilidade, sem cache. A vitrine estática usa esta
 * rota para confirmar o status quando o HTML servido já tem algum tempo, ou
 * quando a aba volta ao primeiro plano. O checkout continua revalidando no
 * servidor antes de aceitar o pedido.
 */
export async function GET(_request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  try {
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) throw new ValidationError();
    const store = await getPublicStoreScopeBySlug(params.data.storeSlug);
    if (!store) throw new NotFoundError('Loja');
    const input = await getPublicStoreAvailabilityInputForTenant(store.tenantId, store.id);
    return Response.json({ input, generatedAt: Date.now() }, { headers });
  } catch (error) {
    const response = errorToResponse(error);
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    return response;
  }
}
