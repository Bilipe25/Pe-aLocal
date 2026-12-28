import { describe, expect, it } from 'vitest';

import {
  defaultTenantAccess,
  getTenantPermissions,
  hasTenantPermission,
  memberTenantAccess,
  Permission,
  tenantAccessScope,
  type PermissionOverrides,
  type TenantRole,
} from '@/server/permissions';

/** Permissões de cada papel antes dos ajustes por pessoa (commit 8ca0c80). */
const BEFORE: Record<'OWNER' | 'MANAGER' | 'ATTENDANT', Permission[]> = {
  OWNER: [
    'VIEW_STORE_OVERVIEW',
    'VIEW_STORE_GENERAL',
    'EDIT_STORE_GENERAL',
    'VIEW_STORE_ADDRESS',
    'EDIT_STORE_ADDRESS',
    'VIEW_STORE_HOURS',
    'EDIT_STORE_HOURS',
    'VIEW_STORE_OPERATIONS',
    'EDIT_STORE_OPERATIONS',
    'VIEW_STOREFRONT_DISPLAY',
    'EDIT_STOREFRONT_DISPLAY',
    'VIEW_PAYMENT_SETTINGS',
    'EDIT_PAYMENT_SETTINGS',
    'CHANGE_STORE_STATUS',
    'EDIT_TENANT_INFO',
    'MANAGE_TEAM',
    'VIEW_CATALOG',
    'MANAGE_CATALOG',
    'MANAGE_PRODUCT_AVAILABILITY',
    'MANAGE_PRODUCT_PRICING',
    'MANAGE_PRODUCT_IMAGES',
    'REORDER_CATALOG',
    'ARCHIVE_CATALOG_ITEMS',
    'VIEW_ORDERS',
    'MANAGE_ORDERS',
    'ACCEPT_ORDERS',
    'UPDATE_ORDER_STATUS',
    'VIEW_ORDER_DETAILS',
    'MANAGE_ORDER_PRINTING',
    'CANCEL_ORDERS',
    'COMPLETE_ORDERS',
    'VIEW_CUSTOMER_CONTACT',
    'VIEW_ORDER_PAYMENT_DETAILS',
    'VIEW_ORDER_HISTORY',
    'ADD_INTERNAL_ORDER_NOTE',
    'CONFIRM_PAYMENT',
    'CONFIRM_MANUAL_PAYMENT',
    'REFUND_PAYMENT',
    'MANAGE_DELIVERY',
    'CONFIGURE_DELIVERY_ZONES',
    'VIEW_DINING_TABLES',
    'MANAGE_DINING_TABLES',
    'VIEW_DINING_ROOM',
    'OPERATE_DINING_ROOM',
    'OPERATE_POS',
    'MANAGE_POS_SHORTCUTS',
    'MANAGE_POS_TERMINALS',
    'APPLY_POS_MANUAL_DISCOUNT',
    'VIEW_COUPONS',
    'MANAGE_COUPONS',
    'VIEW_OFFERS',
    'MANAGE_OFFERS',
    'VIEW_REPORTS',
    'VIEW_BASIC_REPORTS',
  ],
  MANAGER: [
    'VIEW_STORE_OVERVIEW',
    'VIEW_STORE_GENERAL',
    'VIEW_STORE_ADDRESS',
    'VIEW_STORE_HOURS',
    'EDIT_STORE_HOURS',
    'VIEW_STORE_OPERATIONS',
    'VIEW_STOREFRONT_DISPLAY',
    'VIEW_CATALOG',
    'MANAGE_CATALOG',
    'MANAGE_PRODUCT_AVAILABILITY',
    'MANAGE_PRODUCT_PRICING',
    'MANAGE_PRODUCT_IMAGES',
    'REORDER_CATALOG',
    'ARCHIVE_CATALOG_ITEMS',
    'VIEW_ORDERS',
    'MANAGE_ORDERS',
    'ACCEPT_ORDERS',
    'UPDATE_ORDER_STATUS',
    'VIEW_ORDER_DETAILS',
    'MANAGE_ORDER_PRINTING',
    'CANCEL_ORDERS',
    'COMPLETE_ORDERS',
    'VIEW_CUSTOMER_CONTACT',
    'VIEW_ORDER_PAYMENT_DETAILS',
    'VIEW_ORDER_HISTORY',
    'ADD_INTERNAL_ORDER_NOTE',
    'CONFIRM_MANUAL_PAYMENT',
    'REFUND_PAYMENT',
    'CONFIGURE_DELIVERY_ZONES',
    'VIEW_DINING_TABLES',
    'MANAGE_DINING_TABLES',
    'VIEW_DINING_ROOM',
    'OPERATE_DINING_ROOM',
    'OPERATE_POS',
    'MANAGE_POS_SHORTCUTS',
    'MANAGE_POS_TERMINALS',
    'APPLY_POS_MANUAL_DISCOUNT',
    'VIEW_COUPONS',
    'MANAGE_COUPONS',
    'VIEW_OFFERS',
    'MANAGE_OFFERS',
    'VIEW_BASIC_REPORTS',
  ],
  ATTENDANT: [
    'VIEW_STORE_OVERVIEW',
    'VIEW_STORE_OPERATIONS',
    'VIEW_CATALOG',
    'MANAGE_PRODUCT_AVAILABILITY',
    'VIEW_ORDERS',
    'ACCEPT_ORDERS',
    'UPDATE_ORDER_STATUS',
    'VIEW_ORDER_DETAILS',
    'COMPLETE_ORDERS',
    'VIEW_CUSTOMER_CONTACT',
    'VIEW_ORDER_HISTORY',
    'ADD_INTERNAL_ORDER_NOTE',
    'CONFIRM_MANUAL_PAYMENT',
    'VIEW_DINING_ROOM',
    'OPERATE_DINING_ROOM',
    'OPERATE_POS',
  ],
};

