import { Permission, type Permission as PermissionType } from '@/server/permissions';

// Avisos que o Super Admin envia às lojas: o que pode ser escolhido na tela.

export const ANNOUNCEMENT_TITLE_MAX = 60;
export const ANNOUNCEMENT_MESSAGE_MAX = 240;

export const ANNOUNCEMENT_TYPES = {
  NEWS: { label: 'Novidade' },
  IMPORTANT: { label: 'Importante' },
  MAINTENANCE: { label: 'Manutenção' },
} as const;
export type AnnouncementType = keyof typeof ANNOUNCEMENT_TYPES;

export const ANNOUNCEMENT_AUDIENCES = {
  ALL: { label: 'Todas', description: 'Todas as lojas' },
  TRIAL: { label: 'Em teste', description: 'Lojas em teste' },
  OVERDUE: { label: 'Com fatura atrasada', description: 'Lojas com fatura atrasada' },
  CHOSEN: { label: 'Escolher lojas', description: 'Lojas escolhidas' },
} as const;
export type AnnouncementAudience = keyof typeof ANNOUNCEMENT_AUDIENCES;

export type AnnouncementStatus = 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELLED' | 'WITHDRAWN';

interface AnnouncementTarget {
  label: string;
  permission: PermissionType;
  href: (storeId: string) => string;
}

/** Telas que o aviso pode abrir. Endereço livre não é aceito. */
export const ANNOUNCEMENT_TARGETS = {
  home: {
    label: 'Visão geral',
    permission: Permission.VIEW_STORE_OVERVIEW,
    href: () => '/dashboard',
  },
  orders: {
    label: 'Central de pedidos',
    permission: Permission.VIEW_ORDERS,
    href: () => '/dashboard/orders',
  },
  closing: {
    label: 'Fechamento',
    permission: Permission.CLOSE_STORE_DAY,
    href: () => '/dashboard/closing',
  },
  catalog: {
    label: 'Produtos',
    permission: Permission.VIEW_CATALOG,
    href: () => '/dashboard/catalog',
  },
  offers: {
    label: 'Ofertas',
    permission: Permission.VIEW_OFFERS,
    href: () => '/dashboard/offers',
  },
  coupons: {
    label: 'Cupons',
    permission: Permission.VIEW_COUPONS,
    href: () => '/dashboard/coupons',
  },
  customers: {
    label: 'Clientes',
    permission: Permission.VIEW_CUSTOMERS,
    href: () => '/dashboard/customers',
  },
  loyalty: {
    label: 'Fidelidade',
    permission: Permission.VIEW_LOYALTY,
    href: () => '/dashboard/loyalty',
  },
  reviews: {
    label: 'Avaliações',
    permission: Permission.VIEW_STORE_OVERVIEW,
    href: () => '/dashboard/reviews',
  },
  reports: {
    label: 'Relatórios',
    permission: Permission.VIEW_REPORTS,
    href: () => '/dashboard/reports',
  },
  store: {
    label: 'Minha loja',
    permission: Permission.VIEW_STORE_OVERVIEW,
    href: (storeId) => `/dashboard/stores/${storeId}`,
  },
  printing: {
    label: 'Impressão',
    permission: Permission.MANAGE_ORDER_PRINTING,
    href: (storeId) => `/dashboard/stores/${storeId}/printing`,
  },
  payments: {
    label: 'Pagamentos',
    permission: Permission.VIEW_PAYMENT_SETTINGS,
    href: (storeId) => `/dashboard/stores/${storeId}/payments`,
  },
  team: {
    label: 'Equipe',
    permission: Permission.MANAGE_TEAM,
    href: (storeId) => `/dashboard/stores/${storeId}/team`,
  },
  plan: {
    label: 'Plano e cobrança',
    permission: Permission.VIEW_STORE_PLAN,
    href: () => '/dashboard/plan',
  },
} as const satisfies Record<string, AnnouncementTarget>;
export type AnnouncementTargetKey = keyof typeof ANNOUNCEMENT_TARGETS;

export function announcementTarget(key: string | null): AnnouncementTarget | null {
  return key && Object.hasOwn(ANNOUNCEMENT_TARGETS, key)
    ? ANNOUNCEMENT_TARGETS[key as AnnouncementTargetKey]
    : null;
}

export const announcementKey = (id: string) => `announcement:${id}`;

const TIME_ZONE = 'America/Sao_Paulo';

/** `2027-01-10T09:30` no horário de Brasília, que não tem mais horário de verão. */
export function fromBrasilia(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00-03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toBrasiliaInput(date: Date) {
  return new Date(date.getTime() - 3 * 60 * 60_000).toISOString().slice(0, 16);
}

export function formatBrasilia(date: Date) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(date)
    .replace('.', '');
}

export const storeCount = (count: number) => (count === 1 ? '1 loja' : `${count} lojas`);
