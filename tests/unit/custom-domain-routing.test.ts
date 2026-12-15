import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearCustomDomainCacheForTests,
  customDomainRewritePath,
  isPlatformHost,
  normalizeRequestHost,
  resolveCustomDomainSlug,
} from '@/lib/custom-domain/routing';

describe('domínio próprio da loja', () => {
  beforeEach(() => clearCustomDomainCacheForTests());

  it('reconhece os hosts da plataforma', () => {
    const options = { appUrl: 'https://app.pedidolocal.com.br', platformHosts: 'painel.x.com' };
    expect(isPlatformHost('localhost', options)).toBe(true);
    expect(isPlatformHost('pedidolocal-staging.foo.workers.dev', options)).toBe(true);
    expect(isPlatformHost('app.pedidolocal.com.br', options)).toBe(true);
    expect(isPlatformHost('painel.x.com', options)).toBe(true);
    expect(isPlatformHost('pedidos.minhaloja.com.br', options)).toBe(false);
  });

  it('normaliza porta, caixa e ponto final', () => {
    expect(normalizeRequestHost('Pedidos.MinhaLoja.com.br.:443')).toBe('pedidos.minhaloja.com.br');
  });

  it('prefixa a loja sem duplicar e sem tocar rotas globais', () => {
    expect(customDomainRewritePath('/', 'burger')).toBe('/burger');
    expect(customDomainRewritePath('/cart', 'burger')).toBe('/burger/cart');
    expect(customDomainRewritePath('/burger/checkout', 'burger')).toBeNull();
    expect(customDomainRewritePath('/api/storefront/burger/x', 'burger')).toBeNull();
    expect(customDomainRewritePath('/_next/static/a.js', 'burger')).toBeNull();
    expect(customDomainRewritePath('/q/abc', 'burger')).toBeNull();
  });

  it('consulta o banco uma vez por domínio dentro do TTL', async () => {
    const lookup = vi.fn().mockResolvedValue('burger');
    await resolveCustomDomainSlug('a.com.br', lookup, 0);
    await resolveCustomDomainSlug('a.com.br', lookup, 60_000);
    expect(lookup).toHaveBeenCalledTimes(1);
    await resolveCustomDomainSlug('a.com.br', lookup, 6 * 60_000);
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it('mantém o último valor quando a consulta falha', async () => {
    await resolveCustomDomainSlug('b.com.br', async () => 'loja', 0);
    const slug = await resolveCustomDomainSlug(
      'b.com.br',
      async () => {
        throw new Error('down');
      },
      10 * 60_000,
    );
    expect(slug).toBe('loja');
  });
});
