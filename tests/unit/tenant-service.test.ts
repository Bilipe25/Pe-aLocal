import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthorizationError } from '@/server/errors';
import {
  addTenantMember,
  createStoreForTenant,
  createTenantWithOwner,
} from '@/server/services/tenant.service';

const mocks = vi.hoisted(() => ({
  requireSuperAdmin: vi.fn(),
  createAuthUser: vi.fn(),
  deleteAuthUser: vi.fn(),
  userFindUnique: vi.fn(),
  storeFindUnique: vi.fn(),
  redirectFindUnique: vi.fn(),
  tenantFindUnique: vi.fn(),
  tenantCreate: vi.fn(),
  userCreate: vi.fn(),
  memberCreate: vi.fn(),
  memberUpdateMany: vi.fn(),
  queryRaw: vi.fn(),
  storeCreate: vi.fn(),
  settingsCreate: vi.fn(),
  entitlementCreate: vi.fn(),
  auditCreate: vi.fn(),
  subscriptionCreate: vi.fn(),
  billingEventCreate: vi.fn(),
}));

vi.mock('@/server/auth', () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    auth: { admin: { createUser: mocks.createAuthUser, deleteUser: mocks.deleteAuthUser } },
  }),
}));
vi.mock('@/server/database/client', () => {
  const client = {
    user: { findUnique: mocks.userFindUnique, create: mocks.userCreate },
    store: { findUnique: mocks.storeFindUnique, create: mocks.storeCreate },
    storeSlugRedirect: { findUnique: mocks.redirectFindUnique },
    tenant: { findUnique: mocks.tenantFindUnique, create: mocks.tenantCreate },
    tenantMember: { create: mocks.memberCreate, updateMany: mocks.memberUpdateMany },
    storeSettings: { create: mocks.settingsCreate },
    storeEntitlement: { create: mocks.entitlementCreate },
    auditLog: { create: mocks.auditCreate },
    storeSubscription: { create: mocks.subscriptionCreate },
    storeBillingEvent: { create: mocks.billingEventCreate },
    platformBillingSettings: {
      findUniqueOrThrow: async () => ({ trialDays: 30, firstInvoiceDays: 3 }),
    },
    platformPlan: { findFirst: async () => ({ id: 'monthly' }) },
    $queryRaw: mocks.queryRaw,
  };
  return {
    getDb: () => ({
      ...client,
      $transaction: (callback: (tx: typeof client) => unknown) => callback(client),
    }),
  };
});

const validTenant = {
  tenantName: 'Burger do Zé',
  ownerName: 'José Silva',
  ownerEmail: '  Jose@Exemplo.com ',
  ownerPassword: 'SenhaInicial123',
  storeName: 'Burger do Zé Centro',
  storeSlug: 'burger-do-ze-centro',
  billingSituation: 'TRIAL',
};

function uniqueViolation(target: string[]) {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target },
  });
}

function auditEntities() {
  return mocks.auditCreate.mock.calls.map(([arg]) => arg.data.entity);
}

