// =============================================================================
// Autenticação — PedidoLocal
// =============================================================================
// Funções centrais de autenticação e autorização.
// Usadas em Server Actions, Route Handlers e Server Components.
// =============================================================================

import {
  Permission as PermissionName,
  PlatformRole,
  hasTenantPermission,
  isTenantRoleAtLeast,
  type Permission,
  type PermissionOverrides,
  type TenantRole,
} from '@/server/permissions';
import { validateCurrentSession } from '@/server/services/auth.service';
import * as storeRepo from '@/server/repositories/store.repository';
import { AuthenticationError, AuthorizationError, TenantAccessError } from '@/server/errors';

/**
 * Contexto de sessão autenticada.
 */
export interface SessionContext {
  userId: string;
  /** Nulo para quem entrou com PIN, sem conta de e-mail. */
  authUserId: string | null;
  email: string;
  name: string;
  platformRole: PlatformRole;
  tenantRole: TenantRole | null;
  /** Ajustes da pessoa sobre o padrão do papel. */
  permissionOverrides: PermissionOverrides;
  tenantId: string | null;
  storeId: string | null;
}

/**
 * Contexto de tenant para operações privadas.
 */
export interface TenantContext extends Omit<SessionContext, 'tenantRole' | 'tenantId'> {
  tenantRole: TenantRole;
  tenantId: string;
}

export interface SuperAdminStoreContext {
  session: SessionContext;
  tenantId: string;
  storeId: string;
  store: NonNullable<Awaited<ReturnType<typeof storeRepo.findStoreScopeById>>>;
}

export interface TenantStoreContext {
  session: TenantContext;
  store: NonNullable<Awaited<ReturnType<typeof storeRepo.findStoreScopeById>>>;
}

// =============================================================================
// Funções de autenticação
// =============================================================================

/**
 * Recupera o usuário autenticado da sessão.
 * Lança AuthenticationError se não houver sessão válida.
 *
 * @throws {AuthenticationError}
 */
export async function requireAuthenticatedUser(): Promise<SessionContext> {
  const session = await validateCurrentSession();

  if (!session) {
    throw new AuthenticationError();
  }

  return session;
}

/**
 * Verifica se o usuário é SUPER_ADMIN.
 *
 * @throws {AuthenticationError}
 * @throws {AuthorizationError}
 */
export async function requireSuperAdmin(): Promise<SessionContext> {
  const session = await requireAuthenticatedUser();

  if (session.platformRole !== PlatformRole.SUPER_ADMIN) {
    throw new AuthorizationError('Acesso restrito a administradores da plataforma.');
  }

  return session;
}

/**
 * Autoriza uma operação de plataforma para uma loja explicitamente selecionada.
 * Os IDs enviados pela rota não são evidência de autorização: a relação entre
 * tenant e loja é sempre confirmada no banco depois da validação do papel.
 */
export async function requireSuperAdminStoreAccess(
  tenantId: string,
  storeId: string,
): Promise<SuperAdminStoreContext> {
  const session = await requireSuperAdmin();

  if (!tenantId || !storeId) {
    throw new TenantAccessError('Tenant e loja são obrigatórios para esta operação.');
  }

  const store = await storeRepo.findStoreScopeById(storeId, tenantId);
  if (!store) {
    throw new TenantAccessError('A loja não pertence ao tenant informado.');
  }

  return { session, tenantId, storeId, store };
}

/**
 * Autoriza a edição da identidade visual (logo, capa, cores, banners e imagens)
 * de uma loja: o super admin da plataforma ou a equipe da própria loja com
 * permissão de editar a exibição do cardápio (proprietário).
 *
 * O tenant informado pela rota precisa ser o mesmo da sessão; a relação entre
 * tenant e loja é confirmada no banco.
 */
export async function requireStoreBrandingAccess(
  tenantId: string,
  storeId: string,
): Promise<SuperAdminStoreContext> {
  const session = await requireAuthenticatedUser();
  if (session.platformRole === PlatformRole.SUPER_ADMIN) {
    return requireSuperAdminStoreAccess(tenantId, storeId);
  }

  const { session: tenantSession, store } = await requireTenantStoreAccess(
    storeId,
    PermissionName.EDIT_STOREFRONT_DISPLAY,
  );
  if (tenantSession.tenantId !== tenantId) {
    throw new TenantAccessError('A loja não pertence ao estabelecimento autenticado.');
  }

  return { session: tenantSession, tenantId, storeId, store };
}

