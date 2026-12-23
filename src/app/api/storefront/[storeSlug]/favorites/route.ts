import { z } from 'zod';

import { slugSchema } from '@/schemas/store';
import { errorToResponse, NotFoundError, ValidationError } from '@/server/errors';
import { getPublicCatalog, getPublicStoreSnapshotBySlug } from '@/server/queries/public-store';

export const dynamic = 'force-dynamic';

const MAX_THUMBNAILS = 2;
const paramsSchema = z.object({ storeSlug: slugSchema }).strict();
const idsSchema = z.array(z.guid()).min(1).max(50);

/**
 * Quantos favoritos deste aparelho ainda estão no cardápio e as fotos dos mais
 * recentes. Lê só o cardápio público, que já fica em cache: não consulta o
 * banco a cada visita e não sabe quem é o cliente.
 */
export async function GET(request: Request, context: { params: Promise<{ storeSlug: string }> }) {
  try {
    const params = paramsSchema.safeParse(await context.params);
    const ids = idsSchema.safeParse(new URL(request.url).searchParams.get('ids')?.split(','));
    if (!params.success || !ids.success) throw new ValidationError();

    const store = await getPublicStoreSnapshotBySlug(params.data.storeSlug);
    if (!store) throw new NotFoundError('Loja');
    const categories = await getPublicCatalog(store.id, store.tenantId, [], store.timeZone);
    const productById = new Map(
      categories.flatMap((category) => category.products.map((product) => [product.id, product])),
    );
    const saved = [...new Set(ids.data)].flatMap((id) => productById.get(id) ?? []);

    return Response.json(
      {
        count: saved.length,
        thumbnails: saved
          .slice(0, MAX_THUMBNAILS)
          .map(({ id, name, imageUrl, imageAssetId }) => ({ id, name, imageUrl, imageAssetId })),
      },
      { headers: { 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' } },
    );
  } catch (error) {
    return errorToResponse(error);
  }
}
