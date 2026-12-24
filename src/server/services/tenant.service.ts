import { Prisma, type TenantRole } from '@prisma/client';
import type { z } from 'zod';

import { isPinOnlyEmail } from '@/domain/team/pin-access';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  addTenantMemberSchema,
  createStoreSchema,
  createTenantSchema,
  normalizeDocument,
  updateTenantProfileSchema,
  validationDetails,
} from '@/schemas/admin-provisioning';
import { requireSuperAdmin } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationError } from '@/server/errors';
import { unavailableEntitlementFields } from '@/domain/entitlements/availability';
import { resolveStorePlanEntitlement, type StorePlanKey } from '@/domain/entitlements/plans';
import { getEntitlementEnvironmentAvailability } from '@/server/services/entitlement-availability';
import { overridesToMemberColumns } from '@/server/permissions';
import {
  startStoreBilling,
  type InitialBillingSituation,
} from '@/server/services/store-billing-transaction';
import { lockTeam } from '@/server/services/team.service';

// =============================================================================
// Cadastro administrativo: estabelecimentos, lojas e acessos da equipe
// =============================================================================
//
// Todas as operações exigem SUPER_ADMIN. A identidade de acesso é criada no
// Supabase Auth antes das gravações no banco; se a transação falhar, a
// identidade recém-criada é removida para não deixar contas órfãs.

type Tx = Prisma.TransactionClient;

const SLUG_IN_USE_MESSAGE = 'Este endereço de loja já está em uso. Escolha outro.';
const EMAIL_IN_USE_MESSAGE = 'Este e-mail já está em uso.';

type SlugLookupClient = Pick<Tx, 'store' | 'storeSlugRedirect'>;

function parseOrThrow<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Revise os campos destacados.', validationDetails(parsed.error));
  }
  return parsed.data;
}

function uniqueViolationTarget(error: unknown): string | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return null;
  }
  const target = error.meta?.target;
  return Array.isArray(target) ? target.join(',') : String(target ?? '');
}

function mapUniqueViolation(error: unknown): unknown {
  const target = uniqueViolationTarget(error);
  if (target === null) return error;
  if (target.includes('slug')) return new ConflictError(SLUG_IN_USE_MESSAGE);
  if (target.includes('email')) return new ConflictError(EMAIL_IN_USE_MESSAGE);
  if (target.includes('tenantId') && target.includes('userId')) {
    return new ConflictError('Esta pessoa já tem acesso a este estabelecimento.');
  }
  return new ConflictError('Este cadastro já existe.');
}

async function createAuthIdentity(email: string, password: string, name: string) {
  const supabase = createAdminClient();
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    // O administrador cadastra o acesso; sem confirmação a pessoa não conseguiria entrar.
    email_confirm: true,
    user_metadata: { name },
  });

  if (error || !data.user) {
    const code = (error as { code?: string } | null)?.code;
    if (code === 'email_exists' || code === 'user_already_exists') {
      throw new ConflictError('Este e-mail já possui uma conta de acesso.');
    }
    if (code === 'weak_password') {
      throw new ValidationError('A senha inicial é fraca demais.', [
        { field: 'password', message: 'Use uma senha mais forte.' },
      ]);
    }
    throw new Error(`Supabase createUser failed: ${code ?? 'unknown'}`);
  }

  return data.user.id;
}

async function removeAuthIdentity(authUserId: string) {
  try {
    const { error } = await createAdminClient().auth.admin.deleteUser(authUserId);
    if (error) throw error;
  } catch {
    console.error('[ADMIN_PROVISIONING_AUTH_CLEANUP_FAILED]', { authUserId });
  }
}

/** Executa as gravações do banco e desfaz a identidade criada se elas falharem. */
async function withNewAuthIdentity<T>(
  identity: { email: string; password: string; name: string },
  work: (authUserId: string) => Promise<T>,
): Promise<T> {
  const authUserId = await createAuthIdentity(identity.email, identity.password, identity.name);
  try {
    return await work(authUserId);
  } catch (error) {
    await removeAuthIdentity(authUserId);
    throw mapUniqueViolation(error);
  }
}

type DocumentLookupClient = Pick<Tx, '$queryRaw'>;

async function assertDocumentAvailable(
  client: DocumentLookupClient,
  document: string | null,
  exceptTenantId?: string,
) {
  if (!document) return;
  const rows = await client.$queryRaw<{ id: string }[]>(
    Prisma.sql`SELECT id FROM tenants
      WHERE regexp_replace(coalesce(document, ''), '[^0-9]', '', 'g') = ${document}
      ${exceptTenantId ? Prisma.sql`AND id <> ${exceptTenantId}` : Prisma.empty}
      LIMIT 1`,
  );
  if (rows.length > 0) {
    throw new ConflictError('Já existe um estabelecimento com este CPF/CNPJ.');
  }
}

