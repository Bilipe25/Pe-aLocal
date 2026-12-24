import 'server-only';

import { updateTag } from 'next/cache';

import { CACHE_TAGS } from '@/server/cache';
import { listStoreAssetIds } from '@/server/repositories/store-asset.repository';

/**
 * O cardápio, a disponibilidade e as imagens públicas são cacheados; a mudança
 * de status precisa valer na hora. Sem limpar as imagens, a resposta "não
 * encontrada" guardada enquanto a loja estava fora deixaria as fotos quebradas
 * por alguns minutos depois de reativar.
 */
export async function invalidateStorefront(store: { id: string; slug: string }) {
  updateTag(CACHE_TAGS.store(store.id));
  updateTag(CACHE_TAGS.storeSlug(store.slug));
  updateTag(CACHE_TAGS.capabilities(store.id));
  const assetIds = await listStoreAssetIds(store.id);
  assetIds.forEach((assetId) => updateTag(CACHE_TAGS.asset(assetId)));
}
