import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchDevelopmentAssetFallback } from '@/server/storage/dev-asset-fallback';

const request = new Request('http://localhost:3000/api/store-assets/abc?width=384');

describe('fallback de imagens no desenvolvimento', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('busca a imagem no ambiente publicado quando o R2 local não responde', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('STORE_ASSETS_DEV_FALLBACK_URL', 'https://staging.example.dev');
    const fetchMock = vi.fn(
      async () => new Response('png', { status: 200, headers: { 'content-type': 'image/webp' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await fetchDevelopmentAssetFallback(request, 'abc');

    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe(
      'https://staging.example.dev/api/store-assets/abc?width=384',
    );
    expect(response?.status).toBe(200);
    expect(response?.headers.get('content-type')).toBe('image/webp');
    expect(response?.headers.get('cache-control')).toContain('no-store');
  });

  it.each([
    ['production', 'https://staging.example.dev'],
    ['development', ''],
    ['development', 'http://localhost:3000'],
  ])('não faz nada em %s com origem "%s"', async (nodeEnv, origin) => {
    vi.stubEnv('NODE_ENV', nodeEnv);
    vi.stubEnv('STORE_ASSETS_DEV_FALLBACK_URL', origin);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchDevelopmentAssetFallback(request, 'abc')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
