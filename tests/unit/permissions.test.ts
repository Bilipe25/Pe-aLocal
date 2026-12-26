import { describe, expect, it } from 'vitest';
import {
  hasPlatformPermission,
  hasTenantPermission,
  isSuperAdmin,
  isTenantRoleAtLeast,
  Permission,
  PlatformRole,
  TenantRole,
  defaultTenantAccess,
} from '@/server/permissions';
import { getOrderCapabilities } from '@/features/orders/capabilities';

describe('Permissions', () => {
  it('separa permissões de plataforma das permissões de tenant', () => {
    expect(hasPlatformPermission(PlatformRole.SUPER_ADMIN, Permission.VIEW_TENANTS)).toBe(true);
    expect(hasPlatformPermission(PlatformRole.USER, Permission.VIEW_TENANTS)).toBe(false);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.OWNER), Permission.MANAGE_CATALOG),
    ).toBe(true);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.OWNER), Permission.VIEW_TENANTS),
    ).toBe(false);
  });

  it('não concede permissões de tenant ao SUPER_ADMIN', () => {
    expect(hasPlatformPermission(PlatformRole.SUPER_ADMIN, Permission.MANAGE_CATALOG)).toBe(false);
  });

  it('mantém a hierarquia dos papéis de tenant', () => {
    expect(isTenantRoleAtLeast(TenantRole.OWNER, TenantRole.MANAGER)).toBe(true);
    expect(isTenantRoleAtLeast(TenantRole.ATTENDANT, TenantRole.MANAGER)).toBe(false);
  });

  it('concede ao OWNER todas as configurações da loja', () => {
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.OWNER), Permission.EDIT_STORE_GENERAL),
    ).toBe(true);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.OWNER), Permission.EDIT_STORE_OPERATIONS),
    ).toBe(true);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.OWNER), Permission.EDIT_PAYMENT_SETTINGS),
    ).toBe(true);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.OWNER), Permission.CHANGE_STORE_STATUS),
    ).toBe(true);
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.OWNER),
        Permission.VIEW_STOREFRONT_DISPLAY,
      ),
    ).toBe(true);
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.OWNER),
        Permission.EDIT_STOREFRONT_DISPLAY,
      ),
    ).toBe(true);
  });

  it('mantém o MANAGER somente leitura em operações e sem acesso ao Pix', () => {
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.MANAGER),
        Permission.VIEW_STORE_OPERATIONS,
      ),
    ).toBe(true);
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.MANAGER),
        Permission.EDIT_STORE_OPERATIONS,
      ),
    ).toBe(false);
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.MANAGER),
        Permission.VIEW_PAYMENT_SETTINGS,
      ),
    ).toBe(false);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.MANAGER), Permission.EDIT_STORE_HOURS),
    ).toBe(true);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.MANAGER), Permission.CHANGE_STORE_STATUS),
    ).toBe(false);
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.MANAGER),
        Permission.VIEW_STOREFRONT_DISPLAY,
      ),
    ).toBe(true);
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.MANAGER),
        Permission.EDIT_STOREFRONT_DISPLAY,
      ),
    ).toBe(false);
  });

  it('limita ATTENDANT ao resumo e à leitura operacional necessária', () => {
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.ATTENDANT),
        Permission.VIEW_STORE_OVERVIEW,
      ),
    ).toBe(true);
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.ATTENDANT),
        Permission.VIEW_STORE_OPERATIONS,
      ),
    ).toBe(true);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.ATTENDANT), Permission.VIEW_STORE_GENERAL),
    ).toBe(false);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.ATTENDANT), Permission.VIEW_STORE_ADDRESS),
    ).toBe(false);
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.ATTENDANT),
        Permission.VIEW_PAYMENT_SETTINGS,
      ),
    ).toBe(false);
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.ATTENDANT),
        Permission.VIEW_STOREFRONT_DISPLAY,
      ),
    ).toBe(false);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.ATTENDANT), Permission.VIEW_DINING_TABLES),
    ).toBe(false);
    expect(
      hasTenantPermission(
        defaultTenantAccess(TenantRole.ATTENDANT),
        Permission.MANAGE_DINING_TABLES,
      ),
    ).toBe(false);
  });

  it('fechamento do dia: dono e gerente tudo; atendente só lança retirada ou entrada', () => {
    const allowed = (role: TenantRole) =>
      [
        Permission.CLOSE_STORE_DAY,
        Permission.SETTLE_COURIERS,
        Permission.REGISTER_CASH_MOVEMENT,
      ].map((permission) => hasTenantPermission(defaultTenantAccess(role), permission));
    expect(allowed(TenantRole.OWNER)).toEqual([true, true, true]);
    expect(allowed(TenantRole.MANAGER)).toEqual([true, true, true]);
    expect(allowed(TenantRole.ATTENDANT)).toEqual([false, false, true]);
    for (const role of [TenantRole.WAITER, TenantRole.KITCHEN, TenantRole.COURIER]) {
      expect(allowed(role)).toEqual([false, false, false]);
    }
  });

  it('reserva a gestão de mesas ao OWNER e MANAGER', () => {
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.OWNER), Permission.MANAGE_DINING_TABLES),
    ).toBe(true);
    expect(
      hasTenantPermission(defaultTenantAccess(TenantRole.MANAGER), Permission.MANAGE_DINING_TABLES),
    ).toBe(true);
  });

  it('reconhece somente o papel de plataforma SUPER_ADMIN', () => {
    expect(isSuperAdmin(PlatformRole.SUPER_ADMIN)).toBe(true);
    expect(isSuperAdmin(PlatformRole.USER)).toBe(false);
  });

  it('aplica a matriz operacional aprovada para pedidos', () => {
    const owner = getOrderCapabilities(defaultTenantAccess(TenantRole.OWNER));
    const manager = getOrderCapabilities(defaultTenantAccess(TenantRole.MANAGER));
    const attendant = getOrderCapabilities(defaultTenantAccess(TenantRole.ATTENDANT));

    expect(owner.canCancel).toBe(true);
    expect(manager.canCancel).toBe(true);
    expect(attendant.canCancel).toBe(false);

    expect(owner.canComplete).toBe(true);
    expect(manager.canComplete).toBe(true);
    expect(attendant.canComplete).toBe(true);

    expect(owner.canConfirmPayment).toBe(true);
    expect(manager.canConfirmPayment).toBe(true);
    expect(attendant.canConfirmPayment).toBe(true);
    expect(owner.canRefundPayment).toBe(true);
    expect(manager.canRefundPayment).toBe(true);
    expect(attendant.canRefundPayment).toBe(false);

    expect(attendant.canViewPaymentDetails).toBe(false);
    expect(attendant.canViewCustomerContact).toBe(true);
  });
});
