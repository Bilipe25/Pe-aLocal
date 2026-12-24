import {
  Ban,
  BarChart3,
  Bike,
  Calculator,
  ChefHat,
  ClipboardList,
  Headset,
  KeyRound,
  ShoppingBag,
  UtensilsCrossed,
  HandPlatter,
  type LucideIcon,
} from 'lucide-react';

import type { BadgeProps } from '@/components/ui/badge';
import { formatOrderDateForStore, getStoreLocalDate } from '@/lib/time/store-time';
import type { TeamPermissionArea, TenantRole } from '@/server/permissions';

export const ROLE_PRESENTATION: Record<
  TenantRole,
  { label: string; summary: string; icon: LucideIcon; badge: BadgeProps['variant']; avatar: string }
> = {
  OWNER: {
    label: 'Proprietário',
    summary: 'Tem acesso completo à loja, incluindo pagamentos e equipe.',
    icon: KeyRound,
    badge: 'default',
    avatar: 'bg-brand-50 text-brand-800',
  },
  MANAGER: {
    label: 'Gerente',
    summary: 'Cuida da operação, do cardápio e das vendas do dia.',
    icon: ClipboardList,
    badge: 'secondary',
    avatar: 'bg-surface-tertiary text-text-primary',
  },
  ATTENDANT: {
    label: 'Atendente',
    summary: 'Recebe e acompanha pedidos e usa o PDV. Não cancela pedidos nem vê os relatórios.',
    icon: Headset,
    badge: 'info',
    avatar: 'bg-info-light text-info',
  },
  WAITER: {
    label: 'Garçom',
    summary: 'Atende as mesas pelo celular. Não vê os relatórios nem os outros pedidos da loja.',
    icon: HandPlatter,
    badge: 'info',
    avatar: 'bg-info-light text-info',
  },
  KITCHEN: {
    label: 'Cozinha',
    summary: 'Vê só a tela da cozinha.',
    icon: ChefHat,
    badge: 'highlight',
    avatar: 'bg-mostarda-light text-[#6b4a07]',
  },
  COURIER: {
    label: 'Entregador',
    summary: 'Vê só as entregas dele. Não vê os relatórios da loja.',
    icon: Bike,
    badge: 'success',
    avatar: 'bg-success-light text-success',
  },
};

/** Ordem em que os papéis aparecem nos filtros e nas escolhas. */
export const ROLE_ORDER = Object.keys(ROLE_PRESENTATION) as TenantRole[];

export const PERMISSION_AREAS: { area: TeamPermissionArea; label: string; icon: LucideIcon }[] = [
  { area: 'orders', label: 'Ver e mudar pedidos', icon: ShoppingBag },
  { area: 'pos', label: 'Usar o PDV', icon: Calculator },
  { area: 'cancelOrders', label: 'Cancelar pedidos', icon: Ban },
  { area: 'catalog', label: 'Mudar cardápio e preços', icon: UtensilsCrossed },
  { area: 'reports', label: 'Ver vendas e relatórios', icon: BarChart3 },
];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** O último acesso é gravado no máximo a cada cinco minutos; menos que isso é agora. */
const NOW_WINDOW = 6 * MINUTE;

/** "agora mesmo", "hoje, 15:12", "ontem, 22:40" ou "12 de dez.". */
export function formatRecentMoment(date: Date, now: Date, timeZone: string): string {
  if (now.getTime() - date.getTime() < NOW_WINDOW) return 'agora mesmo';

  const day = getStoreLocalDate(date, timeZone);
  const time = formatOrderDateForStore(date, timeZone, { hour: '2-digit', minute: '2-digit' });
  if (day === getStoreLocalDate(now, timeZone)) return `hoje, ${time}`;
  if (day === getStoreLocalDate(new Date(now.getTime() - DAY), timeZone)) return `ontem, ${time}`;

  const sameYear = day.slice(0, 4) === getStoreLocalDate(now, timeZone).slice(0, 4);
  return formatOrderDateForStore(date, timeZone, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** Até quando o convite vale: "vence amanhã, 15:12" ou "link vencido". */
export function formatInviteDeadline(expiresAt: Date, now: Date, timeZone: string): string {
  if (expiresAt <= now) return 'link vencido';
  const time = formatOrderDateForStore(expiresAt, timeZone, { hour: '2-digit', minute: '2-digit' });
  const isToday = getStoreLocalDate(expiresAt, timeZone) === getStoreLocalDate(now, timeZone);
  return `vence ${isToday ? 'hoje' : 'amanhã'}, ${time}`;
}
