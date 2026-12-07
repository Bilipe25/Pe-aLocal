import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthorizationError, BusinessRuleError, ConflictError } from '@/server/errors';
import {
  sendTenantMemberPasswordReset,
  setStoreActiveForTenant,
  updateTenantMemberAccess,
  updateTenantProfile,
} from '@/server/services/tenant.service';

const mocks = vi.hoisted(() => ({
  requireSuperAdmin: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  memberFindFirst: vi.fn(),
  memberCount: vi.fn(),
  memberUpdate: vi.fn(),
  storeFindFirst: vi.fn(),
  storeUpdate: vi.fn(),
  tenantFindUnique: vi.fn(),
  tenantUpdate: vi.fn(),
  queryRaw: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock('@/server/auth', () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ auth: { resetPasswordForEmail: mocks.resetPasswordForEmail } }),
}));
vi.mock('@/server/database/client', () => {
  const client = {
    tenantMember: {
      findFirst: mocks.memberFindFirst,
      count: mocks.memberCount,
      update: mocks.memberUpdate,
    },
    store: { findFirst: mocks.storeFindFirst, update: mocks.storeUpdate },
    tenant: { findUnique: mocks.tenantFindUnique, update: mocks.tenantUpdate },
    auditLog: { create: mocks.auditCreate },
    $queryRaw: mocks.queryRaw,
  };
  return {
    getDb: () => ({
      ...client,
      $transaction: (callback: (tx: typeof client) => unknown) => callback(client),
    }),
  };
});

describe('manutenção administrativa de estabelecimentos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSuperAdmin.mockResolvedValue({ userId: 'admin-1' });
    mocks.memberFindFirst.mockResolvedValue({
      id: 'member-1',
      role: 'OWNER',
      isActive: true,
      userId: 'user-1',
    });
    mocks.memberUpdate.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'member-1', ...data }),
    );
    mocks.memberCount.mockResolvedValue(1);
    mocks.storeFindFirst.mockResolvedValue({ id: 'store-1', slug: 'loja', isActive: true });
    mocks.storeUpdate.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'store-1', slug: 'loja', ...data }),
    );
    mocks.tenantFindUnique.mockResolvedValue({ id: 'tenant-1', name: 'Antigo', document: null });
    mocks.tenantUpdate.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'tenant-1', ...data }),
    );
    mocks.queryRaw.mockResolvedValue([]);
    mocks.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    mocks.auditCreate.mockResolvedValue({ id: 'audit-1' });
  });

  it('exige administrador da plataforma antes de alterar qualquer coisa', async () => {
    mocks.requireSuperAdmin.mockRejectedValue(new AuthorizationError('restrito'));

    await expect(
      updateTenantMemberAccess('tenant-1', 'member-1', { isActive: false }),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await expect(setStoreActiveForTenant('tenant-1', 'store-1', false)).rejects.toThrow();
    await expect(updateTenantProfile('tenant-1', { name: 'Novo' })).rejects.toThrow();
    expect(mocks.memberUpdate).not.toHaveBeenCalled();
    expect(mocks.storeUpdate).not.toHaveBeenCalled();
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });

  it('não deixa o estabelecimento sem proprietário ativo', async () => {
    mocks.memberCount.mockResolvedValue(0);

    await expect(
      updateTenantMemberAccess('tenant-1', 'member-1', { isActive: false }),
    ).rejects.toBeInstanceOf(BusinessRuleError);
    await expect(
      updateTenantMemberAccess('tenant-1', 'member-1', { role: 'MANAGER' }),
    ).rejects.toBeInstanceOf(BusinessRuleError);
    expect(mocks.memberUpdate).not.toHaveBeenCalled();
  });

  it('desativa um acesso quando há outro proprietário e registra na auditoria', async () => {
    await updateTenantMemberAccess('tenant-1', 'member-1', { isActive: false });

    expect(mocks.memberFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'member-1', tenantId: 'tenant-1' } }),
    );
    expect(mocks.memberUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { role: 'OWNER', isActive: false } }),
    );
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'STATUS_CHANGE',
        entity: 'TenantMember',
        metadata: expect.objectContaining({
          previous: { role: 'OWNER', isActive: true },
          next: { role: 'OWNER', isActive: false },
        }),
      }),
    });
  });

  it('troca o papel de quem não é proprietário sem contar proprietários', async () => {
    mocks.memberFindFirst.mockResolvedValue({
      id: 'member-1',
      role: 'ATTENDANT',
      isActive: true,
      userId: 'user-1',
    });

    await updateTenantMemberAccess('tenant-1', 'member-1', { role: 'MANAGER' });

    expect(mocks.memberCount).not.toHaveBeenCalled();
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'UPDATE' }),
    });
  });

  it('recusa papel inválido', async () => {
    await expect(
      updateTenantMemberAccess('tenant-1', 'member-1', { role: 'SUPER_ADMIN' }),
    ).rejects.toThrow('Revise os campos destacados.');
  });

  it('envia o link de nova senha só para acesso ativo', async () => {
    mocks.memberFindFirst.mockResolvedValue({
      id: 'member-1',
      isActive: true,
      user: { id: 'user-1', email: 'ana@exemplo.com', isActive: true },
    });

    await expect(
      sendTenantMemberPasswordReset('tenant-1', 'member-1', 'https://app.example'),
    ).resolves.toEqual({ email: 'ana@exemplo.com' });
    expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith('ana@exemplo.com', {
      redirectTo: 'https://app.example/auth/callback?next=/reset-password',
    });

    mocks.memberFindFirst.mockResolvedValue({
      id: 'member-1',
      isActive: false,
      user: { id: 'user-1', email: 'ana@exemplo.com', isActive: true },
    });
    await expect(
      sendTenantMemberPasswordReset('tenant-1', 'member-1', 'https://app.example'),
    ).rejects.toBeInstanceOf(BusinessRuleError);
    expect(mocks.resetPasswordForEmail).toHaveBeenCalledOnce();
  });

  it('desativa a loja dentro do estabelecimento e devolve o endereço para o cache', async () => {
    await expect(setStoreActiveForTenant('tenant-1', 'store-1', false)).resolves.toEqual({
      id: 'store-1',
      slug: 'loja',
      isActive: false,
    });
    expect(mocks.storeFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'store-1', tenantId: 'tenant-1' } }),
    );
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'STATUS_CHANGE',
        entity: 'Store',
        storeId: 'store-1',
      }),
    });
  });

  it('salva o CPF/CNPJ só com dígitos e recusa documento de outro estabelecimento', async () => {
    await updateTenantProfile('tenant-1', { name: '  Novo Nome ', document: '12.345.678/0001-90' });
    expect(mocks.tenantUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { name: 'Novo Nome', document: '12345678000190' } }),
    );

    mocks.queryRaw.mockResolvedValue([{ id: 'tenant-2' }]);
    await expect(
      updateTenantProfile('tenant-1', { name: 'Novo Nome', document: '12345678000190' }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});
