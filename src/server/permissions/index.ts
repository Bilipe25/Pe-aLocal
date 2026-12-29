// =============================================================================
// Permissões e papéis — PedidoLocal
// =============================================================================
// Papéis de plataforma e de tenant são domínios de autorização independentes.
// =============================================================================

export const PlatformRole = {
  USER: 'USER',
  SUPER_ADMIN: 'SUPER_ADMIN',
} as const;

export type PlatformRole = (typeof PlatformRole)[keyof typeof PlatformRole];

export const TenantRole = {
  OWNER: 'OWNER',
  MANAGER: 'MANAGER',
  ATTENDANT: 'ATTENDANT',
  KITCHEN: 'KITCHEN',
  COURIER: 'COURIER',
  WAITER: 'WAITER',
} as const;

export type TenantRole = (typeof TenantRole)[keyof typeof TenantRole];

export const Permission = {
  VIEW_TENANTS: 'VIEW_TENANTS',
  ACTIVATE_TENANT: 'ACTIVATE_TENANT',
  SUSPEND_TENANT: 'SUSPEND_TENANT',
  VIEW_GLOBAL_METRICS: 'VIEW_GLOBAL_METRICS',
  ACCESS_SUPPORT_TOOLS: 'ACCESS_SUPPORT_TOOLS',
  VIEW_ADMIN_LOGS: 'VIEW_ADMIN_LOGS',
  VIEW_STORE_OVERVIEW: 'VIEW_STORE_OVERVIEW',
  VIEW_STORE_GENERAL: 'VIEW_STORE_GENERAL',
  EDIT_STORE_GENERAL: 'EDIT_STORE_GENERAL',
  VIEW_STORE_ADDRESS: 'VIEW_STORE_ADDRESS',
  EDIT_STORE_ADDRESS: 'EDIT_STORE_ADDRESS',
  VIEW_STORE_HOURS: 'VIEW_STORE_HOURS',
  EDIT_STORE_HOURS: 'EDIT_STORE_HOURS',
  VIEW_STORE_OPERATIONS: 'VIEW_STORE_OPERATIONS',
  EDIT_STORE_OPERATIONS: 'EDIT_STORE_OPERATIONS',
  VIEW_STOREFRONT_DISPLAY: 'VIEW_STOREFRONT_DISPLAY',
  EDIT_STOREFRONT_DISPLAY: 'EDIT_STOREFRONT_DISPLAY',
  VIEW_PAYMENT_SETTINGS: 'VIEW_PAYMENT_SETTINGS',
  EDIT_PAYMENT_SETTINGS: 'EDIT_PAYMENT_SETTINGS',
  CHANGE_STORE_STATUS: 'CHANGE_STORE_STATUS',
  EDIT_TENANT_INFO: 'EDIT_TENANT_INFO',
  MANAGE_TEAM: 'MANAGE_TEAM',
  VIEW_CATALOG: 'VIEW_CATALOG',
  MANAGE_CATALOG: 'MANAGE_CATALOG',
  MANAGE_PRODUCT_AVAILABILITY: 'MANAGE_PRODUCT_AVAILABILITY',
  /** "Acabou hoje": tira o adicional de venda até a próxima abertura. */
  MARK_OPTIONS_OUT_TODAY: 'MARK_OPTIONS_OUT_TODAY',
  /** "Mais tempo": soma minutos ao prazo por um período, sem mudar a configuração. */
  ADD_PREP_TIME: 'ADD_PREP_TIME',
  MANAGE_PRODUCT_PRICING: 'MANAGE_PRODUCT_PRICING',
  MANAGE_PRODUCT_IMAGES: 'MANAGE_PRODUCT_IMAGES',
  REORDER_CATALOG: 'REORDER_CATALOG',
  ARCHIVE_CATALOG_ITEMS: 'ARCHIVE_CATALOG_ITEMS',
  VIEW_ORDERS: 'VIEW_ORDERS',
  MANAGE_ORDERS: 'MANAGE_ORDERS',
  ACCEPT_ORDERS: 'ACCEPT_ORDERS',
  UPDATE_ORDER_STATUS: 'UPDATE_ORDER_STATUS',
  VIEW_ORDER_DETAILS: 'VIEW_ORDER_DETAILS',
  MANAGE_ORDER_PRINTING: 'MANAGE_ORDER_PRINTING',
  CANCEL_ORDERS: 'CANCEL_ORDERS',
  COMPLETE_ORDERS: 'COMPLETE_ORDERS',
  VIEW_CUSTOMER_CONTACT: 'VIEW_CUSTOMER_CONTACT',
  VIEW_ORDER_PAYMENT_DETAILS: 'VIEW_ORDER_PAYMENT_DETAILS',
  VIEW_ORDER_HISTORY: 'VIEW_ORDER_HISTORY',
  ADD_INTERNAL_ORDER_NOTE: 'ADD_INTERNAL_ORDER_NOTE',
  CONFIRM_PAYMENT: 'CONFIRM_PAYMENT',
  CONFIRM_MANUAL_PAYMENT: 'CONFIRM_MANUAL_PAYMENT',
  REFUND_PAYMENT: 'REFUND_PAYMENT',
  MANAGE_DELIVERY: 'MANAGE_DELIVERY',
  CONFIGURE_DELIVERY_ZONES: 'CONFIGURE_DELIVERY_ZONES',
  OPERATE_KITCHEN: 'OPERATE_KITCHEN',
  DELIVER_ORDERS: 'DELIVER_ORDERS',
  SERVE_TABLES: 'SERVE_TABLES',
  CANCEL_TABLE_ITEMS: 'CANCEL_TABLE_ITEMS',
  VIEW_DINING_TABLES: 'VIEW_DINING_TABLES',
  MANAGE_DINING_TABLES: 'MANAGE_DINING_TABLES',
  VIEW_DINING_ROOM: 'VIEW_DINING_ROOM',
  OPERATE_DINING_ROOM: 'OPERATE_DINING_ROOM',
  OPERATE_POS: 'OPERATE_POS',
  MANAGE_POS_SHORTCUTS: 'MANAGE_POS_SHORTCUTS',
  MANAGE_POS_TERMINALS: 'MANAGE_POS_TERMINALS',
  APPLY_POS_MANUAL_DISCOUNT: 'APPLY_POS_MANUAL_DISCOUNT',
  VIEW_COUPONS: 'VIEW_COUPONS',
  MANAGE_COUPONS: 'MANAGE_COUPONS',
  VIEW_OFFERS: 'VIEW_OFFERS',
  MANAGE_OFFERS: 'MANAGE_OFFERS',
  VIEW_REPORTS: 'VIEW_REPORTS',
  VIEW_BASIC_REPORTS: 'VIEW_BASIC_REPORTS',
  /** Ver e fazer o Fechamento do dia. */
  CLOSE_STORE_DAY: 'CLOSE_STORE_DAY',
  /** Lançar retirada ou entrada no caixa, sem ver o total vendido. */
  REGISTER_CASH_MOVEMENT: 'REGISTER_CASH_MOVEMENT',
  /** Acertar o turno dos entregadores, sem o resto da equipe. */
  SETTLE_COURIERS: 'SETTLE_COURIERS',
  VIEW_LOYALTY: 'VIEW_LOYALTY',
  VIEW_CUSTOMERS: 'VIEW_CUSTOMERS',
  VIEW_STORE_PLAN: 'VIEW_STORE_PLAN',
  /** Textos prontos para o WhatsApp Business: ver, editar e marcar como ativados. */
  MANAGE_STORE_WHATSAPP: 'MANAGE_STORE_WHATSAPP',
} as const;

