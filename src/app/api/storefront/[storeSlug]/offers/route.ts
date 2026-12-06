import { getPublicStoreBySlug } from '@/server/queries/public-store';
import { getPublicOffers } from '@/server/queries/public-offers';
import { errorToResponse, NotFoundError } from '@/server/errors';
export const dynamic = 'force-dynamic';
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ storeSlug: string }> },
) {
  try {
    const store = await getPublicStoreBySlug((await params).storeSlug);
    if (!store) throw new NotFoundError('Loja');
    return Response.json(
      { offers: await getPublicOffers(store.id, store.tenantId, store.timeZone) },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return errorToResponse(error);
  }
}
