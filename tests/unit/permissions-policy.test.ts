import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/proxy', () => ({ updateSession: vi.fn() }));

import { buildPermissionsPolicy } from '@/lib/security/headers';
import { middleware } from '@/middleware';

const ALLOWED = 'camera=(), microphone=(self), geolocation=(self)';
const BLOCKED = 'camera=(), microphone=(), geolocation=()';

describe('permissões de localização e microfone', () => {
  it.each([
    ['/dashboard/delivery', ALLOWED],
    // Do login ao painel o navegador não recarrega: a permissão precisa valer já aqui.
    ['/login', ALLOWED],
    ['/login/pin', ALLOWED],
    ['/', ALLOWED],
    ['/comecar', ALLOWED],
    ['/para/pizzaria', ALLOWED],
    ['/burger-do-ze', BLOCKED],
    ['/burger-do-ze/checkout', BLOCKED],
    ['/q/mesa-1', BLOCKED],
    ['/parada-do-lanche', BLOCKED],
    ['/dashboard-falso', BLOCKED],
  ])('%s', (pathname, expected) => {
    expect(buildPermissionsPolicy({ pathname, isStorefrontDomain: false })).toBe(expected);
  });

  it('bloqueia a raiz quando ela é o cardápio no domínio próprio da loja', () => {
    expect(buildPermissionsPolicy({ pathname: '/', isStorefrontDomain: true })).toBe(BLOCKED);
  });

  it('o middleware envia o cabeçalho', async () => {
    const send = (path: string) =>
      middleware(new NextRequest(new URL(path, 'http://localhost:3000')));
    expect((await send('/login')).headers.get('Permissions-Policy')).toBe(ALLOWED);
    expect((await send('/burger-do-ze')).headers.get('Permissions-Policy')).toBe(BLOCKED);
  });
});