export type Permission = (typeof Permission)[keyof typeof Permission];

const PLATFORM_PERMISSIONS: Record<PlatformRole, Set<Permission>> = {
  [PlatformRole.USER]: new Set(),
  [PlatformRole.SUPER_ADMIN]: new Set([
    Permission.VIEW_TENANTS,
    Permission.ACTIVATE_TENANT,
    Permission.SUSPEND_TENANT,
    Permission.VIEW_GLOBAL_METRICS,
    Permission.ACCESS_SUPPORT_TOOLS,
    Permission.VIEW_ADMIN_LOGS,
  ]),
};

const TENANT_PERMISSIONS: Record<TenantRole, Set<Permission>> = {
  [TenantRole.OWNER]: new Set([
    Permission.VIEW_STORE_OVERVIEW,
    Permission.VIEW_STORE_GENERAL,
    Permission.EDIT_STORE_GENERAL,
    Permission.VIEW_STORE_ADDRESS,
    Permission.EDIT_STORE_ADDRESS,
    Permission.VIEW_STORE_HOURS,
    Permission.EDIT_STORE_HOURS,
    Permission.VIEW_STORE_OPERATIONS,
    Permission.EDIT_STORE_OPERATIONS,
    Permission.VIEW_STOREFRONT_DISPLAY,
    Permission.EDIT_STOREFRONT_DISPLAY,
    Permission.VIEW_PAYMENT_SETTINGS,
    Permission.EDIT_PAYMENT_SETTINGS,
    Permission.CHANGE_STORE_STATUS,
    Permission.EDIT_TENANT_INFO,
    Permission.MANAGE_TEAM,
    Permission.VIEW_CATALOG,
    Permission.MANAGE_CATALOG,
    Permission.MANAGE_PRODUCT_AVAILABILITY,
    Permission.MARK_OPTIONS_OUT_TODAY,
    Permission.ADD_PREP_TIME,
    Permission.MANAGE_PRODUCT_PRICING,
    Permission.MANAGE_PRODUCT_IMAGES,
    Permission.REORDER_CATALOG,
    Permission.ARCHIVE_CATALOG_ITEMS,
    Permission.VIEW_ORDERS,
    Permission.MANAGE_ORDERS,
    Permission.ACCEPT_ORDERS,
    Permission.UPDATE_ORDER_STATUS,
    Permission.VIEW_ORDER_DETAILS,
    Permission.MANAGE_ORDER_PRINTING,
    Permission.CANCEL_ORDERS,
    Permission.COMPLETE_ORDERS,
    Permission.VIEW_CUSTOMER_CONTACT,
    Permission.VIEW_ORDER_PAYMENT_DETAILS,
    Permission.VIEW_ORDER_HISTORY,
    Permission.ADD_INTERNAL_ORDER_NOTE,
    Permission.CONFIRM_PAYMENT,
    Permission.CONFIRM_MANUAL_PAYMENT,
    Permission.REFUND_PAYMENT,
    Permission.MANAGE_DELIVERY,
    Permission.CONFIGURE_DELIVERY_ZONES,
    Permission.VIEW_DINING_TABLES,
    Permission.MANAGE_DINING_TABLES,
    Permission.VIEW_DINING_ROOM,
    Permission.OPERATE_DINING_ROOM,
    Permission.OPERATE_KITCHEN,
    Permission.OPERATE_POS,
    Permission.MANAGE_POS_SHORTCUTS,
    Permission.MANAGE_POS_TERMINALS,
    Permission.APPLY_POS_MANUAL_DISCOUNT,
    Permission.VIEW_COUPONS,
    Permission.MANAGE_COUPONS,
    Permission.VIEW_OFFERS,
    Permission.MANAGE_OFFERS,
    Permission.VIEW_REPORTS,
    Permission.VIEW_BASIC_REPORTS,
    Permission.CLOSE_STORE_DAY,
    Permission.REGISTER_CASH_MOVEMENT,
    Permission.SETTLE_COURIERS,
    Permission.VIEW_LOYALTY,
    Permission.VIEW_CUSTOMERS,
    Permission.VIEW_STORE_PLAN,
    Permission.MANAGE_STORE_WHATSAPP,
  ]),
  [TenantRole.MANAGER]: new Set([
    Permission.VIEW_STORE_OVERVIEW,
    Permission.VIEW_STORE_GENERAL,
    Permission.VIEW_STORE_ADDRESS,
    Permission.VIEW_STORE_HOURS,
    Permission.EDIT_STORE_HOURS,
    Permission.VIEW_STORE_OPERATIONS,
    Permission.VIEW_STOREFRONT_DISPLAY,
    Permission.VIEW_CATALOG,
    Permission.MANAGE_CATALOG,
    Permission.MANAGE_PRODUCT_AVAILABILITY,
    Permission.MARK_OPTIONS_OUT_TODAY,
    Permission.ADD_PREP_TIME,
    Permission.MANAGE_PRODUCT_PRICING,
    Permission.MANAGE_PRODUCT_IMAGES,
    Permission.REORDER_CATALOG,
    Permission.ARCHIVE_CATALOG_ITEMS,
    Permission.VIEW_ORDERS,
    Permission.MANAGE_ORDERS,
    Permission.ACCEPT_ORDERS,
    Permission.UPDATE_ORDER_STATUS,
    Permission.VIEW_ORDER_DETAILS,
    Permission.MANAGE_ORDER_PRINTING,
    Permission.CANCEL_ORDERS,
    Permission.COMPLETE_ORDERS,
    Permission.VIEW_CUSTOMER_CONTACT,
    Permission.VIEW_ORDER_PAYMENT_DETAILS,
    Permission.VIEW_ORDER_HISTORY,
    Permission.ADD_INTERNAL_ORDER_NOTE,
    Permission.CONFIRM_MANUAL_PAYMENT,
    Permission.REFUND_PAYMENT,
    Permission.CONFIGURE_DELIVERY_ZONES,
    Permission.VIEW_DINING_TABLES,
    Permission.MANAGE_DINING_TABLES,
    Permission.VIEW_DINING_ROOM,
    Permission.OPERATE_DINING_ROOM,
    Permission.OPERATE_KITCHEN,
    Permission.OPERATE_POS,
    Permission.MANAGE_POS_SHORTCUTS,
    Permission.MANAGE_POS_TERMINALS,
    Permission.APPLY_POS_MANUAL_DISCOUNT,
    Permission.VIEW_COUPONS,
    Permission.MANAGE_COUPONS,
    Permission.VIEW_OFFERS,
    Permission.MANAGE_OFFERS,
    Permission.VIEW_BASIC_REPORTS,
    Permission.CLOSE_STORE_DAY,
    Permission.REGISTER_CASH_MOVEMENT,
    Permission.SETTLE_COURIERS,
    Permission.VIEW_LOYALTY,
    Permission.VIEW_CUSTOMERS,
    Permission.VIEW_STORE_PLAN,
    Permission.MANAGE_STORE_WHATSAPP,
  ]),
  [TenantRole.ATTENDANT]: new Set([
    Permission.VIEW_STORE_OVERVIEW,
    Permission.VIEW_STORE_OPERATIONS,
    Permission.VIEW_CATALOG,
    Permission.MANAGE_PRODUCT_AVAILABILITY,
    Permission.MARK_OPTIONS_OUT_TODAY,
    Permission.ADD_PREP_TIME,
    Permission.VIEW_ORDERS,
    Permission.ACCEPT_ORDERS,
    Permission.UPDATE_ORDER_STATUS,
    Permission.VIEW_ORDER_DETAILS,
    Permission.COMPLETE_ORDERS,
    Permission.VIEW_CUSTOMER_CONTACT,
    Permission.VIEW_ORDER_HISTORY,
    Permission.ADD_INTERNAL_ORDER_NOTE,
    Permission.CONFIRM_MANUAL_PAYMENT,
    Permission.VIEW_DINING_ROOM,
    Permission.OPERATE_DINING_ROOM,
    Permission.OPERATE_KITCHEN,
    Permission.OPERATE_POS,
    Permission.REGISTER_CASH_MOVEMENT,
  ]),
  // Uma tela só, sem ver a loja nem os outros pedidos (`singleScreenHome`).
  [TenantRole.KITCHEN]: new Set([
    Permission.OPERATE_KITCHEN,
    Permission.MARK_OPTIONS_OUT_TODAY,
    Permission.ADD_PREP_TIME,
  ]),
  [TenantRole.COURIER]: new Set([Permission.DELIVER_ORDERS]),
  [TenantRole.WAITER]: new Set([Permission.SERVE_TABLES]),
};

