import { releaseCourier } from './courier-ledger';
import type { AuditAction, Prisma } from '@prisma/client';

import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { isPinOnlyEmail, isPinRole, MAX_PIN_ATTEMPTS, PIN_ROLES } from '@/domain/team/pin-access';
import { notifyTeamAccessChanged } from '@/lib/pusher/server';
import { formatCurrency } from '@/lib/utils';

import { validationDetails } from '@/schemas/admin-provisioning';
import { TEAM_ROLES, updateTeamMemberSchema } from '@/schemas/team';
import { requireTeamAccess, requireTenantStoreAccess, type TeamAccessContext } from '@/server/auth';
import { getDb } from '@/server/database/client';
import {
  AuthorizationError,
  BusinessRuleError,
  NotFoundError,
  ValidationError,
} from '@/server/errors';
import {
  defaultTenantAccess,
  memberTenantAccess,
  overridesForRole,
  overridesToMemberColumns,
  Permission,
  adjustableAreas,
  teamPermissionState,
  type PermissionOverrides,
  type TeamPermissionArea,
  type TenantAccess,
  type TenantRole,
} from '@/server/permissions';
import { isPinAccessConfigured, teamDisplayName } from '@/server/services/team-pin.service';
import { disableMemberPushDevices } from '@/server/services/web-push-revocation.service';

// =============================================================================
// Equipe do estabelecimento
// =============================================================================
//
// Único lugar que muda o acesso de quem já está na equipe. O dono e o Super
// Admin passam pelas mesmas regras; o que difere é quem cada um pode alterar:
// - o dono não mexe em proprietários (nem nele) e não dá o papel de proprietário
//   nem o de gerente;
// - o Super Admin altera qualquer pessoa e pode dar qualquer papel disponível;
// - ninguém muda o próprio acesso e a loja nunca fica sem proprietário ativo.

type Tx = Prisma.TransactionClient;

const ROLES_GIVEN_BY_OWNER: readonly TenantRole[] = ['ATTENDANT', 'WAITER', 'KITCHEN', 'COURIER'];

export const ROLE_LABELS: Record<TenantRole, string> = {
  OWNER: 'proprietário',
  MANAGER: 'gerente',
  ATTENDANT: 'atendente',
  KITCHEN: 'cozinha',
  COURIER: 'entregador',
  WAITER: 'garçom',
};

const AREA_LABELS: Record<TeamPermissionArea, string> = {
  orders: 'ver e mudar pedidos',
  pos: 'usar o PDV',
  cancelOrders: 'cancelar pedidos',
  catalog: 'mudar cardápio e preços',
  reports: 'ver vendas e relatórios',
};

const memberAccessSelect = {
  id: true,
  userId: true,
  role: true,
  isActive: true,
  phone: true,
  user: { select: { name: true, email: true, isActive: true } },
  canManageOrders: true,
  canUsePos: true,
  canCancelOrders: true,
  canManageCatalog: true,
  canViewReports: true,
} satisfies Prisma.TenantMemberSelect;

type MemberAccessRow = Prisma.TenantMemberGetPayload<{ select: typeof memberAccessSelect }>;

/**
 * Uma mudança de acesso por vez em cada estabelecimento: sem isso, duas
 * simultâneas contariam uma à outra como "outro proprietário" e a loja ficaria
 * sem nenhum. NO KEY UPDATE não segura a criação de pedidos.
 */
export async function lockTeam(tx: Tx, tenantId: string) {
  await tx.$queryRaw`SELECT "id" FROM "tenants" WHERE "id" = ${tenantId} FOR NO KEY UPDATE`;
}

function canManageMember(actor: TeamAccessContext, member: { userId: string; role: TenantRole }) {
  if (member.userId === actor.userId) return false;
  return actor.origin === 'PLATFORM_ADMIN' || member.role !== 'OWNER';
}

export function assignableRoles(actor: TeamAccessContext): readonly TenantRole[] {
  return actor.origin === 'PLATFORM_ADMIN' ? TEAM_ROLES : ROLES_GIVEN_BY_OWNER;
}