describe('cadastro administrativo de estabelecimentos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSuperAdmin.mockResolvedValue({ userId: 'admin-1' });
    mocks.createAuthUser.mockResolvedValue({ data: { user: { id: 'auth-1' } }, error: null });
    mocks.deleteAuthUser.mockResolvedValue({ data: {}, error: null });
    mocks.userFindUnique.mockResolvedValue(null);
    mocks.storeFindUnique.mockResolvedValue(null);
    mocks.redirectFindUnique.mockResolvedValue(null);
    mocks.tenantFindUnique.mockResolvedValue({ id: 'tenant-1' });
    mocks.tenantCreate.mockResolvedValue({ id: 'tenant-1', name: 'Burger do Zé' });
    mocks.userCreate.mockResolvedValue({ id: 'user-1' });
    mocks.memberCreate.mockResolvedValue({ id: 'member-1' });
    mocks.storeCreate.mockResolvedValue({
      id: 'store-1',
      name: 'Burger do Zé Centro',
      slug: 'burger-do-ze-centro',
    });
    mocks.auditCreate.mockResolvedValue({ id: 'audit' });
  });

  it('exige administrador da plataforma antes de qualquer gravação', async () => {
    mocks.requireSuperAdmin.mockRejectedValue(new AuthorizationError('restrito'));

    await expect(createTenantWithOwner(validTenant)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(
      createStoreForTenant('tenant-1', { name: 'Loja', slug: 'loja', billingSituation: 'TRIAL' }),
    ).rejects.toThrow();
    await expect(
      addTenantMember('tenant-1', { name: 'Ana', email: 'ana@x.com', role: 'MANAGER' }),
    ).rejects.toThrow();
    expect(mocks.createAuthUser).not.toHaveBeenCalled();
    expect(mocks.tenantCreate).not.toHaveBeenCalled();
  });

  it('cria estabelecimento ativo, proprietário confirmado e loja fechada com auditoria', async () => {
    const result = await createTenantWithOwner(validTenant);

    expect(result).toEqual({ tenantId: 'tenant-1', ownerUserId: 'user-1', storeId: 'store-1' });
    expect(mocks.createAuthUser).toHaveBeenCalledWith({
      email: 'jose@exemplo.com',
      password: 'SenhaInicial123',
      email_confirm: true,
      user_metadata: { name: 'José Silva' },
    });
    expect(mocks.tenantCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'ACTIVE' }) }),
    );
    expect(mocks.userCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          authUserId: 'auth-1',
          email: 'jose@exemplo.com',
          emailVerified: true,
        }),
      }),
    );
    expect(mocks.memberCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { tenantId: 'tenant-1', userId: 'user-1', role: 'OWNER' },
      }),
    );
    expect(mocks.storeCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ slug: 'burger-do-ze-centro', status: 'CLOSED' }),
      }),
    );
    expect(mocks.settingsCreate).toHaveBeenCalledWith({ data: { storeId: 'store-1' } });
    expect(mocks.entitlementCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: 'tenant-1', storeId: 'store-1' }),
      }),
    );
    expect(auditEntities()).toEqual(['Tenant', 'TenantMember', 'Store']);
    expect(JSON.stringify(mocks.auditCreate.mock.calls)).not.toContain('SenhaInicial123');
    expect(mocks.deleteAuthUser).not.toHaveBeenCalled();
  });

  it('recusa dados inválidos sem criar conta de acesso', async () => {
    await expect(
      createTenantWithOwner({ ...validTenant, storeSlug: 'dashboard', ownerPassword: '123' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: expect.arrayContaining([
        expect.objectContaining({ field: 'storeSlug' }),
        expect.objectContaining({ field: 'ownerPassword' }),
      ]),
    });
    expect(mocks.createAuthUser).not.toHaveBeenCalled();
  });

  it('recusa e-mail já cadastrado e endereço usado por redirecionamento antigo', async () => {
    mocks.userFindUnique.mockResolvedValueOnce({ id: 'user-x' });
    await expect(createTenantWithOwner(validTenant)).rejects.toMatchObject({ code: 'CONFLICT' });

    mocks.redirectFindUnique.mockResolvedValueOnce({ id: 'redirect-1' });
    await expect(createTenantWithOwner(validTenant)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('endereço de loja'),
    });
    expect(mocks.createAuthUser).not.toHaveBeenCalled();
  });

  it('remove a conta de acesso quando a transação falha e traduz o conflito de endereço', async () => {
    mocks.storeCreate.mockRejectedValueOnce(uniqueViolation(['slug']));

    await expect(createTenantWithOwner(validTenant)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('endereço de loja'),
    });
    expect(mocks.deleteAuthUser).toHaveBeenCalledWith('auth-1');
  });

  it('traduz e-mail já existente no Supabase em conflito', async () => {
    mocks.createAuthUser.mockResolvedValueOnce({
      data: { user: null },
      error: { code: 'email_exists', message: 'exists' },
    });

    await expect(createTenantWithOwner(validTenant)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(mocks.tenantCreate).not.toHaveBeenCalled();
  });

  it('cria loja adicional somente para estabelecimento existente', async () => {
    mocks.tenantFindUnique.mockResolvedValueOnce(null);
    await expect(
      createStoreForTenant('tenant-404', {
        name: 'Filial',
        slug: 'filial',
        billingSituation: 'EXEMPT',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      createStoreForTenant('tenant-1', {
        name: 'Filial Norte',
        slug: 'Filial-Norte',
        billingSituation: 'EXEMPT',
      }),
    ).resolves.toEqual({ storeId: 'store-1' });
    expect(mocks.storeCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: 'tenant-1', slug: 'filial-norte' }),
      }),
    );
    expect(auditEntities()).toEqual(['Store']);
    expect(mocks.subscriptionCreate.mock.calls[0]![0].data).toMatchObject({
      storeId: 'store-1',
      billingSituation: 'EXEMPT',
    });
  });
});

