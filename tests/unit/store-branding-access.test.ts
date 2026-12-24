import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  validateCurrentSession: vi.fn(),
  findStoreScopeById: vi.fn(),
}));

vi.mock('@/server/services/auth.service', () => ({
  validateCurrentSession: mocks.validateCurrentSession,
}));
vi.mock('@/server/repositories/store.repository', () => ({
  findStoreScopeById: mocks.findStoreScopeById,
}));

import { requireStoreBrandingAccess } from '@/server/auth';
import { AuthorizationError, TenantAccessError } from '@/server/errors';

const TENANT = 'tenant-1';
const STORE = 'store-1';

function session(overrides: Record<string, unknown> = {}) {
  return {
    userId: 'user-1',
    authUserId: 'auth-1',
    email: 'dono@loja.test',
    name: 'Dono',
    platformRole: 'USER',
    tenantRole: 'OWNER',
    permissionOverrides: {},
    tenantId: TENANT,
    storeId: STORE,
    ...overrides,
  };
}

describe('requireStoreBrandingAccess', () => {
  beforeEach(() => {
    mocks.validateCurrentSession.mockReset();
    mocks.findStoreScopeById.mockReset();
    mocks.findStoreScopeById.mockImplementation(async (storeId: string, tenantId: string) =>
      storeId === STORE && tenantId === TENANT
        ? { id: STORE, tenantId: TENANT, slug: 'loja' }
        : null,
    );
  });

  it('libera o proprietário para editar a identidade visual da própria loja', async () => {
    mocks.validateCurrentSession.mockResolvedValue(session());

    await expect(requireStoreBrandingAccess(TENANT, STORE)).resolves.toMatchObject({
      tenantId: TENANT,
      storeId: STORE,
      session: { userId: 'user-1' },
    });
  });

  it.each(['MANAGER', 'ATTENDANT'])('bloqueia o papel %s', async (tenantRole) => {
    mocks.validateCurrentSession.mockResolvedValue(session({ tenantRole }));

    await expect(requireStoreBrandingAccess(TENANT, STORE)).rejects.toBeInstanceOf(
      AuthorizationError,
    );
  });

  it('não deixa um proprietário editar a loja de outro estabelecimento pela URL', async () => {
    mocks.validateCurrentSession.mockResolvedValue(session());

    await expect(requireStoreBrandingAccess('outro-tenant', STORE)).rejects.toBeInstanceOf(
      TenantAccessError,
    );
  });

  it('mantém o acesso do super admin a qualquer loja', async () => {
    mocks.validateCurrentSession.mockResolvedValue(
      session({ platformRole: 'SUPER_ADMIN', tenantRole: null, tenantId: null }),
    );

    await expect(requireStoreBrandingAccess(TENANT, STORE)).resolves.toMatchObject({
      tenantId: TENANT,
      storeId: STORE,
    });
  });
});
