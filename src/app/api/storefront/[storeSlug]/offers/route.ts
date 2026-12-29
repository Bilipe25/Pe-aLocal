import { menuBatch, previewMenuEnabled } from '@/server/queries/public-banners';
import { getPublicCatalog } from '@/server/queries/public-store';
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
    const offers = await getPublicOffers(store.id, store.tenantId, store.timeZone);
    const catalog = previewMenuEnabled()
      ? await getPublicCatalog(
          store.id,
          store.tenantId,
          store.customization.categoryImages,
          store.timeZone,
        )
      : undefined;
    const menu = catalog
      ? await menuBatch(
          store,
          catalog,
          offers,
          new URL(_request.url).searchParams.get('mode') === 'table',
        )
      : undefined;
    const known = _request.headers.get('X-Catalog-Revision');
    // Somente um cardápio aberto com uma revisão diferente recebe a nova lista.
    const categories =
      known && menu?.catalogRevision && known !== menu.catalogRevision ? catalog : undefined;
    return Response.json(
      { offers, menu, categories },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return errorToResponse(error);
  }
}