/** Criadas para telas que antes conferiam o nome do papel; o acesso é o mesmo. */
const NAMED_LATER: Permission[] = ['VIEW_LOYALTY', 'VIEW_STORE_PLAN', 'VIEW_CUSTOMERS'];

/** A tela da cozinha pedia ver e mudar pedidos; quem tinha as duas ganha só este nome. */
const KITCHEN_SCREEN: Permission = 'OPERATE_KITCHEN';

/** "Acabou hoje": nasceu para dono, gerente, atendente e cozinha. */
const OUT_TODAY: Permission = 'MARK_OPTIONS_OUT_TODAY';

/** "Mais tempo": as mesmas pessoas. */
const MORE_TIME: Permission = 'ADD_PREP_TIME';

/** "Fechamento do dia": dono e gerente fecham e acertam; o atendente só lança no caixa. */
const CASH_MOVEMENT: Permission = 'REGISTER_CASH_MOVEMENT';
const DAY_CLOSING: Permission[] = ['CLOSE_STORE_DAY', 'SETTLE_COURIERS'];

/** "WhatsApp da loja": dono e gerente. */
const WHATSAPP_TEXTS: Permission = 'MANAGE_STORE_WHATSAPP';

const NO_OVERRIDES = {
  canManageOrders: null,
  canUsePos: null,
  canCancelOrders: null,
  canManageCatalog: null,
  canViewReports: null,
};

const access = (tenantRole: TenantRole, permissionOverrides: PermissionOverrides = {}) => ({
  tenantRole,
  permissionOverrides,
});
const can = (role: TenantRole, overrides: PermissionOverrides, permission: Permission) =>
  hasTenantPermission(access(role, overrides), permission);

