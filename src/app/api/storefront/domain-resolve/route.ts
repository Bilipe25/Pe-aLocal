import { NextResponse } from 'next/server';

import { normalizeRequestHost } from '@/lib/custom-domain/routing';
import { getCachedDb } from '@/server/database/client';

/**
 * GET /api/storefront/domain-resolve?host=pedidos.minhaloja.com.br
 *
 * Usado pelo middleware para descobrir a loja de um domínio próprio ativo.
 * Só devolve o slug público da loja (o mesmo que aparece na URL padrão).
 */
export async function GET(request: Request) {
  const host = normalizeRequestHost(new URL(request.url).searchParams.get('host'));
  if (!host || host.length > 253) {
    return NextResponse.json({ slug: null }, { status: 400 });
  }
  const domain = await getCachedDb().storeDomain.findFirst({
    where: { hostname: host, status: 'ACTIVE', store: { isActive: true } },
    select: { store: { select: { slug: true } } },
  });
  return NextResponse.json(
    { slug: domain?.store.slug ?? null },
    { headers: { 'Cache-Control': 'public, max-age=60' } },
  );
}
