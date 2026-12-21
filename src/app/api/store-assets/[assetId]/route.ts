import { unstable_cache } from 'next/cache';

import { CACHE_TAGS } from '@/server/cache';
import * as assetRepo from '@/server/repositories/store-asset.repository';
import { fetchDevelopmentAssetFallback } from '@/server/storage/dev-asset-fallback';
import { serveStoreAsset } from '@/server/storage/store-asset-response';

async function getCachedPublicAsset(assetId: string) {
  return unstable_cache(
    () => assetRepo.findPublicStoreAsset(assetId),
    ['public-store-asset', assetId],
    { revalidate: 300, tags: [CACHE_TAGS.asset(assetId)] },
  )();
}

function developmentFailureCode(error: unknown) {
  if (process.env.NODE_ENV === 'production') return null;
  if (error instanceof Error) {
    if (error.message.includes('STORE_ASSETS_R2')) return 'missing-r2-binding';
    if (error.message.includes('initOpenNextCloudflareForDev')) return 'cloudflare-context';
    if (error.message.includes('local Postgres connection string')) {
      return 'hyperdrive-local-connection';
    }
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    return `runtime-${error.code.toLowerCase()}`;
  }
  return 'runtime-unavailable';
}

export async function GET(request: Request, { params }: { params: Promise<{ assetId: string }> }) {
  const { assetId } = await params;
  try {
    const asset = await getCachedPublicAsset(assetId);
    if (!asset) return new Response('Asset não encontrado.', { status: 404 });
    const response = await serveStoreAsset(
      request,
      asset,
      'public, max-age=86400, s-maxage=31536000, immutable',
    );
    // O R2 local pode estar vazio mesmo quando a imagem pública existe em staging.
    if (process.env.NODE_ENV === 'development' && response.status === 404) {
      return (await fetchDevelopmentAssetFallback(request, assetId)) ?? response;
    }
    return response;
  } catch (error) {
    const fallback = await fetchDevelopmentAssetFallback(request, assetId);
    if (fallback) return fallback;

    const failureCode = developmentFailureCode(error);
    return new Response('Imagem temporariamente indisponível.', {
      status: 503,
      headers: {
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
        ...(failureCode ? { 'X-Store-Asset-Failure': failureCode } : {}),
      },
    });
  }
}
