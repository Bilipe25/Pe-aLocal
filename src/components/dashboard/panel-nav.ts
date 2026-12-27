import {
  Armchair,
  BadgePercent,
  Calculator,
  ChartNoAxesCombined,
  ChefHat,
  Gift,
  LayoutDashboard,
  ListTree,
  Settings,
  ShoppingBag,
  TicketPercent,
  UsersRound,
  Utensils,
  Wallet,
} from 'lucide-react';
import type { ComponentType } from 'react';

import { AiMark } from '@/features/ai/components/ai-mark';

/** Itens do menu que podem aparecer com cadeado quando o recurso é de outro plano. */
export type LockableNavKey =
  'pos' | 'kds' | 'diningRoom' | 'customers' | 'loyalty' | 'offers' | 'reports';

type PanelNavKey =
  | LockableNavKey
  | 'overview'
  | 'orders'
  | 'closing'
  | 'products'
  | 'categories'
  | 'coupons'
  | 'assistant'
  | 'store';

/** O que a pessoa pode abrir na loja ativa. */
export interface PanelNavAccess {
  canViewOrders?: boolean;
  canViewCatalog?: boolean;
  canViewCoupons?: boolean;
  canOperatePos?: boolean;
  canViewOffers?: boolean;
  canViewKds?: boolean;
  canViewDiningRoom?: boolean;
  canViewReports?: boolean;
  /** Dono ou gerente, em loja com o Fechamento do dia ligado. */
  canCloseDay?: boolean;
  canUseAssistant?: boolean;
  canViewCustomers?: boolean;
  canViewLoyalty?: boolean;
  /**
   * Recursos fora do plano que aparecem com cadeado e o nome do plano que os
   * libera (só para quem pode mudar o plano), para o lojista saber que existem.
   */
  lockedNav?: Partial<Record<LockableNavKey, string>>;
}

export interface PanelNavItem {
  key: PanelNavKey;
  href: string;
  label: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: 'true' }>;
  group: string;
  /** Plano que libera o item, quando ele está com cadeado. */
  lockedPlan?: string;
}

/** Itens que a pessoa vê, na ordem do menu do computador. */
export function panelNavItems(activeStoreId: string | null, access: PanelNavAccess) {
  const { canViewOrders = true, canViewCatalog = true, lockedNav = {} } = access;
  const all: (PanelNavItem & { visible: boolean })[] = [
    {
      key: 'overview',
      href: '/dashboard',
      label: 'Visão geral',
      icon: LayoutDashboard,
      group: 'Operação',
      visible: true,
    },
    {
      key: 'orders',
      href: '/dashboard/orders',
      label: 'Pedidos',
      icon: ShoppingBag,
      group: 'Operação',
      visible: canViewOrders,
    },
    {
      key: 'pos',
      href: '/dashboard/pos',
      label: 'PDV',
      icon: Calculator,
      group: 'Operação',
      visible: Boolean(access.canOperatePos),
    },
    {
      key: 'kds',
      href: '/dashboard/kds',
      label: 'Cozinha',
      icon: ChefHat,
      group: 'Operação',
      visible: Boolean(access.canViewKds),
    },
    {
      key: 'diningRoom',
      href: '/dashboard/dining-room',
      label: 'Salão',
      icon: Armchair,
      group: 'Operação',
      visible: Boolean(access.canViewDiningRoom),
    },
    {
      key: 'closing',
      href: '/dashboard/closing',
      label: 'Fechamento',
      icon: Wallet,
      group: 'Operação',
      visible: Boolean(access.canCloseDay),
    },
    {
      key: 'products',
      href: '/dashboard/catalog',
      label: 'Produtos',
      icon: Utensils,
      group: 'Catálogo',
      visible: canViewCatalog,
    },
    {
      key: 'categories',
      href: '/dashboard/catalog/categories',
      label: 'Categorias',
      icon: ListTree,
      group: 'Catálogo',
      visible: canViewCatalog,
    },
    {
      key: 'offers',
      href: '/dashboard/offers',
      label: 'Ofertas',
      icon: BadgePercent,
      group: 'Vender mais',
      visible: Boolean(access.canViewOffers),
    },
    {
      key: 'coupons',
      href: '/dashboard/coupons',
      label: 'Cupons',
      icon: TicketPercent,
      group: 'Vender mais',
      visible: Boolean(access.canViewCoupons),
    },
    {
      key: 'loyalty',
      href: '/dashboard/loyalty',
      label: 'Fidelidade',
      icon: Gift,
      group: 'Vender mais',
      visible: Boolean(access.canViewLoyalty),
    },
    {
      key: 'customers',
      href: '/dashboard/customers',
      label: 'Clientes',
      icon: UsersRound,
      group: 'Gestão',
      visible: Boolean(access.canViewCustomers),
    },
    {
      key: 'reports',
      href: '/dashboard/reports',
      label: 'Relatórios',
      icon: ChartNoAxesCombined,
      group: 'Gestão',
      visible: Boolean(access.canViewReports),
    },
    {
      key: 'assistant',
      href: '/dashboard/assistant',
      label: 'Assistente',
      icon: AiMark,
      group: 'Gestão',
      visible: Boolean(access.canUseAssistant),
    },
    {
      // Entrega, aparência, horários e pagamentos ficam todos dentro de "Minha loja".
      key: 'store',
      href: `/dashboard/stores/${activeStoreId}`,
      label: 'Minha loja',
      icon: Settings,
      group: 'Loja',
      visible: true,
    },
  ];
  return all.flatMap(({ visible, ...item }): PanelNavItem[] => {
    const lockedPlan = visible ? undefined : lockedNav[item.key as LockableNavKey];
    if (!visible && !lockedPlan) return [];
    // O Salão não tem tela própria de "fora do plano": leva à página de planos.
    const href = lockedPlan && item.key === 'diningRoom' ? '/dashboard/plan' : item.href;
    // Sem loja escolhida, tudo leva à escolha da loja.
    return [{ ...item, href: activeStoreId ? href : '/dashboard/stores', lockedPlan }];
  });
}

/** Plano e entrega fazem parte de Minha loja. */
export function panelActivePath(path: string, activeStoreId: string | null) {
  return activeStoreId && /^\/dashboard\/(plan|delivery)(\/|$)/.test(path)
    ? `/dashboard/stores/${activeStoreId}`
    : path;
}

export function isPanelItemActive(href: string, activePath: string) {
  return activePath === href || (href !== '/dashboard' && activePath.startsWith(`${href}/`));
}