const SINGLE_SCREEN_HOME: Partial<Record<TenantRole, string>> = {
  [TenantRole.KITCHEN]: '/dashboard/kds',
  [TenantRole.COURIER]: '/dashboard/deliveries',
  [TenantRole.WAITER]: '/dashboard/waiter',
};

/**
 * Cozinha, Entregador e Garçom têm uma tela só. O acesso é fixo, a não ser pelo
 * que `adjustableAreas` permitir. Quem precisa de mais recebe outro papel.
 */
export function singleScreenHome(tenantRole: TenantRole): string | null {
  return SINGLE_SCREEN_HOME[tenantRole] ?? null;
}

export function hasPlatformPermission(role: PlatformRole, permission: Permission): boolean {
  return PLATFORM_PERMISSIONS[role].has(permission);
}

/** O que o dono pode ligar ou desligar para cada pessoa da equipe. */
export type TeamPermissionArea = 'orders' | 'pos' | 'cancelOrders' | 'catalog' | 'reports';

/** `true` libera, `false` retira; ausente ou nulo mantém o padrão do papel. */
export type PermissionOverrides = Partial<Record<TeamPermissionArea, boolean | null>>;

/** Acesso de uma pessoa: o papel mais os ajustes dela. O papel sozinho não basta. */
export interface TenantAccess {
  tenantRole: TenantRole;
  permissionOverrides: PermissionOverrides;
}