/** Trava a equipe e devolve a pessoa, já conferido que quem pede pode alterá-la. */
/** O acesso de quem pede pode ter sido retirado enquanto esperava a trava. */
export async function assertStillManagesTeam(tx: Tx, actor: TeamAccessContext) {
  if (actor.origin === 'PLATFORM_ADMIN') return;
  const stillOwner = await tx.tenantMember.count({
    where: { tenantId: actor.tenantId, userId: actor.userId, role: 'OWNER', isActive: true },
  });
  if (stillOwner === 0) {
    throw new AuthorizationError('Seu perfil não possui permissão para esta ação.');
  }
}

export async function lockManageableMember(
  tx: Tx,
  actor: TeamAccessContext,
  memberId: string,
): Promise<MemberAccessRow> {
  await lockTeam(tx, actor.tenantId);
  await assertStillManagesTeam(tx, actor);

  const member = await tx.tenantMember.findFirst({
    where: { id: memberId, tenantId: actor.tenantId, removedAt: null },
    select: memberAccessSelect,
  });
  if (!member) throw new NotFoundError('Acesso', memberId);
  if (member.userId === actor.userId) {
    throw new AuthorizationError('Você não pode mudar o próprio acesso.');
  }
  if (!canManageMember(actor, member)) {
    throw new AuthorizationError(
      `O acesso de um proprietário só pode ser alterado pelo suporte do ${MERCHANT_BRAND_NAME}.`,
    );
  }
  return member;
}

async function assertAnotherActiveOwner(tx: Tx, tenantId: string, memberId: string) {
  const otherOwners = await tx.tenantMember.count({
    where: {
      tenantId,
      role: 'OWNER',
      isActive: true,
      id: { not: memberId },
      user: { isActive: true },
    },
  });
  if (otherOwners === 0) {
    throw new BusinessRuleError(
      'O estabelecimento precisa de pelo menos um proprietário ativo. Dê acesso de proprietário a outra pessoa antes.',
    );
  }
}

/** Desliga o aparelho da pessoa e os links de PIN que ela ainda não usou. */
async function revokePinAccess(tx: Tx, memberId: string) {
  await tx.teamPinDevice.deleteMany({ where: { memberId } });
  await tx.teamInvite.updateMany({
    where: { memberId, acceptedAt: null, canceledAt: null },
    data: { canceledAt: new Date() },
  });
}

function changedAreas(previous: TenantAccess, next: TenantAccess): TeamPermissionArea[] {
  const before = teamPermissionState(previous);
  const after = teamPermissionState(next);
  return (Object.keys(after) as TeamPermissionArea[]).filter(
    (area) => before[area] !== after[area],
  );
}

function sameOverrides(a: PermissionOverrides, b: PermissionOverrides) {
  return (Object.keys(AREA_LABELS) as TeamPermissionArea[]).every(
    (area) => (a[area] ?? null) === (b[area] ?? null),
  );
}

function auditState(access: TenantAccess, isActive: boolean) {
  return { role: access.tenantRole, isActive, permissions: teamPermissionState(access) };
}

/**
 * Troca o papel, ajusta permissões, pausa ou reativa uma pessoa da equipe.
 * Trocar o papel descarta os ajustes anteriores: eles valiam para o outro papel.
 */
