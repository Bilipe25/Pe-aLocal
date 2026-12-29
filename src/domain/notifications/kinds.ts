import { announcementTarget } from '@/domain/notifications/announcements';
import {
  hasTenantPermission,
  Permission,
  TenantRole,
  type Permission as PermissionType,
  type TenantAccess,
} from '@/server/permissions';

interface KindDefinition {
  /** `true`: fica em "Precisam de você" até alguém resolver. */
  needsAction: boolean;
  /** Todas são exigidas: ninguém vê aqui o que não pode ver na tela de origem. */
  permissions: PermissionType[];
  /** Restringe além das permissões. */
  roles?: TenantRole[];
  /** Texto do botão. Nulo: o aviso só informa. */
  action: string | null;
  href: (refId: string | null, storeId: string) => string | null;
}

const orderHref = (refId: string | null) =>
  refId ? `/dashboard/orders?order=${encodeURIComponent(refId)}` : '/dashboard/orders';
const invoiceHref = (refId: string | null) =>
  refId ? `/dashboard/plan/invoices/${encodeURIComponent(refId)}` : '/dashboard/plan';
const ORDER_ACCESS = [Permission.VIEW_ORDERS, Permission.VIEW_ORDER_DETAILS];
// As telas de fatura e de equipe são só do proprietário.
const OWNER = [TenantRole.OWNER];

/** Tudo o que pode aparecer no sininho: quem vê, o que faz e para onde leva. */
export const NOTIFICATION_KINDS = {
  NEW_ORDER: {
    needsAction: true,
    permissions: ORDER_ACCESS,
    action: 'Ver pedido',
    href: orderHref,
  },
  ORDER_LATE: {
    needsAction: true,
    permissions: ORDER_ACCESS,
    action: 'Ver pedido',
    href: orderHref,
  },
  PIX_TO_CONFIRM: {
    needsAction: true,
    permissions: [...ORDER_ACCESS, Permission.CONFIRM_MANUAL_PAYMENT],
    action: 'Conferir Pix',
    href: orderHref,
  },
  DELIVERY_ISSUE: {
    needsAction: true,
    permissions: [...ORDER_ACCESS, Permission.UPDATE_ORDER_STATUS],
    action: 'Resolver',
    href: orderHref,
  },
  /** Agrupados: um aviso só, com o número que muda. Não tocam no celular. */
  LATE_ORDERS: {
    needsAction: true,
    permissions: ORDER_ACCESS,
    action: 'Ver atrasados',
    href: () => '/dashboard/orders?delayed=1',
  },
  STALE_ORDERS: {
    needsAction: true,
    permissions: ORDER_ACCESS,
    action: 'Revisar',
    href: () => '/dashboard/orders/antigos',
  },
  PRINTING_STOPPED: {
    needsAction: true,
    permissions: [Permission.MANAGE_ORDER_PRINTING],
    action: 'Ver impressão',
    href: (_refId, storeId) => `/dashboard/stores/${storeId}/printing`,
  },
  /** Pix de um pedido que precisa de decisão: devolução, contestação, valor diferente. */
  PAYMENT_PROBLEM: {
    needsAction: true,
    permissions: [...ORDER_ACCESS, Permission.REFUND_PAYMENT],
    action: 'Ver pedido',
    href: orderHref,
  },
  /** A conta que recebe os pagamentos online parou de funcionar. */
  PAYMENT_ACCOUNT: {
    needsAction: true,
    permissions: [Permission.VIEW_PAYMENT_SETTINGS],
    action: 'Ver pagamentos',
    href: (_refId, storeId) => `/dashboard/stores/${storeId}/payments`,
  },
  INVOICE: {
    needsAction: true,
    permissions: [Permission.VIEW_STORE_PLAN],
    roles: OWNER,
    action: 'Ver fatura',
    href: invoiceHref,
  },
  TRIAL_ENDING: {
    needsAction: true,
    permissions: [Permission.VIEW_STORE_PLAN],
    roles: OWNER,
    action: 'Ver plano',
    href: () => '/dashboard/plan',
  },
  DAY_NOT_CLOSED: {
    needsAction: true,
    permissions: [Permission.CLOSE_STORE_DAY],
    action: 'Fechar o dia',
    href: (refId) =>
      refId ? `/dashboard/closing?date=${encodeURIComponent(refId)}` : '/dashboard/closing',
  },
  /** Agrupado, só para quem pode responder. Não toca no celular. */
  REVIEWS_PENDING: {
    needsAction: true,
    permissions: [Permission.VIEW_STORE_OVERVIEW, Permission.VIEW_BASIC_REPORTS],
    action: 'Responder',
    href: () => '/dashboard/reviews?pending=1',
  },
  /** Avaliação que pede resposta. Toca no celular; no sininho, só para quem não vê o agrupado. */
  REVIEW_LOW: {
    needsAction: true,
    permissions: [Permission.VIEW_STORE_OVERVIEW],
    action: 'Responder',
    href: () => '/dashboard/reviews?unanswered=1',
  },
  REVIEW: {
    needsAction: false,
    permissions: [Permission.VIEW_STORE_OVERVIEW],
    action: null,
    href: () => '/dashboard/reviews',
  },
  INVOICE_PAID: {
    needsAction: false,
    permissions: [Permission.VIEW_STORE_PLAN],
    roles: OWNER,
    action: null,
    href: invoiceHref,
  },
  INVITE_ACCEPTED: {
    needsAction: false,
    permissions: [Permission.MANAGE_TEAM],
    action: null,
    href: (_refId, storeId) => `/dashboard/stores/${storeId}/team`,
  },
  OPTION_BACK: {
    needsAction: false,
    permissions: [Permission.VIEW_CATALOG, Permission.MANAGE_CATALOG],
    action: null,
    href: () => '/dashboard/catalog',
  },
  PREP_TIME_ENDED: {
    needsAction: false,
    permissions: [Permission.ADD_PREP_TIME, Permission.MANAGE_CATALOG],
    action: null,
    href: () => '/dashboard/orders',
  },
  ANNOUNCEMENT: {
    needsAction: false,
    permissions: [Permission.VIEW_STORE_OVERVIEW],
    roles: [TenantRole.OWNER, TenantRole.MANAGER],
    action: null,
    href: (refId, storeId) => announcementTarget(refId)?.href(storeId) ?? null,
  },
} satisfies Record<string, KindDefinition>;