/** O PDV também precisa destas, então ficam enquanto ele estiver liberado. */
const SHARED_WITH_POS: Permission[] = [
  Permission.CONFIRM_MANUAL_PAYMENT,
  Permission.VIEW_CUSTOMER_CONTACT,
];

const ATTENDANT_ORDER_PERMISSIONS: Permission[] = [
  Permission.VIEW_ORDERS,
  Permission.ACCEPT_ORDERS,
  Permission.UPDATE_ORDER_STATUS,
  Permission.VIEW_ORDER_DETAILS,
  Permission.COMPLETE_ORDERS,
  Permission.VIEW_ORDER_HISTORY,
  Permission.ADD_INTERNAL_ORDER_NOTE,
  Permission.VIEW_DINING_ROOM,
  Permission.OPERATE_DINING_ROOM,
  Permission.OPERATE_KITCHEN,
  ...SHARED_WITH_POS,
];

const CATALOG_EDIT_PERMISSIONS: Permission[] = [
  Permission.MANAGE_CATALOG,
  Permission.MANAGE_PRODUCT_PRICING,
  Permission.MANAGE_PRODUCT_IMAGES,
  Permission.REORDER_CATALOG,
  Permission.ARCHIVE_CATALOG_ITEMS,
];

const REPORT_PERMISSIONS: Permission[] = [Permission.VIEW_REPORTS, Permission.VIEW_BASIC_REPORTS];