export async function assertSlugAvailable(tx: SlugLookupClient, slug: string) {
  const [store, redirect] = await Promise.all([
    tx.store.findUnique({ where: { slug }, select: { id: true } }),
    tx.storeSlugRedirect.findUnique({ where: { oldSlug: slug }, select: { id: true } }),
  ]);
  if (store || redirect) throw new ConflictError(SLUG_IN_USE_MESSAGE);
}

type ProvisioningOrigin = 'PLATFORM_ADMIN' | 'SELF_SIGNUP';

export async function createStoreRecords(
  tx: Tx,
  data: {
    tenantId: string;
    name: string;
    slug: string;
    actorUserId: string;
    plan: StorePlanKey;
    billingSituation: InitialBillingSituation;
    origin?: ProvisioningOrigin;
    now?: Date;
  },
) {
  await assertSlugAvailable(tx, data.slug);

  const store = await tx.store.create({
    data: {
      tenantId: data.tenantId,
      name: data.name,
      slug: data.slug,
      // A loja nasce fechada: a equipe configura horários e cardápio antes de abrir.
      status: 'CLOSED',
      isActive: true,
    },
    select: { id: true, name: true, slug: true },
  });

  await tx.storeSettings.create({ data: { storeId: store.id } });
  // O plano preenche os recursos; o que o ambiente ainda não entrega (ex.: Pix
  // automático sem Mercado Pago) fica desligado em vez de prometer e falhar.
  const { entitlement } = resolveStorePlanEntitlement(
    data.plan,
    unavailableEntitlementFields(getEntitlementEnvironmentAvailability()),
  );
  await tx.storeEntitlement.create({
    data: {
      tenantId: data.tenantId,
      storeId: store.id,
      ...entitlement,
      operationalSlaEnabledAt: entitlement.operationalSlaEnabled ? new Date() : null,
    },
  });
  await tx.auditLog.create({
    data: {
      tenantId: data.tenantId,
      storeId: store.id,
      userId: data.actorUserId,
      action: 'CREATE',
      entity: 'Store',
      entityId: store.id,
      metadata: {
        name: store.name,
        slug: store.slug,
        origin: data.origin ?? 'PLATFORM_ADMIN',
        plan: data.plan,
      },
    },
  });
  await startStoreBilling(
    tx,
    { tenantId: data.tenantId, storeId: store.id },
    {
      situation: data.billingSituation,
      plan: data.plan,
      actorId: data.actorUserId,
      now: data.now ?? new Date(),
    },
  );

  return store;
}

export async function createMembershipRecords(
  tx: Tx,
  data: {
    tenantId: string;
    userId: string;
    role: TenantRole;
    actorUserId: string;
    createdAccount: boolean;
    origin?: ProvisioningOrigin;
  },
) {
  const membership = await tx.tenantMember.create({
    data: { tenantId: data.tenantId, userId: data.userId, role: data.role },
    select: { id: true },
  });
  await tx.auditLog.create({
    data: {
      tenantId: data.tenantId,
      userId: data.actorUserId,
      action: 'CREATE',
      entity: 'TenantMember',
      entityId: membership.id,
      metadata: {
        memberUserId: data.userId,
        role: data.role,
        createdAccount: data.createdAccount,
        origin: data.origin ?? 'PLATFORM_ADMIN',
      },
    },
  });
  return membership;
}

/** Traz de volta quem tinha sido removido, com o papel novo e sem os ajustes antigos. */
async function restoreMembershipRecords(
  tx: Tx,
  memberId: string,
  data: { tenantId: string; userId: string; role: TenantRole; actorUserId: string },
) {
  await lockTeam(tx, data.tenantId);
  const restored = await tx.tenantMember.updateMany({
    where: { id: memberId, tenantId: data.tenantId, removedAt: { not: null } },
    data: {
      role: data.role,
      isActive: true,
      removedAt: null,
      ...overridesToMemberColumns({}),
    },
  });
  if (restored.count === 0) {
    throw new ConflictError('Esta pessoa já tem acesso a este estabelecimento.');
  }
  await tx.auditLog.create({
    data: {
      tenantId: data.tenantId,
      userId: data.actorUserId,
      action: 'CREATE',
      entity: 'TenantMember',
      entityId: memberId,
      metadata: {
        memberUserId: data.userId,
        role: data.role,
        createdAccount: false,
        summary: 'Pessoa voltou para a equipe',
        origin: 'PLATFORM_ADMIN',
      },
    },
  });
  return { id: memberId };
}

/**
 * Cria um estabelecimento ativo com seu proprietário e a primeira loja.
 */
