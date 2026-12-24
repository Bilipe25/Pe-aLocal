import { getDb } from '@/server/database/client';
import type { TenantRole } from '@prisma/client';

// =============================================================================
// TenantMember Repository
// =============================================================================

/**
 * Busca o vínculo de um usuário com um tenant específico.
 */
export async function findMembership(userId: string, tenantId: string) {
  return getDb().tenantMember.findUnique({
    where: {
      tenantId_userId: { tenantId, userId },
    },
    include: {
      tenant: {
        select: {
          id: true,
          name: true,
          status: true,
        },
      },
    },
  });
}

/**
 * Busca o primeiro tenant ativo de um usuário.
 * Usado no login para determinar o contexto default.
 */
export async function findFirstActiveMembership(userId: string) {
  return getDb().tenantMember.findFirst({
    where: {
      userId,
      isActive: true,
      tenant: {
        status: 'ACTIVE',
      },
    },
    include: {
      tenant: {
        select: {
          id: true,
          name: true,
          status: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Cria um vínculo usuário ↔ tenant.
 */
export async function createMembership(data: {
  tenantId: string;
  userId: string;
  role: TenantRole;
}) {
  return getDb().tenantMember.create({
    data: {
      tenantId: data.tenantId,
      userId: data.userId,
      role: data.role,
    },
  });
}

/**
 * Lista membros de um tenant.
 */
export async function listTenantMembers(tenantId: string) {
  return getDb().tenantMember.findMany({
    where: { tenantId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          isActive: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Atualiza o role de um membro.
 */
export async function updateMemberRole(id: string, role: TenantRole) {
  return getDb().tenantMember.update({
    where: { id },
    data: { role },
  });
}

const LAST_ACCESS_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Registra que a pessoa usou o painel agora. Grava no máximo uma vez a cada
 * cinco minutos, para não repetir a escrita a cada requisição.
 */
export async function touchLastAccess(member: { id: string; lastAccessAt: Date | null }) {
  const now = new Date();
  const threshold = new Date(now.getTime() - LAST_ACCESS_INTERVAL_MS);
  if (member.lastAccessAt && member.lastAccessAt > threshold) return;
  await getDb().tenantMember.updateMany({
    where: { id: member.id, OR: [{ lastAccessAt: null }, { lastAccessAt: { lte: threshold } }] },
    data: { lastAccessAt: now },
  });
}

/** Quantas pessoas estão na equipe, sem contar as removidas. */
export async function countTeamMembers(tenantId: string) {
  return getDb().tenantMember.count({ where: { tenantId, removedAt: null } });
}

/**
 * Vínculo mais antigo do usuário, ativo ou não. Explica por que alguém
 * autenticado ficou sem acesso ao painel (estabelecimento suspenso ou acesso
 * desativado).
 */
export async function findOldestMembershipWithTenant(userId: string) {
  return getDb().tenantMember.findFirst({
    where: { userId },
    // Quem saiu de uma equipe e entrou em outra vê o motivo da atual.
    orderBy: [{ removedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }],
    select: {
      isActive: true,
      tenant: { select: { name: true, status: true } },
    },
  });
}