describe('quem já tem acesso não ganha nem perde permissão', () => {
  it.each(['OWNER', 'MANAGER', 'ATTENDANT'] as const)('%s sem ajustes', (role) => {
    const expected = [
      ...BEFORE[role],
      ...(role === 'ATTENDANT' ? [] : [...NAMED_LATER, ...DAY_CLOSING, WHATSAPP_TEXTS]),
      KITCHEN_SCREEN,
      OUT_TODAY,
      MORE_TIME,
      CASH_MOVEMENT,
    ];
    expect(getTenantPermissions(memberTenantAccess({ role, ...NO_OVERRIDES })).sort()).toEqual(
      [...expected].sort(),
    );
    expect(getTenantPermissions(defaultTenantAccess(role)).sort()).toEqual([...expected].sort());
  });

  it('sem o PDV, o gerente ainda lança no caixa e o atendente não', () => {
    expect(can('MANAGER', { pos: false }, CASH_MOVEMENT)).toBe(true);
    expect(can('ATTENDANT', { pos: false }, CASH_MOVEMENT)).toBe(false);
  });

  it('a tela da cozinha acompanha ver e mudar pedidos em todos os ajustes', () => {
    for (const role of ['OWNER', 'MANAGER', 'ATTENDANT'] as const) {
      for (const orders of [true, false, null]) {
        const before =
          can(role, { orders }, 'VIEW_ORDERS') && can(role, { orders }, 'UPDATE_ORDER_STATUS');
        expect(can(role, { orders }, KITCHEN_SCREEN)).toBe(before);
      }
    }
  });
});

describe('Cozinha e Entregador', () => {
  const everything = { orders: true, pos: true, cancelOrders: true, catalog: true, reports: true };

  it('garçom e entregador não marcam adicional em falta nem mudam o prazo', () => {
    for (const permission of [OUT_TODAY, MORE_TIME]) {
      expect(can('WAITER', everything, permission)).toBe(false);
      expect(can('COURIER', everything, permission)).toBe(false);
    }
  });

  it('têm só a própria tela, mesmo com todos os ajustes ligados', () => {
    for (const overrides of [{}, everything]) {
      expect(getTenantPermissions(access('KITCHEN', overrides))).toEqual([
        'OPERATE_KITCHEN',
        'MARK_OPTIONS_OUT_TODAY',
        'ADD_PREP_TIME',
      ]);
      expect(getTenantPermissions(access('COURIER', overrides))).toEqual(['DELIVER_ORDERS']);
    }
  });

  it('ninguém mais usa a tela de entregas', () => {
    for (const role of ['OWNER', 'MANAGER', 'ATTENDANT', 'KITCHEN'] as const) {
      expect(can(role, role === 'OWNER' ? {} : everything, 'DELIVER_ORDERS')).toBe(false);
    }
  });
});