/**
 * Permissões que cada ajuste dá e tira. Um ajuste nunca alcança equipe,
 * pagamentos, dados da loja nem estorno.
 */
const TEAM_PERMISSION_AREAS: Record<
  TeamPermissionArea,
  { grants: Permission[]; revokes: Permission[] }
> = {
  orders: {
    grants: ATTENDANT_ORDER_PERMISSIONS,
    // Quem não vê pedidos também não cancela, não estorna nem vê valores deles.
    revokes: [
      ...ATTENDANT_ORDER_PERMISSIONS,
      Permission.MANAGE_ORDERS,
      Permission.VIEW_ORDER_PAYMENT_DETAILS,
      Permission.CANCEL_ORDERS,
      Permission.REFUND_PAYMENT,
    ],
  },
  pos: {
    grants: [Permission.OPERATE_POS, Permission.VIEW_CATALOG, ...SHARED_WITH_POS],
    // Sem o PDV, o atendente também não mexe no dinheiro do caixa.
    revokes: [Permission.OPERATE_POS, Permission.REGISTER_CASH_MOVEMENT],
  },
  cancelOrders: {
    grants: [Permission.CANCEL_ORDERS],
    revokes: [Permission.CANCEL_ORDERS],
  },
  catalog: {
    grants: [
      Permission.VIEW_CATALOG,
      Permission.MANAGE_PRODUCT_AVAILABILITY,
      ...CATALOG_EDIT_PERMISSIONS,
    ],
    // Ver o cardápio e marcar esgotado continuam com o papel.
    revokes: CATALOG_EDIT_PERMISSIONS,
  },
  reports: { grants: REPORT_PERMISSIONS, revokes: REPORT_PERMISSIONS },
};