export async function updateTeamMember(tenantId: string, memberId: string, input: unknown) {
  const actor = await requireTeamAccess(tenantId);
  if (!memberId) throw new ValidationError('Acesso inválido.');
  const parsed = updateTeamMemberSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Revise os campos destacados.', validationDetails(parsed.error));
  }
  const data = parsed.data;

  const { result, changedUserId } = await getDb().$transaction(async (tx) => {
    const member = await lockManageableMember(tx, actor, memberId);
    const current = memberTenantAccess(member);

    const nextRole = data.role ?? member.role;
    const roleChanged = nextRole !== member.role;
    if (roleChanged && !assignableRoles(actor).includes(nextRole)) {
      throw new AuthorizationError(`Você não pode dar o papel de ${ROLE_LABELS[nextRole]}.`);
    }
    if (roleChanged && !isPinRole(nextRole) && isPinOnlyEmail(member.user.email)) {
      throw new BusinessRuleError(
        `${member.user.name} entra só com PIN. Para dar o papel de ${ROLE_LABELS[nextRole]}, adicione a pessoa com e-mail e senha.`,
      );
    }
    if (nextRole === 'OWNER' && data.permissions) {
      throw new BusinessRuleError('O proprietário tem sempre acesso completo.');
    }
    const adjustable = adjustableAreas(nextRole);
    if (
      Object.keys(data.permissions ?? {}).some(
        (area) => !adjustable.includes(area as TeamPermissionArea),
      )
    ) {
      throw new BusinessRuleError(
        `O papel de ${ROLE_LABELS[nextRole]} tem acesso fixo. Para liberar mais, troque o papel.`,
      );
    }

    const nextActive = data.isActive ?? member.isActive;
    const activeChanged = nextActive !== member.isActive;
    const next: TenantAccess = {
      tenantRole: nextRole,
      permissionOverrides: overridesForRole(nextRole, {
        ...(roleChanged ? {} : current.permissionOverrides),
        ...data.permissions,
      }),
    };
    const overridesChanged = !sameOverrides(current.permissionOverrides, next.permissionOverrides);
    if (!roleChanged && !activeChanged && !overridesChanged) {
      return {
        result: { id: member.id, role: member.role, isActive: member.isActive },
        changedUserId: null,
      };
    }

    if (member.role === 'OWNER' && member.isActive && (nextRole !== 'OWNER' || !nextActive)) {
      await assertAnotherActiveOwner(tx, tenantId, member.id);
    }

    const updated = await tx.tenantMember.update({
      where: { id: member.id },
      data: {
        role: nextRole,
        isActive: nextActive,
        ...overridesToMemberColumns(next.permissionOverrides),
      },
      select: { id: true, role: true, isActive: true },
    });

    if (member.role === 'COURIER' && (!nextActive || nextRole !== 'COURIER'))
      await releaseCourier(tx, tenantId, member.userId, actor.userId);
    if (!nextActive) await disableMemberPushDevices(tx, { tenantId, userId: member.userId });
    if (!isPinRole(nextRole)) {
      await revokePinAccess(tx, member.id);
    } else if (!nextActive) {
      // O aparelho continua liberado, mas a pessoa digita o PIN de novo quando voltar.
      await tx.teamPinDevice.updateMany({
        where: { memberId: member.id },
        data: { sessionHash: null, sessionExpiresAt: null },
      });
    }

    const nextState = teamPermissionState(next);
    const summary = [
      ...(activeChanged ? [nextActive ? 'Acesso reativado' : 'Acesso desativado'] : []),
      ...(roleChanged ? [`Papel alterado para ${ROLE_LABELS[nextRole]}`] : []),
      ...(roleChanged
        ? []
        : changedAreas(current, next).map(
            (area) => `${nextState[area] ? 'Liberou' : 'Retirou'}: ${AREA_LABELS[area]}`,
          )),
    ];
    await tx.auditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: activeChanged ? 'STATUS_CHANGE' : 'UPDATE',
        entity: 'TenantMember',
        entityId: member.id,
        metadata: {
          memberUserId: member.userId,
          previous: auditState(current, member.isActive),
          next: auditState(next, nextActive),
          summary: summary.join('. ') || 'Permissões ajustadas',
          origin: actor.origin,
        },
      },
    });
    return { result: updated, changedUserId: member.userId };
  });
  if (changedUserId) await notifyTeamAccessChanged(tenantId, changedUserId);
  return result;
}

/**
 * Tira a pessoa da equipe. O vínculo fica guardado como removido para os
 * pedidos e vendas continuarem com o nome de quem fez.
 */
