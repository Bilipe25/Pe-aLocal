import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/proxy';
import {
  buildContentSecurityPolicy,
  isHttpsRequest,
  STRICT_TRANSPORT_SECURITY,
} from '@/lib/security/headers';
import { shouldRefreshStaffSession } from '@/lib/supabase/session-scope';

const LEGACY_COOKIE = 'pedidolocal_session';

// OpenNext 1.x ainda não empacota o Proxy Node.js do Next 16. Esta convenção
// legada mantém a execução Edge compatível até o adaptador suportar Node Middleware.
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtectedRoute =
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/api/dashboard') ||
    pathname.startsWith('/api/admin');

  let response: NextResponse;
  let isAuthenticated = false;

  // Só consulta o Supabase nas áreas da equipe e com cookie de login. O cardápio
  // público e visitantes anônimos seguem direto, sem ida extra ao Supabase.
  if (shouldRefreshStaffSession(request)) {
    try {
      ({ response, isAuthenticated } = await updateSession(request));
    } catch {
      response = NextResponse.next({ request });
    }
  } else {
    response = NextResponse.next({ request });
  }

  // O cookie legado nunca concede acesso após a ativação do Supabase Auth.
  if (request.cookies.has(LEGACY_COOKIE)) {
    response.cookies.set(LEGACY_COOKIE, '', {
      expires: new Date(0),
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
    });
  }

  if (isProtectedRoute && !isAuthenticated) {
    if (pathname.startsWith('/api/')) {
      return Response.json(
        {
          statusCode: 401,
          code: 'AUTHENTICATION_ERROR',
          message: 'Autenticação necessária.',
          details: [],
        },
        { status: 401, headers: { 'Cache-Control': 'private, no-store' } },
      );
    }

    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', `${pathname}${request.nextUrl.search}`);
    const redirect = NextResponse.redirect(loginUrl);
    redirect.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return redirect;
  }

  const isDevelopment = process.env.NODE_ENV === 'development';
  // APIs definem a própria política (ex.: imagens com `default-src 'none'; sandbox`).
  if (!pathname.startsWith('/api/')) {
    response.headers.set('Content-Security-Policy', buildContentSecurityPolicy({ isDevelopment }));
  }
  if (!isDevelopment && isHttpsRequest(request)) {
    response.headers.set('Strict-Transport-Security', STRICT_TRANSPORT_SECURITY);
  }
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  const isPublicOrderTracking = /^\/[^/]+\/order\/[^/]+\/?$/.test(pathname);
  response.headers.set(
    'Referrer-Policy',
    isPublicOrderTracking ? 'no-referrer' : 'strict-origin-when-cross-origin',
  );
  response.headers.set('X-DNS-Prefetch-Control', 'on');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sw.js|offline(?:\\.html|/|$)|manifest.webmanifest|.*\\.webmanifest$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
