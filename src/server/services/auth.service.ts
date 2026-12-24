import { cache } from 'react';

import { loginSchema, type LoginInput } from '@/schemas/auth';
import { createClient as createServerSupabaseClient } from '@/lib/supabase/server';
import { safeInternalPath } from '@/lib/safe-internal-path';
import * as userRepo from '@/server/repositories/user.repository';
import * as memberRepo from '@/server/repositories/tenant-member.repository';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import { getRateLimiter, RATE_LIMITS } from '@/server/rate-limit';
import { AuthenticationError, RateLimitError, ValidationError } from '@/server/errors';
import { hasPendingSignupData } from '@/schemas/self-signup';
import type { SessionContext } from '@/server/auth';
import { closePinSession, readPinSession } from '@/server/services/team-pin.service';
import { memberTenantAccess, PlatformRole, type TenantRole } from '@/server/permissions';

const LOGIN_ERROR_MESSAGE = 'E-mail ou senha incorretos.';

export function resolvePostLoginDestination(
  context: {
    platformRole: PlatformRole;
    tenantId: string | null;
  },
  requestedRedirect?: string | null,
): string {
  const safeRedirect = safeInternalPath(requestedRedirect);

  if (context.platformRole === PlatformRole.SUPER_ADMIN) {
    return safeRedirect === '/admin' || safeRedirect?.startsWith('/admin/')
      ? safeRedirect
      : '/admin';
  }

  if (context.tenantId) {
    return safeRedirect === '/dashboard' || safeRedirect?.startsWith('/dashboard/')
      ? safeRedirect
      : '/dashboard';
  }

  return '/access-pending';
}

async function resolveProfile(authUser: {
  id: string;
  email?: string;
  email_confirmed_at?: string;
}) {
  let profile = await userRepo.findUserByAuthUserId(authUser.id);
  if (profile || !authUser.email) return profile;

  const legacyProfile = await userRepo.findUserByEmail(authUser.email);
  if (!legacyProfile || legacyProfile.authUserId) return null;

  await userRepo.linkAuthIdentity(
    legacyProfile.id,
    authUser.id,
    Boolean(authUser.email_confirmed_at),
  );
  profile = await userRepo.findUserByAuthUserId(authUser.id);
  return profile;
}

/** Alimenta o "último acesso" da Equipe. Uma falha aqui nunca impede a pessoa de entrar. */
async function recordLastAccess(membership: { id: string; lastAccessAt: Date | null }) {
  try {
    await memberRepo.touchLastAccess(membership);
  } catch (error) {
    console.error('[LAST_ACCESS_UPDATE_FAILED]', { memberId: membership.id, error });
  }
}

async function resolveTenantContext(profile: { id: string; platformRole: PlatformRole }) {
  if (profile.platformRole === PlatformRole.SUPER_ADMIN) {
    return { tenantRole: null, permissionOverrides: {}, tenantId: null, storeId: null };
  }

  const membership = await memberRepo.findFirstActiveMembership(profile.id);
  if (membership) await recordLastAccess(membership);
  return {
    ...(membership
      ? memberTenantAccess(membership)
      : { tenantRole: null, permissionOverrides: {} }),
    tenantId: membership?.tenantId ?? null,
    // A unidade ativa é resolvida separadamente e sempre revalidada no servidor.
    storeId: null,
  };
}

export async function login(
  input: LoginInput,
  meta?: { ipAddress?: string; userAgent?: string; redirectTo?: string | null },
): Promise<{
  user: { id: string; email: string; name: string };
  platformRole: PlatformRole;
  tenantRole: TenantRole | null;
  tenantId: string | null;
  storeId: string | null;
  destination: string;
}> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      'Dados de login inválidos.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }

  const normalizedEmail = parsed.data.email.toLowerCase().trim();
  const identifier = meta?.ipAddress
    ? `login:${meta.ipAddress}:${normalizedEmail}`
    : `login:${normalizedEmail}`;
  const rateLimiter = getRateLimiter();
  const rateResult = await rateLimiter.check({
    identifier,
    ...RATE_LIMITS.login,
  });

  if (!rateResult.allowed) {
    throw new RateLimitError('Muitas tentativas de login. Aguarde antes de tentar novamente.');
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    await auditRepo.createAuditLog({
      action: 'LOGIN_FAILED',
      entity: 'User',
      metadata: { reason: 'supabase_auth_rejected' },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });
    throw new AuthenticationError(LOGIN_ERROR_MESSAGE);
  }

  let profile = await resolveProfile(data.user);
  // Cadastro pelo site cujo link de confirmação foi aberto em outro aparelho:
  // o primeiro login conclui a criação da loja.
  if (!profile && hasPendingSignupData(data.user)) {
    // Import tardio: o serviço de cadastro depende de módulos que importam este.
    const { completeSelfSignup } = await import('@/server/services/self-signup.service');
    const result = await completeSelfSignup(data.user);
    if (result.status === 'CREATED') profile = await resolveProfile(data.user);
  }
  if (!profile?.isActive) {
    await supabase.auth.signOut({ scope: 'local' });
    throw new AuthenticationError(LOGIN_ERROR_MESSAGE);
  }

  // Quem entra com e-mail assume o aparelho no lugar de quem usava o PIN.
  await closePinSession();
  await rateLimiter.reset(identifier);
  const { tenantId, tenantRole, storeId } = await resolveTenantContext(profile);

  await auditRepo.createAuditLog({
    tenantId,
    userId: profile.id,
    action: 'LOGIN',
    entity: 'User',
    entityId: profile.id,
    ipAddress: meta?.ipAddress,
    userAgent: meta?.userAgent,
  });

  return {
    user: { id: profile.id, email: profile.email, name: profile.name },
    platformRole: profile.platformRole,
    tenantRole,
    tenantId,
    storeId,
    destination: resolvePostLoginDestination(
      { platformRole: profile.platformRole, tenantId },
      meta?.redirectTo,
    ),
  };
}

