import 'server-only';

import { randomUUID } from 'node:crypto';

import type { Prisma } from '@prisma/client';

import { getEnv } from '@/config/env';
import { INVITE_TTL_MS, isPinOnlyEmail, isPinRole, pinOnlyEmail } from '@/domain/team/pin-access';
import { normalizePhone } from '@/lib/brazil';
import { notifyTeamAccessChanged } from '@/lib/pusher/server';
import { validationDetails } from '@/schemas/admin-provisioning';
import { acceptInviteSchema, createTeamInviteSchema, inviteTokenSchema } from '@/schemas/team';
import { requireTeamAccess, type TeamAccessContext } from '@/server/auth';
import { getDb } from '@/server/database/client';
import {
  AuthorizationError,
  BusinessRuleError,
  NotFoundError,
  ValidationError,
} from '@/server/errors';
import type { TenantRole } from '@/server/permissions';
import {
  notifyAfterCommit,
  syncInviteNotifications,
} from '@/server/services/store-notification-sources.service';
import {
  hashPin,
  hashSecret,
  isPinAccessConfigured,
  newSecret,
  openPinSession,
  registerPinDevice,
  teamDisplayName,
} from '@/server/services/team-pin.service';
import {
  assertStillManagesTeam,
  assignableRoles,
  lockManageableMember,
  lockTeam,
  ROLE_LABELS,
} from '@/server/services/team.service';

// =============================================================================
// Convites da equipe
// =============================================================================
//
// Um link leva a pessoa a criar o próprio PIN. Vale 24 horas, funciona uma vez e
// só é mostrado a quem o gerou: no banco fica o hash. Serve tanto para quem
// ainda vai entrar na equipe quanto para trocar o PIN de quem já está nela.

type Tx = Prisma.TransactionClient;

export interface TeamPinLink {
  name: string;
  phone: string | null;
  url: string;
}

function assertConfigured() {
  if (!isPinAccessConfigured()) {
    throw new BusinessRuleError('O acesso por PIN ainda não está disponível.');
  }
}

/** O código vai depois do `#`: o navegador não o envia, então não chega a nenhum registro de acesso. */
function inviteUrl(token: string) {
  return new URL(`/convite#${token}`, getEnv().APP_URL).toString();
}

async function issueInvite(
  tx: Tx,
  actor: TeamAccessContext,
  invite: { memberId?: string; name: string; phone: string | null; role: TenantRole },
  summary: string,
): Promise<TeamPinLink> {
  const token = newSecret();
  const created = await tx.teamInvite.create({
    data: {
      ...invite,
      tenantId: actor.tenantId,
      tokenHash: hashSecret(token),
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      createdById: actor.userId,
    },
    select: { id: true },
  });
  await tx.auditLog.create({
    data: {
      tenantId: actor.tenantId,
      userId: actor.userId,
      action: 'CREATE',
      entity: invite.memberId ? 'TenantMember' : 'TeamInvite',
      entityId: invite.memberId ?? created.id,
      metadata: { summary, name: invite.name, role: invite.role, origin: actor.origin },
    },
  });
  return { name: invite.name, phone: invite.phone, url: inviteUrl(token) };
}

const openInvite = { acceptedAt: null, canceledAt: null } satisfies Prisma.TeamInviteWhereInput;

/** Convida alguém novo. */
export async function createTeamInvite(tenantId: string, input: unknown): Promise<TeamPinLink> {
  const actor = await requireTeamAccess(tenantId);
  assertConfigured();
  const parsed = createTeamInviteSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Revise os campos destacados.', validationDetails(parsed.error));
  }
  const { name, role } = parsed.data;
  const phone = normalizePhone(parsed.data.phone);
  if (!isPinRole(role) || !assignableRoles(actor).includes(role)) {
    throw new AuthorizationError(`Você não pode convidar para o papel de ${ROLE_LABELS[role]}.`);
  }

  return getDb().$transaction(async (tx) => {
    await lockTeam(tx, tenantId);
    await assertStillManagesTeam(tx, actor);

    const samePhone = await tx.tenantMember.findFirst({
      where: { tenantId, phone, removedAt: null },
      select: { user: { select: { name: true } } },
    });
    if (samePhone) {
      throw new BusinessRuleError(
        `Este WhatsApp já é de ${samePhone.user.name}. Para trocar o PIN, abra a pessoa na lista.`,
      );
    }
    // Convidar de novo o mesmo número substitui o convite anterior.
    await tx.teamInvite.updateMany({
      where: { tenantId, phone, memberId: null, ...openInvite },
      data: { canceledAt: new Date() },
    });
    return issueInvite(
      tx,
      actor,
      { name, phone, role },
      `Convite criado para ${ROLE_LABELS[role]}`,
    );
  });
}