const TEAM_AREA_KEYS = Object.keys(TEAM_PERMISSION_AREAS) as TeamPermissionArea[];

/** O que o dono pode ajustar em cada papel. */
export function adjustableAreas(tenantRole: TenantRole): readonly TeamPermissionArea[] {
  if (tenantRole === TenantRole.WAITER) return ['cancelOrders'];
  if (tenantRole === TenantRole.OWNER || singleScreenHome(tenantRole)) return [];
  return TEAM_AREA_KEYS;
}

function resolvePermissions({ tenantRole, permissionOverrides }: TenantAccess): Set<Permission> {
  // O acesso do dono é sempre completo: nenhum ajuste o reduz.
  if (tenantRole === TenantRole.OWNER) return TENANT_PERMISSIONS.OWNER;
  if (tenantRole === TenantRole.WAITER && permissionOverrides.cancelOrders === true) {
    // Só itens das mesas: os pedidos de entrega e retirada continuam fora do alcance.
    return new Set([...TENANT_PERMISSIONS.WAITER, Permission.CANCEL_TABLE_ITEMS]);
  }
  if (singleScreenHome(tenantRole)) return TENANT_PERMISSIONS[tenantRole];

  const granted = new Set(TENANT_PERMISSIONS[tenantRole]);
  for (const area of TEAM_AREA_KEYS) {
    if (permissionOverrides[area] === true) {
      TEAM_PERMISSION_AREAS[area].grants.forEach((permission) => granted.add(permission));
    }
  }
  const result = new Set(granted);
  for (const area of TEAM_AREA_KEYS) {
    if (permissionOverrides[area] === false) {
      TEAM_PERMISSION_AREAS[area].revokes.forEach((permission) => result.delete(permission));
    }
  }
  if (result.has(Permission.OPERATE_POS)) {
    for (const permission of SHARED_WITH_POS) {
      if (granted.has(permission)) result.add(permission);
    }
  }
  // Quem fecha o dia lança no caixa, mesmo sem usar o PDV.
  if (result.has(Permission.CLOSE_STORE_DAY)) result.add(Permission.REGISTER_CASH_MOVEMENT);
  return result;
}

export function hasTenantPermission(access: TenantAccess, permission: Permission): boolean {
  return resolvePermissions(access).has(permission);
}

/** Acesso padrão de um papel, sem nenhum ajuste. */
export function defaultTenantAccess(tenantRole: TenantRole): TenantAccess {
  return { tenantRole, permissionOverrides: {} };
}

export interface MemberAccessColumns {
  role: TenantRole;
  canManageOrders: boolean | null;
  canUsePos: boolean | null;
  canCancelOrders: boolean | null;
  canManageCatalog: boolean | null;
  canViewReports: boolean | null;
}

/** Lê o acesso de uma linha de `tenant_members`. */
export function memberTenantAccess(member: MemberAccessColumns): TenantAccess {
  return {
    tenantRole: member.role,
    permissionOverrides: {
      orders: member.canManageOrders,
      pos: member.canUsePos,
      cancelOrders: member.canCancelOrders,
      catalog: member.canManageCatalog,
      reports: member.canViewReports,
    },
  };
}

