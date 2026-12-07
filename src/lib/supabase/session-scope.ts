import type { NextRequest } from 'next/server';

/**
 * Decide quando o middleware precisa consultar o Supabase Auth.
 *
 * O cardápio público não usa a sessão da equipe (o cliente tem cookie próprio),
 * então validar/renovar o token ali só custa uma ida ao Supabase por request.
 * A sessão só é renovada nas áreas da equipe e quando existe cookie de login.
 */

const STAFF_PAGE_PREFIXES = [
  '/dashboard',
  '/admin',
  '/auth',
  '/login',
  '/forgot-password',
  '/reset-password',
  '/access-',
];

/** APIs sob /api que atendem o público e não dependem da sessão da equipe. */
const PUBLIC_API_PREFIXES = [
  '/api/storefront',
  '/api/orders',
  '/api/store-assets',
  '/api/webhooks',
  '/api/health',
];

function matchesPrefix(pathname: string, prefix: string) {
  if (prefix.endsWith('-')) return pathname.startsWith(prefix);
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isStaffSessionPath(pathname: string) {
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    return !PUBLIC_API_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
  }
  return STAFF_PAGE_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}

/** Cookies do @supabase/ssr: `sb-<ref>-auth-token`, possivelmente em partes (`.0`, `.1`…). */
const SUPABASE_AUTH_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/;

export function hasSupabaseAuthCookie(request: Pick<NextRequest, 'cookies'>) {
  return request.cookies.getAll().some(({ name }) => SUPABASE_AUTH_COOKIE.test(name));
}

export function shouldRefreshStaffSession(request: Pick<NextRequest, 'cookies' | 'nextUrl'>) {
  return isStaffSessionPath(request.nextUrl.pathname) && hasSupabaseAuthCookie(request);
}