async function lockPendingInvite(tx: Tx, actor: TeamAccessContext, inviteId: string) {
  await lockTeam(tx, actor.tenantId);
  await assertStillManagesTeam(tx, actor);
  const invite = await tx.teamInvite.findFirst({
    where: { id: inviteId, tenantId: actor.tenantId, memberId: null, ...openInvite },
    select: { id: true, name: true, phone: true, role: true },
  });
  if (!invite) throw new NotFoundError('Convite', inviteId);
  await tx.teamInvite.update({
    where: { id: invite.id },
    data: { canceledAt: new Date() },
    select: { id: true },
  });
  return invite;
}

/** Gera outro link para o mesmo convite. O anterior deixa de funcionar. */
export async function resendTeamInvite(tenantId: string, inviteId: string): Promise<TeamPinLink> {
  const actor = await requireTeamAccess(tenantId);
  assertConfigured();
  return getDb().$transaction(async (tx) => {
    const { name, phone, role } = await lockPendingInvite(tx, actor, inviteId);
    if (!assignableRoles(actor).includes(role)) {
      throw new AuthorizationError(`Você não pode convidar para o papel de ${ROLE_LABELS[role]}.`);
    }
    return issueInvite(tx, actor, { name, phone, role }, 'Convite reenviado com um novo link');
  });
}

export async function cancelTeamInvite(tenantId: string, inviteId: string) {
  const actor = await requireTeamAccess(tenantId);
  await getDb().$transaction(async (tx) => {
    const invite = await lockPendingInvite(tx, actor, inviteId);
    await tx.auditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: 'DELETE',
        entity: 'TeamInvite',
        entityId: invite.id,
        metadata: {
          summary: 'Convite cancelado',
          name: invite.name,
          role: invite.role,
          origin: actor.origin,
        },
      },
    });
  });
}

/** Link para a pessoa criar um PIN novo. O PIN atual só deixa de valer quando ela usar o link. */
export async function createMemberPinLink(
  tenantId: string,
  memberId: string,
): Promise<TeamPinLink> {
  const actor = await requireTeamAccess(tenantId);
  assertConfigured();
  if (!memberId) throw new ValidationError('Acesso inválido.');
  return getDb().$transaction(async (tx) => {
    const member = await lockManageableMember(tx, actor, memberId);
    if (!isPinRole(member.role)) {
      throw new BusinessRuleError('Proprietário e gerente entram sempre com e-mail e senha.');
    }
    if (!member.isActive || !member.user.isActive) {
      throw new BusinessRuleError('Reative o acesso antes de gerar um novo PIN.');
    }
    await tx.teamInvite.updateMany({
      where: { memberId, ...openInvite },
      data: { canceledAt: new Date() },
    });
    return issueInvite(
      tx,
      actor,
      { memberId, name: member.user.name, phone: member.phone, role: member.role },
      'Link para criar um novo PIN',
    );
  });
}

// =============================================================================
// Quem recebeu o link
// =============================================================================

const receivedInviteSelect = {
  id: true,
  tenantId: true,
  memberId: true,
  name: true,
  phone: true,
  role: true,
  expiresAt: true,
  acceptedAt: true,
  canceledAt: true,
  createdById: true,
  tenant: { select: { name: true, status: true, stores: { select: { name: true }, take: 2 } } },
  member: {
    select: {
      id: true,
      userId: true,
      role: true,
      isActive: true,
      removedAt: true,
      user: { select: { isActive: true, email: true } },
    },
  },
} satisfies Prisma.TeamInviteSelect;

const ASK_NEW_LINK = 'Peça um novo link a quem cuida da loja.';

