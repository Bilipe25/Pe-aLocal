import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/proxy';
import {
  buildContentSecurityPolicy,
  isHttpsRequest,
  STRICT_TRANSPORT_SECURITY,
} from '@/lib/security/headers';
import { shouldRefreshStaffSession } from '@/lib/supabase/session-scope';
import { PIN_SESSION_COOKIE } from '@/lib/team/pin-cookies';
import {
  CUSTOM_DOMAIN_RESOLVE_PATH,
  customDomainRewritePath,
  isPlatformHost,
  normalizeRequestHost,
  resolveCustomDomainSlug,
} from '@/lib/custom-domain/routing';

interface ServiceBindingLike {
  fetch: (input: string | Request, init?: RequestInit) => Promise<Response>;
}

/** Consulta a rota interna pelo próprio Worker (service binding), sem sair para a rede. */
async function lookupCustomDomain(request: NextRequest, host: string): Promise<string | null> {
  const path = `${CUSTOM_DOMAIN_RESOLVE_PATH}?host=${encodeURIComponent(host)}`;
  let selfBinding: ServiceBindingLike | undefined;
  try {
    const { getCloudflareContext } = await import('@opennextjs/cloudflare');
    selfBinding = Reflect.get(getCloudflareContext().env, 'WORKER_SELF_REFERENCE') as
      ServiceBindingLike | undefined;
  } catch {
    selfBinding = undefined;
  }
  const response = selfBinding
    ? await selfBinding.fetch(`https://${host}${path}`)
    : await fetch(new URL(path, request.nextUrl.origin));
  if (!response.ok) throw new Error(`domain lookup ${response.status}`);
  const body = (await response.json()) as { slug?: unknown };
  return typeof body.slug === 'string' && body.slug ? body.slug : null;
}

async function customDomainRewrite(request: NextRequest): Promise<URL | null> {
  const host = normalizeRequestHost(request.headers.get('host'));
  if (
    !host ||
    isPlatformHost(host, {
      appUrl: process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL,
      platformHosts: process.env.PLATFORM_HOSTS,
    })
  ) {
    return null;
  }
  const pathname = request.nextUrl.pathname;
  if (pathname === CUSTOM_DOMAIN_RESOLVE_PATH) return null;
  const slug = await resolveCustomDomainSlug(host, (value) => lookupCustomDomain(request, value));
  if (!slug) return null;
  const target = customDomainRewritePath(pathname, slug);
  if (!target) return null;
  const url = request.nextUrl.clone();
  url.pathname = target;
  return url;
}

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
    // Domínio próprio da loja: mostra a vitrine dela sem mudar a URL do cliente.
    const rewriteUrl = await customDomainRewrite(request).catch(() => null);
    response = rewriteUrl
      ? NextResponse.rewrite(rewriteUrl, { request })
      : NextResponse.next({ request });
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

  // A sessão de PIN só abre o painel da loja, nunca o Super Admin. Aqui basta o cookie
  // existir: quem a pessoa é e o que pode fazer o servidor confere no banco.
  const mayHavePinSession =
    request.cookies.has(PIN_SESSION_COOKIE) &&
    (pathname.startsWith('/dashboard') || pathname.startsWith('/api/dashboard'));

  if (isProtectedRoute && !isAuthenticated && !mayHavePinSession) {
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
  // Microfone só no painel (ditado do assistente de IA), e só para o próprio site.
  const microphone = pathname.startsWith('/dashboard') ? '(self)' : '()';
  response.headers.set('Permissions-Policy', `camera=(), microphone=${microphone}, geolocation=()`);

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sw.js|offline(?:\\.html|/|$)|manifest.webmanifest|.*\\.webmanifest$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
