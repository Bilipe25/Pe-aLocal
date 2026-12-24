import { describe, expect, it } from 'vitest';

import {
  hasTenantPermission,
  Permission,
  TenantRole,
  defaultTenantAccess,
} from '@/server/permissions';

describe('permissões administrativas de cupons', () => {
  it('permite ao OWNER consultar e editar', () => {
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.OWNER), Permission.VIEW_COUPONS),
    ).toBe(true);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.OWNER), Permission.MANAGE_COUPONS),
    ).toBe(true);
  });

  it('permite ao MANAGER consultar e editar, como nas ofertas', () => {
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.MANAGER), Permission.VIEW_COUPONS),
    ).toBe(true);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.MANAGER), Permission.MANAGE_COUPONS),
    ).toBe(true);
  });

  it('não concede acesso ao ATTENDANT', () => {
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.ATTENDANT), Permission.VIEW_COUPONS),
    ).toBe(false);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.ATTENDANT), Permission.MANAGE_COUPONS),
    ).toBe(false);
  });
});