export type NotificationKind = keyof typeof NOTIFICATION_KINDS;

export const ALL_NOTIFICATION_KINDS = Object.keys(NOTIFICATION_KINDS) as NotificationKind[];

export function notificationKind(kind: NotificationKind): KindDefinition {
  return NOTIFICATION_KINDS[kind];
}

export function isNotificationKind(value: string): value is NotificationKind {
  return Object.hasOwn(NOTIFICATION_KINDS, value);
}

/** O que a pessoa pode ver, pelo acesso dela de verdade (papel mais ajustes). */
export function visibleNotificationKinds(access: TenantAccess): NotificationKind[] {
  return ALL_NOTIFICATION_KINDS.filter((kind) => {
    const { permissions, roles } = notificationKind(kind);
    return (
      (!roles || roles.includes(access.tenantRole)) &&
      permissions.every((permission) => hasTenantPermission(access, permission))
    );
  });
}

/** O que aparece na lista e no número do sininho: um aviso por assunto. */
export function listedNotificationKinds(access: TenantAccess): NotificationKind[] {
  const visible = visibleNotificationKinds(access);
  return visible.includes('REVIEWS_PENDING')
    ? visible.filter((kind) => kind !== 'REVIEW_LOW')
    : visible;
}

/** Para onde o aviso leva esta pessoa. Nulo se ela não tem acesso à tela do anúncio. */
export function notificationHref(
  kind: NotificationKind,
  refId: string | null,
  reader: TenantAccess & { storeId: string },
) {
  if (kind === 'ANNOUNCEMENT') {
    const target = announcementTarget(refId);
    if (target && !hasTenantPermission(reader, target.permission)) return null;
  }
  return notificationKind(kind).href(refId, reader.storeId);
}

/** Se o aviso é uma pendência para esta pessoa. */
export function needsActionFrom(kind: NotificationKind, access: TenantAccess) {
  if (kind === 'REVIEW_LOW') return hasTenantPermission(access, Permission.VIEW_BASIC_REPORTS);
  return notificationKind(kind).needsAction;
}