export async function createTenantWithOwner(input: unknown) {
  const session = await requireSuperAdmin();
  const data = parseOrThrow(createTenantSchema, input);
  const db = getDb();

  const existingUser = await db.user.findUnique({
    where: { email: data.ownerEmail },
    select: { id: true },
  });
  if (existingUser) throw new ConflictError(EMAIL_IN_USE_MESSAGE);
  await assertSlugAvailable(db, data.storeSlug);
  const document = normalizeDocument(data.document);
  await assertDocumentAvailable(db, document);

  return withNewAuthIdentity(
    { email: data.ownerEmail, password: data.ownerPassword, name: data.ownerName },
    (authUserId) =>
      db.$transaction(async (tx) => {
        const tenant = await tx.tenant.create({
          data: { name: data.tenantName, document, status: 'ACTIVE' },
          select: { id: true, name: true },
        });
        const owner = await tx.user.create({
          data: {
            authUserId,
            email: data.ownerEmail,
            name: data.ownerName,
            platformRole: 'USER',
            emailVerified: true,
          },
          select: { id: true },
        });
        await tx.auditLog.create({
          data: {
            tenantId: tenant.id,
            userId: session.userId,
            action: 'CREATE',
            entity: 'Tenant',
            entityId: tenant.id,
            metadata: { name: tenant.name, origin: 'PLATFORM_ADMIN' },
          },
        });
        await createMembershipRecords(tx, {
          tenantId: tenant.id,
          userId: owner.id,
          role: 'OWNER',
          actorUserId: session.userId,
          createdAccount: true,
        });
        const store = await createStoreRecords(tx, {
          tenantId: tenant.id,
          name: data.storeName,
          slug: data.storeSlug,
          plan: data.storePlan,
          billingSituation: data.billingSituation,
          actorUserId: session.userId,
        });

        return { tenantId: tenant.id, ownerUserId: owner.id, storeId: store.id };
      }),
  );
}

/**
 * Adiciona uma loja a um estabelecimento existente.
 */
export async function createStoreForTenant(tenantId: string, input: unknown) {
  const session = await requireSuperAdmin();
  if (!tenantId) throw new ValidationError('Estabelecimento inválido.');
  const data = parseOrThrow(createStoreSchema, input);

  try {
    return await getDb().$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
      if (!tenant) throw new NotFoundError('Estabelecimento', tenantId);

      const store = await createStoreRecords(tx, {
        tenantId,
        name: data.name,
        slug: data.slug,
        plan: data.plan,
        billingSituation: data.billingSituation,
        actorUserId: session.userId,
      });
      return { storeId: store.id };
    });
  } catch (error) {
    throw mapUniqueViolation(error);
  }
}

/**
 * Dá acesso a uma pessoa da equipe. Cria a conta quando o e-mail ainda não existe.
 */
export async function addTenantMember(tenantId: string, input: unknown) {
  const session = await requireSuperAdmin();
  if (!tenantId) throw new ValidationError('Estabelecimento inválido.');
  const data = parseOrThrow(addTenantMemberSchema, input);
  const db = getDb();

  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!tenant) throw new NotFoundError('Estabelecimento', tenantId);

  const existingUser = await db.user.findUnique({
    where: { email: data.email },
    select: {
      id: true,
      platformRole: true,
      tenantMembers: { select: { id: true, tenantId: true, removedAt: true } },
    },
  });

  if (existingUser) {
    if (existingUser.platformRole === 'SUPER_ADMIN') {
      throw new ConflictError('Contas de administração da plataforma não entram na equipe.');
    }
    const currentMemberships = existingUser.tenantMembers.filter((member) => !member.removedAt);
    if (currentMemberships.some((member) => member.tenantId === tenantId)) {
      throw new ConflictError('Esta pessoa já tem acesso a este estabelecimento.');
    }
    if (currentMemberships.length > 0) {
      // O login resolve um único estabelecimento por conta; um segundo vínculo ficaria inacessível.
      throw new ConflictError(
        'Este e-mail já tem acesso a outro estabelecimento. Use outro e-mail para esta equipe.',
      );
    }

    const removed = existingUser.tenantMembers.find((member) => member.tenantId === tenantId);
    const membership = {
      tenantId,
      userId: existingUser.id,
      role: data.role,
      actorUserId: session.userId,
      createdAccount: false,
    };
    try {
      await db.$transaction((tx) =>
        removed
          ? restoreMembershipRecords(tx, removed.id, membership)
          : createMembershipRecords(tx, membership),
      );
    } catch (error) {
      throw mapUniqueViolation(error);
    }
    return { userId: existingUser.id, createdAccount: false };
  }

  if (!data.password || data.password.length < 8) {
    throw new ValidationError('Revise os campos destacados.', [
      {
        field: 'password',
        message: 'Defina uma senha inicial com pelo menos 8 caracteres para a nova conta.',
      },
    ]);
  }

  return withNewAuthIdentity(
    { email: data.email, password: data.password, name: data.name },
    (authUserId) =>
      db.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            authUserId,
            email: data.email,
            name: data.name,
            platformRole: 'USER',
            emailVerified: true,
          },
          select: { id: true },
        });
        await createMembershipRecords(tx, {
          tenantId,
          userId: user.id,
          role: data.role,
          actorUserId: session.userId,
          createdAccount: true,
        });
        return { userId: user.id, createdAccount: true };
      }),
  );
}