describe('ajustes por pessoa', () => {
  const all = (value: boolean): PermissionOverrides => ({
    orders: value,
    pos: value,
    cancelOrders: value,
    catalog: value,
    reports: value,
  });

  it('nenhum ajuste reduz o acesso do dono', () => {
    expect(getTenantPermissions(access('OWNER', all(false)))).toEqual(
      getTenantPermissions(access('OWNER')),
    );
  });

  it.each(['MANAGER', 'ATTENDANT', 'WAITER', 'KITCHEN', 'COURIER'] as const)(
    'com tudo ligado, %s não alcança equipe, pagamentos nem dados da loja',
    (role) => {
      const gained = getTenantPermissions(access(role, all(true))).filter(
        (permission) => !hasTenantPermission(access(role), permission),
      );
      for (const permission of [
        'MANAGE_TEAM',
        'EDIT_TENANT_INFO',
        'EDIT_PAYMENT_SETTINGS',
        'VIEW_PAYMENT_SETTINGS',
        'EDIT_STORE_GENERAL',
        'CHANGE_STORE_STATUS',
        'REFUND_PAYMENT',
        'VIEW_ORDER_PAYMENT_DETAILS',
        'MANAGE_COUPONS',
        'MANAGE_OFFERS',
        'VIEW_CUSTOMERS',
        'VIEW_STORE_PLAN',
      ] as Permission[]) {
        expect(gained).not.toContain(permission);
      }
    },
  );

  it('sem pedidos, o PDV continua vendendo e o resto dos pedidos fecha', () => {
    const off = { orders: false };
    for (const permission of [
      'VIEW_ORDERS',
      'VIEW_ORDER_DETAILS',
      'UPDATE_ORDER_STATUS',
      'VIEW_DINING_ROOM',
    ] as Permission[]) {
      expect(can('ATTENDANT', off, permission)).toBe(false);
    }
    expect(can('ATTENDANT', off, 'OPERATE_POS')).toBe(true);
    expect(can('ATTENDANT', off, 'CONFIRM_MANUAL_PAYMENT')).toBe(true);
    expect(can('ATTENDANT', { orders: false, pos: false }, 'CONFIRM_MANUAL_PAYMENT')).toBe(false);
    expect(can('ATTENDANT', { orders: false, pos: false }, 'VIEW_CUSTOMER_CONTACT')).toBe(false);
  });

  it('sem pedidos, ninguém cancela nem estorna, mesmo com o cancelamento ligado', () => {
    const overrides = { orders: false, cancelOrders: true };
    expect(can('MANAGER', overrides, 'CANCEL_ORDERS')).toBe(false);
    expect(can('MANAGER', overrides, 'REFUND_PAYMENT')).toBe(false);
  });

  it('tirar o PDV não tira os pedidos', () => {
    expect(can('ATTENDANT', { pos: false }, 'OPERATE_POS')).toBe(false);
    expect(can('ATTENDANT', { pos: false }, 'CONFIRM_MANUAL_PAYMENT')).toBe(true);
    expect(can('ATTENDANT', { pos: false }, 'VIEW_CUSTOMER_CONTACT')).toBe(true);
  });

  it('cancelar pedidos não inclui devolver o Pix', () => {
    expect(can('ATTENDANT', { cancelOrders: true }, 'CANCEL_ORDERS')).toBe(true);
    expect(can('ATTENDANT', { cancelOrders: true }, 'REFUND_PAYMENT')).toBe(false);
  });

  it('cardápio e relatórios ligam e desligam', () => {
    expect(can('ATTENDANT', { catalog: true }, 'MANAGE_PRODUCT_PRICING')).toBe(true);
    expect(can('MANAGER', { catalog: false }, 'MANAGE_CATALOG')).toBe(false);
    expect(can('MANAGER', { catalog: false }, 'MANAGE_PRODUCT_AVAILABILITY')).toBe(true);
    expect(can('ATTENDANT', { reports: true }, 'VIEW_REPORTS')).toBe(true);
    expect(can('MANAGER', {}, 'VIEW_REPORTS')).toBe(false);
    expect(can('MANAGER', { reports: false }, 'VIEW_BASIC_REPORTS')).toBe(false);
  });

  it('lê cada coluna do banco no ajuste certo', () => {
    const member = {
      role: 'ATTENDANT' as const,
      canManageOrders: false,
      canUsePos: true,
      canCancelOrders: null,
      canManageCatalog: true,
      canViewReports: false,
    };
    expect(memberTenantAccess(member)).toEqual({
      tenantRole: 'ATTENDANT',
      permissionOverrides: {
        orders: false,
        pos: true,
        cancelOrders: null,
        catalog: true,
        reports: false,
      },
    });
  });

  it('muda a chave do cache quando um ajuste muda', () => {
    expect(tenantAccessScope('u1', access('ATTENDANT'))).toBe('u1:ATTENDANT');
    expect(tenantAccessScope('u1', access('ATTENDANT', { orders: null }))).toBe('u1:ATTENDANT');
    expect(tenantAccessScope('u1', access('ATTENDANT', { orders: false, reports: true }))).toBe(
      'u1:ATTENDANT:orders=0:reports=1',
    );
  });
});