export async function removeTeamMember(tenantId: string, memberId: string) {
  const actor = await requireTeamAccess(tenantId);
  if (!memberId) throw new ValidationError('Acesso inválido.');

  const removed = await getDb().$transaction(async (tx) => {
    const member = await lockManageableMember(tx, actor, memberId);
    if (member.role === 'OWNER' && member.isActive) {
      await assertAnotherActiveOwner(tx, tenantId, member.id);
    }

    await tx.tenantMember.update({
      where: { id: member.id },
      data: { isActive: false, removedAt: new Date() },
      select: { id: true },
    });
    if (member.role === 'COURIER') await releaseCourier(tx, tenantId, member.userId, actor.userId);
    await disableMemberPushDevices(tx, { tenantId, userId: member.userId });
    await revokePinAccess(tx, member.id);
    await tx.auditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: 'DELETE',
        entity: 'TenantMember',
        entityId: member.id,
        metadata: {
          memberUserId: member.userId,
          previous: auditState(memberTenantAccess(member), member.isActive),
          summary: 'Pessoa removida da equipe',
          origin: actor.origin,
        },
      },
    });
    return { id: member.id, userId: member.userId };
  });
  await notifyTeamAccessChanged(tenantId, removed.userId);
  return { id: removed.id };
}

/** Pessoas da equipe, com o que cada uma pode fazer e o que quem consulta pode mudar. */
export async function listTeam(tenantId: string) {
  const actor = await requireTeamAccess(tenantId);
  const db = getDb();
  const [members, invites, tenant, storesWithKitchen, storesWithTables] = await Promise.all([
    db.tenantMember.findMany({
      where: { tenantId, removedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        ...memberAccessSelect,
        lastAccessAt: true,
        createdAt: true,
        pinDevice: { select: { failedAttempts: true } },
      },
    }),
    db.teamInvite.findMany({
      where: { tenantId, memberId: null, acceptedAt: null, canceledAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, name: true, phone: true, role: true, expiresAt: true },
    }),
    db.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, stores: { select: { name: true }, take: 2 } },
    }),
    db.storeEntitlement.count({ where: { tenantId, kdsEnabled: true } }),
    db.storeEntitlement.count({ where: { tenantId, posEnabled: true, dineInQrEnabled: true } }),
  ]);

  const roles = assignableRoles(actor);
  return {
    /** Nome que aparece na mensagem do convite. */
    name: tenant ? teamDisplayName(tenant) : '',
    assignableRoles: [...roles],
    /** Papéis que podem receber convite; vazio quando o PIN não está configurado. */
    invitableRoles: isPinAccessConfigured() ? PIN_ROLES.filter((role) => roles.includes(role)) : [],
    invites,
    /** Sem a Tela da cozinha no plano, quem tem o papel Cozinha não vê nada. */
    kitchenIncluded: storesWithKitchen > 0,
    /** O Garçom depende do PDV e das mesas. */
    tablesIncluded: storesWithTables > 0,
    /** O que cada papel libera por padrão, para mostrar antes de salvar a troca. */
    roleDefaults: Object.fromEntries(
      roles.map((role) => [role, teamPermissionState(defaultTenantAccess(role))]),
    ) as Partial<Record<TenantRole, Record<TeamPermissionArea, boolean>>>,
    members: members.map((member) => ({
      id: member.id,
      name: member.user.name,
      /** Nulo para quem entra só com PIN. */
      email: isPinOnlyEmail(member.user.email) ? null : member.user.email,
      phone: member.phone,
      role: member.role,
      status: !member.user.isActive
        ? ('BLOCKED' as const)
        : member.isActive
          ? ('ACTIVE' as const)
          : ('PAUSED' as const),
      permissions: teamPermissionState(memberTenantAccess(member)),
      lastAccessAt: member.lastAccessAt,
      createdAt: member.createdAt,
      pin: !member.pinDevice
        ? ('NONE' as const)
        : member.pinDevice.failedAttempts >= MAX_PIN_ATTEMPTS
          ? ('LOCKED' as const)
          : ('ACTIVE' as const),
      canCreatePin:
        isPinAccessConfigured() &&
        isPinRole(member.role) &&
        member.isActive &&
        member.user.isActive &&
        canManageMember(actor, member),
      isSelf: member.userId === actor.userId,
      canManage: canManageMember(actor, member),
    })),
  };
}

export type Team = Awaited<ReturnType<typeof listTeam>>;
export type TeamMember = Team['members'][number];
export type PendingTeamInvite = Team['invites'][number];

