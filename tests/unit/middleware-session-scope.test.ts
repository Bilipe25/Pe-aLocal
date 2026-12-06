import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ updateSession: vi.fn() }));

vi.mock('@/lib/supabase/proxy', () => ({ updateSession: mocks.updateSession }));

import { middleware } from '../../middleware';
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