// =============================================================================
// Manutenção: dados do estabelecimento, acessos da equipe e lojas
// =============================================================================

/** Atualiza nome e CPF/CNPJ do estabelecimento. */
export async function updateTenantProfile(tenantId: string, input: unknown) {
  const session = await requireSuperAdmin();
  if (!tenantId) throw new ValidationError('Estabelecimento inválido.');
  const data = parseOrThrow(updateTenantProfileSchema, input);
  const document = normalizeDocument(data.document);

  return getDb().$transaction(async (tx) => {
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, document: true },
    });
    if (!tenant) throw new NotFoundError('Estabelecimento', tenantId);
    await assertDocumentAvailable(tx, document, tenantId);

    const updated = await tx.tenant.update({
      where: { id: tenantId },
      data: { name: data.name, document },
      select: { id: true, name: true, document: true },
    });
    await tx.auditLog.create({
      data: {
        tenantId,
        userId: session.userId,
        action: 'UPDATE',
        entity: 'Tenant',
        entityId: tenantId,
        metadata: {
          previous: { name: tenant.name, document: tenant.document },
          next: { name: updated.name, document: updated.document },
          origin: 'PLATFORM_ADMIN',
        },
      },
    });
    return updated;
  });
}

/** Envia à pessoa o e-mail padrão de "definir nova senha". */
export async function sendTenantMemberPasswordReset(
  tenantId: string,
  memberId: string,
  appUrl: string,
) {
  const session = await requireSuperAdmin();
  if (!tenantId || !memberId) throw new ValidationError('Acesso inválido.');
  const db = getDb();
  const member = await db.tenantMember.findFirst({
    where: { id: memberId, tenantId, removedAt: null },
    select: {
      id: true,
      isActive: true,
      user: { select: { id: true, email: true, isActive: true } },
    },
  });
  if (!member) throw new NotFoundError('Acesso', memberId);
  if (!member.isActive || !member.user.isActive) {
    throw new BusinessRuleError('Reative o acesso antes de enviar o link de nova senha.');
  }
  if (isPinOnlyEmail(member.user.email)) {
    throw new BusinessRuleError('Esta pessoa entra com PIN e não tem senha. Gere um novo PIN.');
  }

  const { error } = await createAdminClient().auth.resetPasswordForEmail(member.user.email, {
    redirectTo: `${appUrl}/auth/callback?next=/reset-password`,
  });
  if (error) {
    throw new BusinessRuleError(
      'Não foi possível enviar o e-mail agora. Tente de novo em instantes.',
    );
  }

  await db.auditLog.create({
    data: {
      tenantId,
      userId: session.userId,
      action: 'UPDATE',
      entity: 'User',
      entityId: member.user.id,
      metadata: { summary: 'Link de nova senha enviado', origin: 'PLATFORM_ADMIN' },
    },
  });
  return { email: member.user.email };
}

/** Ativa ou desativa uma loja. Loja inativa não recebe pedidos e aparece indisponível. */
export async function setStoreActiveForTenant(
  tenantId: string,
  storeId: string,
  isActive: boolean,
) {
  const session = await requireSuperAdmin();
  if (!tenantId || !storeId || typeof isActive !== 'boolean') {
    throw new ValidationError('Loja inválida.');
  }

  return getDb().$transaction(async (tx) => {
    const store = await tx.store.findFirst({
      where: { id: storeId, tenantId },
      select: { id: true, slug: true, isActive: true },
    });
    if (!store) throw new NotFoundError('Loja', storeId);
    if (store.isActive === isActive) return store;

    const updated = await tx.store.update({
      where: { id: store.id },
      data: { isActive },
      select: { id: true, slug: true, isActive: true },
    });
    await tx.auditLog.create({
      data: {
        tenantId,
        storeId,
        userId: session.userId,
        action: 'STATUS_CHANGE',
        entity: 'Store',
        entityId: storeId,
        metadata: {
          previous: { isActive: store.isActive },
          next: { isActive },
          summary: isActive ? 'Loja reativada' : 'Loja desativada',
          origin: 'PLATFORM_ADMIN',
        },
      },
    });
    return updated;
  });
}