async function findUsableInvite(db: Pick<Tx, 'teamInvite'>, token: string) {
  const invite = await db.teamInvite.findUnique({
    where: { tokenHash: hashSecret(token) },
    select: receivedInviteSelect,
  });
  if (!invite) throw new BusinessRuleError(`Este link não é válido. ${ASK_NEW_LINK}`);
  if (invite.acceptedAt) throw new BusinessRuleError(`Este link já foi usado. ${ASK_NEW_LINK}`);
  if (invite.canceledAt) throw new BusinessRuleError(`Este link foi cancelado. ${ASK_NEW_LINK}`);
  if (invite.expiresAt <= new Date()) {
    throw new BusinessRuleError(`Este link venceu. ${ASK_NEW_LINK}`);
  }
  const { member } = invite;
  const memberUnavailable =
    member &&
    (!member.isActive || member.removedAt || !member.user.isActive || !isPinRole(member.role));
  if (memberUnavailable || invite.tenant.status !== 'ACTIVE') {
    throw new BusinessRuleError('Este acesso não está disponível. Fale com quem cuida da loja.');
  }
  return invite;
}

/** O que a página do convite mostra antes de a pessoa criar o PIN. */
export async function previewTeamInvite(input: unknown) {
  const parsed = inviteTokenSchema.safeParse(input);
  if (!parsed.success) throw new BusinessRuleError(`Este link não é válido. ${ASK_NEW_LINK}`);
  const invite = await findUsableInvite(getDb(), parsed.data.token);
  return {
    name: invite.name,
    role: invite.member?.role ?? invite.role,
    teamName: teamDisplayName(invite.tenant),
    isNewPin: invite.memberId !== null,
    /** Só para o servidor comparar com quem está no aparelho. */
    userId: invite.member?.userId ?? null,
  };
}

/** Usa o link: cria o PIN, libera este aparelho e já abre a sessão. */
export async function acceptTeamInvite(
  input: unknown,
  meta: { ipAddress?: string; userAgent?: string } = {},
) {
  assertConfigured();
  const parsed = acceptInviteSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Revise o PIN.',
      validationDetails(parsed.error),
    );
  }
  const { token, pin } = parsed.data;
  const db = getDb();
  // Confere antes de calcular o hash, que é pesado de propósito.
  const { tenantId } = await findUsableInvite(db, token);
  const pinHash = await hashPin(pin);

  const { secrets, userId } = await db.$transaction(async (tx) => {
    await lockTeam(tx, tenantId);
    const invite = await findUsableInvite(tx, token);
    const used = await tx.teamInvite.updateMany({
      where: { id: invite.id, ...openInvite, expiresAt: { gt: new Date() } },
      data: { acceptedAt: new Date() },
    });
    if (used.count === 0) throw new BusinessRuleError(`Este link já foi usado. ${ASK_NEW_LINK}`);

    let member = invite.member;
    if (!member) {
      const userId = randomUUID();
      member = await tx.tenantMember.create({
        data: {
          role: invite.role,
          phone: invite.phone,
          lastAccessAt: new Date(),
          tenant: { connect: { id: tenantId } },
          user: { create: { id: userId, name: invite.name, email: pinOnlyEmail(userId) } },
        },
        select: receivedInviteSelect.member.select,
      });
      await tx.teamInvite.update({
        where: { id: invite.id },
        data: { memberId: member.id },
        select: { id: true },
      });
    }

    await tx.auditLog.create({
      data: {
        tenantId,
        userId: member.userId,
        action: invite.member ? 'UPDATE' : 'CREATE',
        entity: 'TenantMember',
        entityId: member.id,
        metadata: {
          memberUserId: member.userId,
          invitedById: invite.createdById,
          summary: invite.member
            ? 'Criou um novo PIN'
            : `Entrou na equipe como ${ROLE_LABELS[invite.role]}`,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
    if (invite.member && isPinOnlyEmail(member.user.email)) {
      // O aparelho anterior sai de uso: os avisos de pedidos também param de chegar nele.
      await tx.storeStaffPushSubscription.updateMany({
        where: { tenantId, userId: member.userId, disabledAt: null },
        data: {
          disabledAt: new Date(),
          disabledReason: 'pin_device_replaced',
          lockedAt: null,
          lockToken: null,
        },
      });
    }
    return {
      secrets: await registerPinDevice(tx, member.id, pinHash),
      userId: member.userId,
    };
  });

  await openPinSession(secrets);
  await notifyTeamAccessChanged(tenantId, userId);
  await notifyAfterCommit((db) => syncInviteNotifications(db, tenantId));
}