/** Equipe vista a partir de uma loja. O acesso vale para todas as lojas do dono. */
export async function getStoreTeam(storeId: string) {
  const { session, store } = await requireTenantStoreAccess(storeId, Permission.MANAGE_TEAM);
  const [team, storeCount] = await Promise.all([
    listTeam(session.tenantId),
    getDb().store.count({ where: { tenantId: session.tenantId } }),
  ]);
  return { tenantId: session.tenantId, timeZone: store.timeZone, storeCount, team };
}

const RECENT_ACTIVITY_LIMIT = 5;

/** Ações que contam como atividade da pessoa. `#` vira o número do pedido. */
const ACTIVITY_LABELS: Partial<Record<AuditAction, string>> = {
  LOGIN: 'Entrou no painel',
  ORDER_ACCEPTED: 'Aceitou o pedido #',
  ORDER_PREPARATION_STARTED: 'Começou o preparo do pedido #',
  ORDER_READY: 'Marcou como pronto o pedido #',
  ORDER_DISPATCHED: 'Enviou para entrega o pedido #',
  ORDER_COMPLETED: 'Concluiu o pedido #',
  ORDER_CANCELLED: 'Cancelou o pedido #',
  ORDER_TRANSITION_UNDONE: 'Voltou uma etapa do pedido #',
  PAYMENT_CONFIRMED: 'Confirmou o pagamento do pedido #',
  PAYMENT_REFUNDED: 'Devolveu o pagamento do pedido #',
  DINING_SESSION_CLOSED: 'Fechou uma mesa',
  PRODUCT_CREATED: 'Criou um produto',
  PRODUCT_UPDATED: 'Alterou um produto',
  PRODUCT_ARCHIVED: 'Arquivou um produto',
  PRODUCT_PRICE_CHANGED: 'Mudou o preço de um produto',
  PRODUCT_AVAILABILITY_CHANGED: 'Mudou a disponibilidade de um produto',
  COUPON_CREATED: 'Criou um cupom',
  COUPON_UPDATED: 'Alterou um cupom',
};

function auditOrderId(log: { entity: string; entityId: string | null; metadata: unknown }) {
  if (log.entity === 'Order') return log.entityId;
  const orderId = (log.metadata as { orderId?: unknown } | null)?.orderId;
  return typeof orderId === 'string' ? orderId : null;
}

/** Últimas ações de uma pessoa da equipe dentro deste estabelecimento. */
export async function getTeamMemberActivity(tenantId: string, memberId: string) {
  await requireTeamAccess(tenantId);
  const db = getDb();
  const membership = { id: memberId, tenantId, removedAt: null };
  const memberQuery = db.tenantMember.findFirst({ where: membership, select: { id: true } });
  const logsQuery = db.auditLog.findMany({
    where: {
      tenantId,
      user: { tenantMembers: { some: membership } },
      OR: [
        { action: { in: Object.keys(ACTIVITY_LABELS) as AuditAction[] } },
        { action: 'ORDER_CREATED', metadata: { path: ['origin'], equals: 'POS' } },
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: RECENT_ACTIVITY_LIMIT,
    select: {
      id: true,
      action: true,
      entity: true,
      entityId: true,
      metadata: true,
      createdAt: true,
    },
  });

  const [member, logs] = await Promise.all([memberQuery, logsQuery]);
  if (!member) throw new NotFoundError('Acesso', memberId);

  const orderIds = [...new Set(logs.map(auditOrderId).filter((id) => id !== null))];
  const orders = orderIds.length
    ? await db.order.findMany({
        where: { tenantId, id: { in: orderIds } },
        select: { id: true, orderNumber: true, total: true },
      })
    : [];
  const ordersById = new Map(orders.map((order) => [order.id, order]));

  return logs.map((log) => {
    const order = ordersById.get(auditOrderId(log) ?? '');
    const text =
      log.action === 'ORDER_CREATED'
        ? order
          ? `Vendeu ${formatCurrency(order.total)} no PDV`
          : 'Vendeu no PDV'
        : (ACTIVITY_LABELS[log.action] ?? '').replace(/ #$/, order ? ` #${order.orderNumber}` : '');
    return { id: log.id, text, createdAt: log.createdAt };
  });
}

export type TeamMemberActivity = Awaited<ReturnType<typeof getTeamMemberActivity>>;