describe('acessos da equipe', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSuperAdmin.mockResolvedValue({ userId: 'admin-1' });
    mocks.createAuthUser.mockResolvedValue({ data: { user: { id: 'auth-2' } }, error: null });
    mocks.tenantFindUnique.mockResolvedValue({ id: 'tenant-1' });
    mocks.userFindUnique.mockResolvedValue(null);
    mocks.userCreate.mockResolvedValue({ id: 'user-2' });
    mocks.memberCreate.mockResolvedValue({ id: 'member-2' });
    mocks.auditCreate.mockResolvedValue({ id: 'audit' });
  });

  it('cria conta nova com senha inicial e vínculo auditado', async () => {
    await expect(
      addTenantMember('tenant-1', {
        name: 'Ana Gerente',
        email: 'ANA@exemplo.com',
        role: 'MANAGER',
        password: 'SenhaDaAna123',
      }),
    ).resolves.toEqual({ userId: 'user-2', createdAccount: true });

    expect(mocks.createAuthUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'ana@exemplo.com', email_confirm: true }),
    );
    expect(mocks.memberCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { tenantId: 'tenant-1', userId: 'user-2', role: 'MANAGER' },
      }),
    );
    expect(mocks.auditCreate.mock.calls[0]?.[0].data).toMatchObject({
      entity: 'TenantMember',
      metadata: { memberUserId: 'user-2', role: 'MANAGER', createdAccount: true },
    });
  });

  it('exige senha inicial somente quando a conta ainda não existe', async () => {
    await expect(
      addTenantMember('tenant-1', { name: 'Ana', email: 'ana@exemplo.com', role: 'ATTENDANT' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [expect.objectContaining({ field: 'password' })],
    });
    expect(mocks.createAuthUser).not.toHaveBeenCalled();

    mocks.userFindUnique.mockResolvedValueOnce({
      id: 'user-9',
      platformRole: 'USER',
      tenantMembers: [],
    });
    await expect(
      addTenantMember('tenant-1', { name: 'Ana', email: 'ana@exemplo.com', role: 'ATTENDANT' }),
    ).resolves.toEqual({ userId: 'user-9', createdAccount: false });
    expect(mocks.createAuthUser).not.toHaveBeenCalled();
  });

  it('não vincula conta que já pertence a outro estabelecimento ou à administração', async () => {
    mocks.userFindUnique.mockResolvedValueOnce({
      id: 'user-9',
      platformRole: 'USER',
      tenantMembers: [{ tenantId: 'tenant-outro' }],
    });
    await expect(
      addTenantMember('tenant-1', { name: 'Ana', email: 'ana@exemplo.com', role: 'MANAGER' }),
    ).rejects.toMatchObject({ message: expect.stringContaining('outro estabelecimento') });

    mocks.userFindUnique.mockResolvedValueOnce({
      id: 'user-9',
      platformRole: 'USER',
      tenantMembers: [{ tenantId: 'tenant-1' }],
    });
    await expect(
      addTenantMember('tenant-1', { name: 'Ana', email: 'ana@exemplo.com', role: 'MANAGER' }),
    ).rejects.toMatchObject({ message: expect.stringContaining('já tem acesso') });

    mocks.userFindUnique.mockResolvedValueOnce({
      id: 'admin-9',
      platformRole: 'SUPER_ADMIN',
      tenantMembers: [],
    });
    await expect(
      addTenantMember('tenant-1', { name: 'Ana', email: 'adm@exemplo.com', role: 'OWNER' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(mocks.memberCreate).not.toHaveBeenCalled();
  });

  it('traz de volta quem foi removido, com o papel novo e sem ajustes antigos', async () => {
    const removedUser = {
      id: 'user-9',
      platformRole: 'USER',
      tenantMembers: [
        { id: 'member-9', tenantId: 'tenant-1', removedAt: new Date() },
        { id: 'member-8', tenantId: 'tenant-outro', removedAt: new Date() },
      ],
    };
    const input = { name: 'Ana', email: 'ana@exemplo.com', role: 'ATTENDANT' };
    mocks.userFindUnique.mockResolvedValueOnce(removedUser);
    mocks.memberUpdateMany.mockResolvedValueOnce({ count: 1 });

    await expect(addTenantMember('tenant-1', input)).resolves.toEqual({
      userId: 'user-9',
      createdAccount: false,
    });
    expect(mocks.memberCreate).not.toHaveBeenCalled();
    expect(mocks.memberUpdateMany).toHaveBeenCalledWith({
      where: { id: 'member-9', tenantId: 'tenant-1', removedAt: { not: null } },
      data: expect.objectContaining({
        role: 'ATTENDANT',
        isActive: true,
        removedAt: null,
        canCancelOrders: null,
      }),
    });

    mocks.userFindUnique.mockResolvedValueOnce(removedUser);
    mocks.memberUpdateMany.mockResolvedValueOnce({ count: 0 });
    await expect(addTenantMember('tenant-1', input)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('remove a conta nova se o vínculo não puder ser gravado', async () => {
    mocks.memberCreate.mockRejectedValueOnce(new Error('db down'));

    await expect(
      addTenantMember('tenant-1', {
        name: 'Ana',
        email: 'ana@exemplo.com',
        role: 'MANAGER',
        password: 'SenhaDaAna123',
      }),
    ).rejects.toThrow('db down');
    expect(mocks.deleteAuthUser).toHaveBeenCalledWith('auth-2');
  });
});