/** Permissão que mostra se cada área está liberada para a pessoa. */
const TEAM_AREA_INDICATOR: Record<TeamPermissionArea, Permission> = {
  orders: Permission.VIEW_ORDERS,
  pos: Permission.OPERATE_POS,
  cancelOrders: Permission.CANCEL_ORDERS,
  catalog: Permission.MANAGE_CATALOG,
  reports: Permission.VIEW_BASIC_REPORTS,
};

/** O que está de fato liberado em cada área, já com papel e ajustes somados. */
export function teamPermissionState(access: TenantAccess): Record<TeamPermissionArea, boolean> {
  const permissions = resolvePermissions(access);
  return {
    orders: permissions.has(TEAM_AREA_INDICATOR.orders),
    pos: permissions.has(TEAM_AREA_INDICATOR.pos),
    cancelOrders:
      permissions.has(TEAM_AREA_INDICATOR.cancelOrders) ||
      permissions.has(Permission.CANCEL_TABLE_ITEMS),
    catalog: permissions.has(TEAM_AREA_INDICATOR.catalog),
    reports: permissions.has(TEAM_AREA_INDICATOR.reports),
  };
}

/**
 * Guarda só o que difere do padrão do papel. Assim, religar algo que o papel já
 * tinha volta ao padrão exato, sem dar mais do que a pessoa tinha antes.
 */
export function overridesForRole(
  tenantRole: TenantRole,
  overrides: PermissionOverrides,
): PermissionOverrides {
  const defaults = teamPermissionState(defaultTenantAccess(tenantRole));
  const result: PermissionOverrides = {};
  for (const area of adjustableAreas(tenantRole)) {
    const value = overrides[area];
    if (typeof value === 'boolean' && value !== defaults[area]) result[area] = value;
  }
  return result;
}

/** Ajustes no formato das colunas de `tenant_members`; ausente vira nulo. */
export function overridesToMemberColumns(
  overrides: PermissionOverrides,
): Omit<MemberAccessColumns, 'role'> {
  return {
    canManageOrders: overrides.orders ?? null,
    canUsePos: overrides.pos ?? null,
    canCancelOrders: overrides.cancelOrders ?? null,
    canManageCatalog: overrides.catalog ?? null,
    canViewReports: overrides.reports ?? null,
  };
}

/**
 * Identifica o acesso em chaves de cache do navegador: quando o papel ou um
 * ajuste muda, os dados guardados com o acesso anterior deixam de ser usados.
 */
export function tenantAccessScope(userId: string, access: TenantAccess): string {
  const overrides = TEAM_AREA_KEYS.flatMap((area) => {
    const value = access.permissionOverrides[area];
    return typeof value === 'boolean' ? [`${area}=${value ? 1 : 0}`] : [];
  });
  return [userId, access.tenantRole, ...overrides].join(':');
}

export function getPlatformPermissions(role: PlatformRole): Permission[] {
  return [...PLATFORM_PERMISSIONS[role]];
}

export function getTenantPermissions(access: TenantAccess): Permission[] {
  return [...resolvePermissions(access)];
}

export function isSuperAdmin(role: PlatformRole): boolean {
  return role === PlatformRole.SUPER_ADMIN;
}

const TENANT_ROLE_HIERARCHY: Record<TenantRole, number> = {
  [TenantRole.OWNER]: 80,
  [TenantRole.MANAGER]: 60,
  [TenantRole.ATTENDANT]: 40,
  [TenantRole.KITCHEN]: 20,
  [TenantRole.COURIER]: 20,
  [TenantRole.WAITER]: 20,
};

export function isTenantRoleAtLeast(role: TenantRole, minimumRole: TenantRole): boolean {
  return TENANT_ROLE_HIERARCHY[role] >= TENANT_ROLE_HIERARCHY[minimumRole];
}
