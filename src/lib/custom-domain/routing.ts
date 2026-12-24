/**
 * Roteamento por domínio próprio da loja (ex.: pedidos.minhaloja.com.br).
 * Código sem dependências de Node: roda no middleware Edge.
 */

/** Primeiro segmento de rotas globais que nunca recebem o prefixo da loja. */
const GLOBAL_SEGMENTS = new Set([
  '_next',
  'api',
  'q',
  'pwa',
  'dashboard',
  'admin',
  'login',
  'convite',
  'forgot-password',
  'reset-password',
  'access-help',
  'access-denied',
  'access-pending',
  'auth',
  'offline',
  'offline.html',
  'robots.txt',
  'sitemap.xml',
  'manifest.webmanifest',
  'favicon.ico',
  'sw.js',
]);

const HOSTNAME_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u;

export function normalizeRequestHost(rawHost: string | null | undefined): string | null {
  if (!rawHost) return null;
  const host = rawHost.trim().toLowerCase().replace(/:\d+$/u, '').replace(/\.$/u, '');
  return host || null;
}

/**
 * Hosts da própria plataforma (APP_URL, workers.dev, localhost e a lista
 * opcional PLATFORM_HOSTS) seguem o roteamento normal por `/{slug}`.
 */
export function isPlatformHost(
  host: string,
  options: { appUrl?: string | null; platformHosts?: string | null },
): boolean {
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return true;
  if (host.endsWith('.localhost') || host.endsWith('.workers.dev')) return true;
  if (!HOSTNAME_PATTERN.test(host)) return true;
  const appHost = safeHostOf(options.appUrl);
  if (appHost && (host === appHost || host === `www.${appHost}`)) return true;
  const extra = (options.platformHosts ?? '')
    .split(',')
    .map((value) => normalizeRequestHost(value))
    .filter(Boolean);
  return extra.includes(host);
}

function safeHostOf(url: string | null | undefined) {
  if (!url) return null;
  try {
    return normalizeRequestHost(new URL(url).host);
  } catch {
    return null;
  }
}

/**
 * Caminho interno para uma requisição no domínio da loja. `null` quando a
 * rota é global ou já aponta para a loja (links absolutos `/{slug}/...`).
 */
export function customDomainRewritePath(pathname: string, storeSlug: string): string | null {
  const [, first = ''] = pathname.split('/');
  if (first === storeSlug) return null;
  if (GLOBAL_SEGMENTS.has(first)) return null;
  if (pathname === '/' || pathname === '') return `/${storeSlug}`;
  return `/${storeSlug}${pathname}`;
}

interface CacheEntry {
  slug: string | null;
  expiresAt: number;
}

const POSITIVE_TTL_MS = 5 * 60 * 1000;
const NEGATIVE_TTL_MS = 60 * 1000;
const MAX_ENTRIES = 500;
const hostCache = new Map<string, CacheEntry>();

/**
 * Cache por isolate: a consulta ao banco acontece uma vez a cada poucos
 * minutos por domínio, não a cada requisição.
 */
export async function resolveCustomDomainSlug(
  host: string,
  lookup: (host: string) => Promise<string | null>,
  now = Date.now(),
): Promise<string | null> {
  const cached = hostCache.get(host);
  if (cached && cached.expiresAt > now) return cached.slug;
  let slug: string | null = null;
  try {
    slug = await lookup(host);
  } catch {
    // Falha passageira: usa o valor anterior, se houver, por mais um minuto.
    slug = cached?.slug ?? null;
  }
  if (hostCache.size >= MAX_ENTRIES) {
    const oldest = hostCache.keys().next().value;
    if (oldest !== undefined) hostCache.delete(oldest);
  }
  hostCache.set(host, {
    slug,
    expiresAt: now + (slug ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS),
  });
  return slug;
}

export function clearCustomDomainCacheForTests() {
  hostCache.clear();
}

export const CUSTOM_DOMAIN_RESOLVE_PATH = '/api/storefront/domain-resolve';
