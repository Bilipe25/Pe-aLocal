/**
 * Fallback de imagens para `pnpm dev` sem login no Wrangler.
 *
 * Localmente o bucket R2 só é acessível com as credenciais do Wrangler. Sem
 * elas toda imagem quebrava. Em desenvolvimento, quando a leitura falha,
 * buscamos a mesma imagem na rota pública de um ambiente publicado (staging),
 * que usa o mesmo banco. Nunca roda em produção.
 */
export async function fetchDevelopmentAssetFallback(
  request: Request,
  assetId: string,
): Promise<Response | null> {
  if (process.env.NODE_ENV !== 'development') return null;

  const configured = process.env.STORE_ASSETS_DEV_FALLBACK_URL?.trim();
  if (!configured) return null;

  let fallbackOrigin: URL;
  try {
    fallbackOrigin = new URL(configured);
  } catch {
    return null;
  }

  const requestUrl = new URL(request.url);
  // Evita laço caso a variável aponte para o próprio servidor local.
  if (fallbackOrigin.origin === requestUrl.origin) return null;

  const target = new URL(`/api/store-assets/${encodeURIComponent(assetId)}`, fallbackOrigin);
  target.search = requestUrl.search;

  try {
    const upstream = await fetch(target, {
      headers: { accept: request.headers.get('accept') ?? '*/*' },
    });
    if (!upstream.ok) return null;
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
        'X-Store-Asset-Source': 'dev-fallback',
      },
    });
  } catch {
    return null;
  }
}
