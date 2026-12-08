import type { TenantStatus } from '@prisma/client';

/**
 * Estabelecimentos cujo cardápio fica público. Suspenso continua visível em
 * todo lugar (página, app instalável, imagens e sitemap), mas a disponibilidade
 * da loja bloqueia novos pedidos. Pendente ainda não foi liberado.
 */
export const PUBLIC_TENANT_STATUSES: readonly TenantStatus[] = ['ACTIVE', 'SUSPENDED'];