export async function logout(): Promise<void> {
  const pinMember = await readPinSession();
  await closePinSession();
  if (pinMember) {
    await auditRepo.createAuditLog({
      tenantId: pinMember.tenantId,
      userId: pinMember.user.id,
      action: 'LOGOUT',
      entity: 'User',
      entityId: pinMember.user.id,
    });
    return;
  }

  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getClaims();
  const authUserId = data?.claims?.sub;

  if (authUserId) {
    const profile = await userRepo.findUserByAuthUserId(authUserId);
    if (profile) {
      await auditRepo.createAuditLog({
        userId: profile.id,
        action: 'LOGOUT',
        entity: 'User',
        entityId: profile.id,
      });
    }
  }

  const { error } = await supabase.auth.signOut();
  if (error) throw new AuthenticationError('Não foi possível encerrar a sessão.');
}

/**
 * Sessão atual, conferida uma vez por requisição: o layout, a página e as
 * verificações de permissão de uma mesma tela reaproveitam o resultado em vez
 * de repetir a consulta ao Supabase e ao banco a cada chamada.
 */
export const validateCurrentSession = cache(readCurrentSession);

async function readCurrentSession(): Promise<SessionContext | null> {
  // Se o aparelho tiver as duas sessões, vale a do PIN, que nunca é a de um dono.
  const pinMember = await readPinSession();
  if (pinMember) {
    await recordLastAccess(pinMember);
    return {
      userId: pinMember.user.id,
      authUserId: null,
      email: pinMember.user.email,
      name: pinMember.user.name,
      platformRole: PlatformRole.USER,
      ...memberTenantAccess(pinMember),
      tenantId: pinMember.tenantId,
      storeId: null,
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getClaims();
  const authUserId = data?.claims?.sub;
  if (error || !authUserId) return null;

  const profile = await userRepo.findUserByAuthUserId(authUserId);
  if (!profile?.isActive) return null;

  const { tenantId, tenantRole, permissionOverrides, storeId } =
    await resolveTenantContext(profile);

  return {
    userId: profile.id,
    authUserId,
    email: profile.email,
    name: profile.name,
    platformRole: profile.platformRole,
    tenantRole,
    permissionOverrides,
    tenantId,
    storeId,
  };
}

export type AccessPendingReason =
  | { kind: 'TENANT_SUSPENDED'; tenantName: string }
  | { kind: 'TENANT_PENDING'; tenantName: string }
  | { kind: 'MEMBERSHIP_INACTIVE'; tenantName: string }
  | { kind: 'NO_MEMBERSHIP' };

/** Motivo pelo qual uma conta autenticada não entra no painel. */
export async function getAccessPendingReason(userId: string): Promise<AccessPendingReason> {
  const membership = await memberRepo.findOldestMembershipWithTenant(userId);
  if (!membership) return { kind: 'NO_MEMBERSHIP' };
  if (membership.tenant.status === 'SUSPENDED') {
    return { kind: 'TENANT_SUSPENDED', tenantName: membership.tenant.name };
  }
  if (membership.tenant.status === 'PENDING') {
    return { kind: 'TENANT_PENDING', tenantName: membership.tenant.name };
  }
  if (!membership.isActive) {
    return { kind: 'MEMBERSHIP_INACTIVE', tenantName: membership.tenant.name };
  }
  return { kind: 'NO_MEMBERSHIP' };
}