export interface TeamAccessContext {
  userId: string;
  tenantId: string;
  /** De onde vem a mudança; fica registrado na auditoria. */
  origin: 'PLATFORM_ADMIN' | 'STORE_OWNER';
}

/**
 * Autoriza a gestão da equipe de um estabelecimento: o super admin da
 * plataforma ou o proprietário do próprio estabelecimento. O tenant informado
 * precisa ser o mesmo da sessão do proprietário.
 */
export async function requireTeamAccess(tenantId: string): Promise<TeamAccessContext> {
  const session = await requireAuthenticatedUser();
  if (!tenantId) throw new TenantAccessError('Estabelecimento inválido.');
  if (session.platformRole === PlatformRole.SUPER_ADMIN) {
    return { userId: session.userId, tenantId, origin: 'PLATFORM_ADMIN' };
  }

  const tenantSession = await requirePermission(PermissionName.MANAGE_TEAM);
  if (tenantSession.tenantId !== tenantId) {
    throw new TenantAccessError('Você só pode gerenciar a equipe do seu estabelecimento.');
  }
  return { userId: tenantSession.userId, tenantId, origin: 'STORE_OWNER' };
}

/**
 * Verifica se o usuário é membro de algum tenant ativo.
 *
 * @throws {AuthenticationError}
 * @throws {TenantAccessError}
 */
export async function requireTenantMember(): Promise<TenantContext> {
  const session = await requireAuthenticatedUser();

  if (!session.tenantId || !session.tenantRole) {
    throw new TenantAccessError('Você não está vinculado a nenhum estabelecimento.');
  }

  return session as TenantContext;
}

export async function requirePermission(permission: Permission): Promise<TenantContext> {
  const session = await requireTenantMember();
  if (!hasTenantPermission(session, permission)) {
    throw new AuthorizationError('Seu perfil não possui permissão para esta ação.');
  }
  return session;
}

/**
 * Verifica se o usuário tem o role mínimo no tenant.
 *
 * @throws {AuthenticationError}
 * @throws {TenantAccessError}
 * @throws {AuthorizationError}
 */
export async function requireTenantRole(minimumRole: TenantRole): Promise<TenantContext> {
  const session = await requireTenantMember();

  if (!isTenantRoleAtLeast(session.tenantRole, minimumRole)) {
    throw new AuthorizationError('Seu perfil não possui permissão para esta ação.');
  }

  return session;
}

/**
 * Verifica se o usuário tem acesso a uma loja específica.
 * Por enquanto, verifica se pertence ao tenant da loja.
 * Futuramente pode ter lógica mais granular.
 *
 * @throws {AuthenticationError}
 * @throws {TenantAccessError}
 */
export async function requireStoreAccess(storeId: string): Promise<TenantContext> {
  const session = await requireTenantMember();

  const store = await storeRepo.findStoreScopeById(storeId, session.tenantId);
  if (!store) {
    throw new TenantAccessError('A loja não pertence ao tenant autenticado.');
  }

  return session;
}

/**
 * Autoriza uma loja explicitamente selecionada dentro do tenant da sessão.
 * O storeId recebido pela URL, formulário ou cookie nunca é prova de acesso.
 */
export async function requireTenantStoreAccess(
  storeId: string,
  permission?: Permission,
): Promise<TenantStoreContext> {
  const session = permission ? await requirePermission(permission) : await requireTenantMember();

  if (!storeId) {
    throw new TenantAccessError('Selecione uma loja para continuar.');
  }

  const store = await storeRepo.findStoreScopeById(storeId, session.tenantId);
  if (!store) {
    throw new TenantAccessError('A loja não pertence ao estabelecimento autenticado.');
  }

  return { session, store };
}

/**
 * Recupera o contexto do tenant atual (sem lançar erro se não existir).
 */
export async function getCurrentTenantContext(): Promise<TenantContext | null> {
  const session = await validateCurrentSession();

  if (!session || !session.tenantId || !session.tenantRole) {
    return null;
  }

  return session as TenantContext;
}
