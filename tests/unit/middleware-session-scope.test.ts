import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ updateSession: vi.fn() }));

vi.mock('@/lib/supabase/proxy', () => ({ updateSession: mocks.updateSession }));

import { middleware } from '@/middleware';
import { isStaffSessionPath } from '@/lib/supabase/session-scope';

const AUTH_COOKIE = 'sb-abcdef-auth-token';

function request(path: string, cookie?: string) {
  return new NextRequest(new URL(path, 'https://pedido.local'), {
    headers: cookie ? { cookie } : undefined,
  });
}

describe('escopo da sessão da equipe no middleware', () => {
  beforeEach(() => {
    mocks.updateSession.mockReset();
    mocks.updateSession.mockImplementation(async (req: NextRequest) => {
      const { NextResponse } = await import('next/server');
      return { response: NextResponse.next({ request: req }), isAuthenticated: true };
    });
  });

  it.each([
    ['/burger-do-ze', true],
    ['/burger-do-ze?coupon=BEMVINDO', true],
    ['/burger-do-ze/cart', true],
    ['/api/storefront/burger-do-ze/catalog', true],
    ['/api/orders/track/abc', true],
    ['/burger-do-ze', false],
  ])('não consulta o Supabase no cardápio público (%s, cookie=%s)', async (path, withCookie) => {
    const response = await middleware(
      request(path, withCookie ? `${AUTH_COOKIE}=token` : undefined),
    );

    expect(mocks.updateSession).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('renova a sessão no painel quando há cookie de login (inclusive em partes)', async () => {
    await middleware(request('/dashboard/orders', `${AUTH_COOKIE}.0=a; ${AUTH_COOKIE}.1=b`));

    expect(mocks.updateSession).toHaveBeenCalledOnce();
  });

  it('redireciona para o login sem consultar o Supabase quando não há cookie', async () => {
    const response = await middleware(request('/dashboard/orders?status=open'));

    expect(mocks.updateSession).not.toHaveBeenCalled();
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get('location')!).searchParams.get('redirect')).toBe(
      '/dashboard/orders?status=open',
    );
  });

  it.each([
    ['/dashboard/orders', 200],
    ['/api/dashboard/orders', 200],
    ['/admin/tenants', 307],
    ['/api/admin/tenants', 401],
  ])('a sessão de PIN abre só o painel da loja (%s → %i)', async (path, status) => {
    const response = await middleware(request(path, 'pedidolocal_pin_session=qualquer'));

    expect(response.status).toBe(status);
  });

  it('o aparelho liberado, sozinho, não abre o painel', async () => {
    const response = await middleware(request('/dashboard', 'pedidolocal_pin_device=qualquer'));

    expect(response.status).toBe(307);
  });

  it('responde 401 na API protegida sem cookie', async () => {
    const response = await middleware(request('/api/dashboard/orders'));

    expect(mocks.updateSession).not.toHaveBeenCalled();
    expect(response.status).toBe(401);
  });

  it.each([
    ['/dashboard', true],
    ['/admin/tenants', true],
    ['/login', true],
    ['/auth/callback', true],
    ['/access-pending', true],
    ['/api/auth/me', true],
    ['/api/tenant/stores', true],
    ['/api/integrations/mercado-pago/oauth/callback', true],
    ['/', false],
    ['/burger-do-ze', false],
    ['/dashboard-falso', false],
    ['/q/mesa-1', false],
    ['/api/storefront/loja/checkout/quote', false],
    ['/api/store-assets/abc', false],
    ['/api/webhooks/mercado-pago', false],
  ])('%s precisa da sessão da equipe: %s', (path, expected) => {
    expect(isStaffSessionPath(path)).toBe(expected);
  });
});

describe('cabeçalhos de segurança', () => {
  beforeEach(() => mocks.updateSession.mockReset());

  it('envia CSP restritiva nas páginas e não sobrescreve a das APIs', async () => {
    const page = await middleware(request('/burger-do-ze'));
    const csp = page.headers.get('Content-Security-Policy') ?? '';

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain('wss://*.pusher.com');

    const api = await middleware(request('/api/store-assets/abc'));
    expect(api.headers.get('Content-Security-Policy')).toBeNull();
  });

  it('envia HSTS só em produção sobre https', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const https = await middleware(request('/burger-do-ze'));
      expect(https.headers.get('Strict-Transport-Security')).toBe(
        'max-age=63072000; includeSubDomains',
      );
      expect(https.headers.get('Content-Security-Policy')).toContain('upgrade-insecure-requests');

      const http = await middleware(new NextRequest(new URL('http://localhost:3000/burger-do-ze')));
      expect(http.headers.get('Strict-Transport-Security')).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
