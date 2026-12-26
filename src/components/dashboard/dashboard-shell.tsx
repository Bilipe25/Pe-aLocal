'use client';

import { PratocaLogo } from '@/components/brand/pratoca-logo';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { PANEL_APPS } from '@/lib/pwa/manifest';
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Bell,
  BadgePercent,
  ChartNoAxesCombined,
  ChefHat,
  Gift,
  ChevronDown,
  CirclePlus,
  LayoutDashboard,
  LayoutGrid,
  ListTree,
  LogOut,
  Menu,
  MoreHorizontal,
  ExternalLink,
  Store,
  RefreshCw,
  Search,
  Settings,
  ShoppingBag,
  SlidersHorizontal,
  TicketPercent,
  UtensilsCrossed,
  UsersRound,
  Volume2,
  VolumeX,
  Wifi,
  X,
  LockKeyhole,
  Wallet,
  Moon,
  Sun,
} from 'lucide-react';
import { AiMark } from '@/features/ai/components/ai-mark';

import { StoreSwitcher, type StoreSwitcherItem } from '@/components/dashboard/store-switcher';
import { Button } from '@/components/ui/button';
import { NotificationBell } from '@/features/notifications/components/notification-bell';
import { useNotifications } from '@/features/notifications/components/notifications-provider';
import { StoreShareCard } from '@/features/stores/components/store-share-card';
import { cn, getInitials } from '@/lib/utils';
import type { TenantRole } from '@/server/permissions';
import { useDashboardOperations } from '@/components/dashboard/dashboard-operations-context';
import {
  MobileStoreStatus,
  STATE_PRESENTATION,
  type DashboardStoreStatus,
} from '@/components/dashboard/mobile-store-status';
import { useNewOrderBadge } from '@/components/dashboard/use-new-order-badge';
import { InstallAppButton } from '@/components/pwa/install-app-button';
import { AiAssistantLauncher } from '@/features/ai/components/ai-assistant-launcher';
import { useDeviceTheme } from '@/hooks/use-device-theme';
import { useOptimisticPathname } from '@/lib/navigation/navigation-progress';
import { useIntentPrefetch } from '@/lib/navigation/use-intent-prefetch';
import {
  StorePushSubscription,
  StorePushSubscriptionProvider,
} from '@/components/dashboard/store-push-subscription';

interface DashboardShellProps {
  children: ReactNode;
  userName: string;
  tenantRole: TenantRole;
  stores: StoreSwitcherItem[];
  activeStore: StoreSwitcherItem | null;
  /** Link público do cardápio da loja ativa. */
  activeStoreUrl?: string | null;
  activeStoreTimeZone: string | null;
  initialNowIso: string;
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
  merchantPush?: { publicVapidKey: string; storeId: string; storeName: string };
  /** Status efetivo da loja ativa para o atalho do cabeçalho no celular. */
  storeStatus?: DashboardStoreStatus | null;
  /** Permite o contador de pedidos novos na barra inferior. */
  canViewOrders?: boolean;
  /**
   * Recursos fora do plano que aparecem com cadeado e o nome do plano que os
   * libera (só para quem pode mudar o plano), para o lojista saber que existem.
   */
  lockedNav?: Partial<Record<LockableNavKey, string>>;
}

/** Itens do menu que podem aparecer com cadeado quando o recurso é de outro plano. */
export type LockableNavKey =
  'pos' | 'kds' | 'diningRoom' | 'customers' | 'loyalty' | 'offers' | 'reports';

const TENANT_ROLE_LABELS: Record<TenantRole, string> = {
  OWNER: 'Proprietário',
  MANAGER: 'Gerente',
  ATTENDANT: 'Atendente',
  KITCHEN: 'Cozinha',
  COURIER: 'Entregador',
  WAITER: 'Garçom',
};

function Brand({ inverse = false }: { inverse?: boolean }) {
  return (
    <Link
      href="/dashboard"
      aria-label={`${MERCHANT_BRAND_NAME} — ir para a visão geral`}
      className={cn(
        'flex min-h-11 w-fit items-center rounded-md px-1 focus-visible:ring-2 focus-visible:outline-none',
        inverse ? 'focus-visible:ring-white/80' : 'focus-visible:ring-brand-500',
      )}
    >
      <PratocaLogo tone={inverse ? 'dark' : 'light'} alt="" className="h-8" />
    </Link>
  );
}

function Navigation({
  pathname,
  activeStoreId,
  canViewCoupons = false,
  canOperatePos = false,
  canViewOffers = false,
  canViewKds = false,
  canViewDiningRoom = false,
  canViewReports = false,
  canCloseDay = false,
  canUseAssistant = false,
  canViewCustomers = false,
  canViewLoyalty = false,
  lockedNav = {},
  appearance = 'light',
  onNavigate,
}: {
  pathname: string;
  activeStoreId: string | null;
  canViewCoupons: boolean;
  canOperatePos: boolean;
  canViewOffers: boolean;
  canViewKds: boolean;
  canViewDiningRoom: boolean;
  canViewReports: boolean;
  canCloseDay: boolean;
  canUseAssistant: boolean;
  canViewCustomers: boolean;
  canViewLoyalty: boolean;
  lockedNav?: Partial<Record<LockableNavKey, string>>;
  appearance?: 'light' | 'dark';
  onNavigate?: () => void;
}) {
  const prefetchOnIntent = useIntentPrefetch();
  const fallbackHref = '/dashboard/stores';
  const currentPath = useOptimisticPathname(pathname);
  const activePath =
    activeStoreId && /^\/dashboard\/(plan|delivery)(\/|$)/.test(currentPath)
      ? '/dashboard/stores/' + activeStoreId
      : currentPath;
  const navItems = [
    {
      href: activeStoreId ? '/dashboard' : fallbackHref,
      label: 'Visão geral',
      icon: LayoutDashboard,
      exact: true,
      group: 'Operação',
    },
    {
      href: activeStoreId ? '/dashboard/orders' : fallbackHref,
      label: 'Central de pedidos',
      group: 'Operação',
      icon: ShoppingBag,
    },
    {
      href: activeStoreId ? '/dashboard/pos' : fallbackHref,
      label: 'PDV',
      lockKey: 'pos' as LockableNavKey,
      group: 'Operação',
      icon: CirclePlus,
      hidden: !canOperatePos,
    },
    {
      href: activeStoreId ? '/dashboard/kds' : fallbackHref,
      label: 'Cozinha',
      lockKey: 'kds' as LockableNavKey,
      group: 'Operação',
      icon: ChefHat,
      hidden: !canViewKds,
    },
    {
      href: activeStoreId ? '/dashboard/dining-room' : fallbackHref,
      label: 'Salão',
      lockKey: 'diningRoom' as LockableNavKey,
      group: 'Operação',
      icon: LayoutGrid,
      hidden: !canViewDiningRoom,
    },
    {
      href: activeStoreId ? '/dashboard/closing' : fallbackHref,
      label: 'Fechamento',
      group: 'Operação',
      icon: Wallet,
      hidden: !canCloseDay,
    },
    {
      href: activeStoreId ? '/dashboard/catalog' : fallbackHref,
      label: 'Produtos',
      group: 'Catálogo',
      icon: UtensilsCrossed,
    },
    {
      href: activeStoreId ? '/dashboard/catalog/categories' : fallbackHref,
      label: 'Categorias',
      group: 'Catálogo',
      icon: ListTree,
    },
    {
      href: activeStoreId ? '/dashboard/offers' : fallbackHref,
      label: 'Ofertas',
      lockKey: 'offers' as LockableNavKey,
      group: 'Marketing',
      icon: BadgePercent,
      hidden: !canViewOffers,
    },
    {
      href: activeStoreId ? '/dashboard/coupons' : fallbackHref,
      label: 'Cupons',
      group: 'Marketing',
      icon: TicketPercent,
      hidden: !canViewCoupons,
    },
    {
      href: activeStoreId ? '/dashboard/loyalty' : fallbackHref,
      label: 'Fidelidade',
      lockKey: 'loyalty' as LockableNavKey,
      group: 'Marketing',
      icon: Gift,
      hidden: !canViewLoyalty,
    },
    {
      href: activeStoreId ? '/dashboard/customers' : fallbackHref,
      label: 'Clientes',
      lockKey: 'customers' as LockableNavKey,
      group: 'Gestão',
      icon: UsersRound,
      hidden: !canViewCustomers,
    },
    {
      href: activeStoreId ? '/dashboard/reports' : fallbackHref,
      label: 'Relatórios',
      lockKey: 'reports' as LockableNavKey,
      group: 'Gestão',
      icon: ChartNoAxesCombined,
      hidden: !canViewReports,
    },
    {
      href: activeStoreId ? '/dashboard/assistant' : fallbackHref,
      label: 'Assistente',
      group: 'Gestão',
      icon: AiMark,
      hidden: !canUseAssistant,
    },
    {
      // Entrega, aparência, horários e pagamentos ficam todos dentro de "Minha loja".
      href: activeStoreId ? `/dashboard/stores/${activeStoreId}` : fallbackHref,
      label: 'Minha loja',
      icon: Settings,
      group: 'Gestão',
    },
  ]
    .map((item) => {
      const lockKey = 'lockKey' in item ? item.lockKey : undefined;
      const lockedPlan = item.hidden && lockKey ? lockedNav[lockKey] : undefined;
      // O Salão não tem tela própria de "fora do plano": leva à página de planos.
      const href =
        lockedPlan && lockKey === 'diningRoom' && activeStoreId ? '/dashboard/plan' : item.href;
      return { ...item, href, lockedPlan, hidden: item.hidden && !lockedPlan };
    })
    .filter((item) => !item.hidden);

  // Marca só o item mais específico: em /dashboard/catalog/categories, "Categorias" e não "Produtos".
  const activeHref = navItems
    .filter((item) =>
      item.exact
        ? activePath === item.href
        : activePath === item.href || activePath.startsWith(`${item.href}/`),
    )
    .reduce<string | null>(
      (best, item) => (best === null || item.href.length > best.length ? item.href : best),
      null,
    );

  return (
    <nav aria-label="Navegação do estabelecimento" className="space-y-1.5">
      {navItems.map((item, index) => {
        const active = item.href === activeHref;
        const startsGroup = index === 0 || navItems[index - 1]?.group !== item.group;
        const link = (
          <Link
            href={item.href}
            {...prefetchOnIntent(item.href)}
            aria-current={active ? 'page' : undefined}
            onClick={onNavigate}
            className={cn(
              'relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-[background-color,color] duration-200 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none pointer-coarse:min-h-11',
              appearance === 'dark'
                ? active
                  ? 'focus-visible:ring-offset-garrafa-900 bg-white/[0.11] text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)] focus-visible:ring-white/80'
                  : 'focus-visible:ring-offset-garrafa-900 text-white/72 hover:bg-white/[0.06] hover:text-white focus-visible:ring-white/80 active:bg-white/[0.1]'
                : active
                  ? 'bg-brand-50 text-brand-700 focus-visible:ring-brand-600'
                  : 'text-text-secondary hover:bg-surface-secondary hover:text-text-primary focus-visible:ring-brand-500 active:bg-surface-tertiary',
            )}
          >
            <item.icon
              className={cn(
                'h-[1.125rem] w-[1.125rem] shrink-0',
                appearance === 'dark' && active && 'text-mostarda',
              )}
              aria-hidden="true"
            />
            <span>{item.label}</span>
            {item.lockedPlan ? (
              <span
                className={cn(
                  'ml-auto inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.6875rem] font-semibold',
                  appearance === 'dark'
                    ? 'bg-white/10 text-white/60'
                    : 'bg-surface-secondary text-text-secondary',
                )}
              >
                <LockKeyhole className="h-3 w-3" aria-hidden="true" />
                <span className="sr-only">Disponível no plano</span>
                {item.lockedPlan}
              </span>
            ) : null}
          </Link>
        );
        return (
          <div key={`${item.label}-${item.href}`}>
            {startsGroup ? (
              <p
                className={cn(
                  'px-3 pb-1.5 text-xs font-medium',
                  index > 0 && 'pt-3',
                  appearance === 'dark' ? 'text-white/50' : 'text-text-muted',
                )}
              >
                {item.group}
              </p>
            ) : null}
            {link}
          </div>
        );
      })}
    </nav>
  );
}

function AccountMenu({
  userName,
  tenantRole,
  theme,
  onToggleTheme,
}: {
  userName: string;
  tenantRole: TenantRole;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const logoutRef = useRef<HTMLButtonElement>(null);
  const roleLabel = TENANT_ROLE_LABELS[tenantRole];

  useEffect(() => {
    if (!open) return;
    logoutRef.current?.focus();

    function handlePointerDown(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    }

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={wrapperRef}
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Abrir menu da conta de ${userName}, ${roleLabel}`}
        aria-expanded={open}
        aria-controls="dashboard-account-menu"
        onClick={() => setOpen((current) => !current)}
        className="focus-visible:ring-brand-600 hover:bg-surface-secondary flex min-h-10 max-w-[15rem] items-center gap-2.5 rounded-lg px-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none pointer-coarse:min-h-11"
      >
        <span className="bg-garrafa-100 text-garrafa-900 flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold">
          {getInitials(userName)}
        </span>
        <span className="hidden min-w-0 sm:block">
          <span className="text-text-primary block truncate text-sm font-semibold">{userName}</span>
          <span className="text-text-muted block text-xs">{roleLabel}</span>
        </span>
        <ChevronDown
          className={cn(
            'text-text-muted h-4 w-4 shrink-0 transition-transform',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id="dashboard-account-menu"
          role="group"
          aria-label="Ações da conta"
          className="bg-surface shadow-raised animate-rise absolute top-[calc(100%+0.5rem)] right-0 z-50 w-60 rounded-xl p-1.5"
        >
          <div className="border-border mb-1 border-b px-2.5 pt-2 pb-2.5">
            <p className="text-text-primary truncate text-sm font-semibold">{userName}</p>
            <p className="text-text-muted mt-0.5 text-xs">{roleLabel}</p>
          </div>
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              className="hover:bg-surface-secondary flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium"
            >
              {theme === 'dark' ? (
                <Sun size={16} aria-hidden="true" />
              ) : (
                <Moon size={16} aria-hidden="true" />
              )}
              {theme === 'dark' ? 'Modo claro' : 'Modo escuro'}
            </button>
          )}
          <form action="/api/auth/logout" method="POST">
            <button
              ref={logoutRef}
              type="submit"
              className="text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sair da conta
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function AccountFooter({ userName, tenantRole }: { userName: string; tenantRole: TenantRole }) {
  return (
    <div className="border-border border-t pt-4">
      <p className="text-text-primary truncate px-3 text-sm font-semibold">{userName}</p>
      <p className="text-text-muted mt-0.5 px-3 text-xs">{TENANT_ROLE_LABELS[tenantRole]}</p>
      <form action="/api/auth/logout" method="POST" className="mt-1">
        <Button type="submit" variant="ghost" className="text-text-secondary w-full justify-start">
          <LogOut aria-hidden="true" /> Sair
        </Button>
      </form>
    </div>
  );
}

function StoreClock({ timeZone, initialNowIso }: { timeZone: string; initialNowIso: string }) {
  const [now, setNow] = useState(() => new Date(initialNowIso));

  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const dateLabel = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
    .format(now)
    .replace('.', '');
  const weekdayAndTime = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(now)
    .replace('.', '');

  return (
    <div
      className="text-text-secondary flex items-center gap-2 text-sm"
      aria-label={`Data e hora da loja: ${dateLabel}, ${weekdayAndTime}`}
    >
      <time className="whitespace-nowrap" dateTime={now.toISOString()}>
        {weekdayAndTime}
      </time>
      <span className="text-text-muted" aria-hidden="true">
        ·
      </span>
      <time className="text-text-muted whitespace-nowrap" dateTime={now.toISOString()}>
        {dateLabel}
      </time>
    </div>
  );
}

function MobileOperationsPanel({
  realtimeLabel,
  realtimeDot,
}: {
  realtimeLabel: string;
  realtimeDot: string;
}) {
  const operations = useDashboardOperations();

  return (
    <section
      className="bg-surface shadow-card mb-5 rounded-xl p-3"
      aria-label="Controles operacionais dos pedidos"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-text-primary flex items-center gap-2 text-sm font-semibold">
          <span className={cn('h-2 w-2 shrink-0 rounded-full', realtimeDot)} aria-hidden="true" />
          <span aria-live="polite">{realtimeLabel}</span>
        </p>
        {operations.recentOrderCount > 0 ? (
          <span className="bg-brand-600 rounded-full px-2 py-0.5 text-xs font-semibold text-white tabular-nums">
            {Math.min(operations.recentOrderCount, 9)} novo(s)
          </span>
        ) : null}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!operations.onToggleSound || operations.soundActivating}
          aria-pressed={operations.soundEnabled}
          onClick={() => operations.onToggleSound?.()}
        >
          {operations.soundEnabled ? (
            <Volume2 aria-hidden="true" />
          ) : (
            <VolumeX aria-hidden="true" />
          )}
          {operations.soundActivating
            ? 'Ativando…'
            : operations.soundEnabled
              ? 'Som ativo'
              : 'Ativar som'}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!operations.onRefresh || operations.isRefreshing}
          aria-busy={operations.isRefreshing}
          onClick={() => operations.onRefresh?.()}
        >
          <RefreshCw
            className={operations.isRefreshing ? 'animate-spin' : undefined}
            aria-hidden="true"
          />
          {operations.isRefreshing ? 'Atualizando…' : 'Atualizar'}
        </Button>
        {operations.recentOrderCount > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="col-span-2"
            disabled={!operations.onOpenLatestOrder}
            onClick={() => operations.onOpenLatestOrder?.()}
          >
            <Bell aria-hidden="true" /> Abrir pedido mais recente
          </Button>
        ) : null}
      </div>
    </section>
  );
}

/**
 * Barra inferior no celular: o que o lojista mais usa fica a um toque; o resto
 * continua no menu "Mais".
 */
function MobileBottomNav({
  pathname,
  activeStoreId,
  newOrderCount,
  onOpenMenu,
}: {
  pathname: string;
  activeStoreId: string | null;
  newOrderCount: number;
  onOpenMenu: () => void;
}) {
  const prefetchOnIntent = useIntentPrefetch();
  const fallbackHref = '/dashboard/stores';
  const currentPath = useOptimisticPathname(pathname);
  const activePath =
    activeStoreId && /^\/dashboard\/(plan|delivery)(\/|$)/.test(currentPath)
      ? '/dashboard/stores/' + activeStoreId
      : currentPath;
  const items = [
    {
      href: activeStoreId ? '/dashboard' : fallbackHref,
      label: 'Início',
      icon: LayoutDashboard,
      exact: true,
    },
    {
      href: activeStoreId ? '/dashboard/orders' : fallbackHref,
      label: 'Pedidos',
      icon: ShoppingBag,
      badge: newOrderCount,
    },
    {
      href: activeStoreId ? '/dashboard/catalog' : fallbackHref,
      label: 'Catálogo',
      icon: UtensilsCrossed,
    },
    {
      href: activeStoreId ? `/dashboard/stores/${activeStoreId}` : fallbackHref,
      label: 'Loja',
      icon: Store,
    },
  ];

  const isActive = (item: (typeof items)[number]) =>
    item.exact ? activePath === item.href : activePath.startsWith(item.href);
  // Páginas que só existem no menu (Clientes, Cupons…) marcam o botão Mais.
  const moreActive = !items.some(isActive);
  const itemClass =
    'focus-visible:ring-brand-600 flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset';
  const iconClass = (active: boolean) =>
    cn(
      'relative flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-200',
      active && 'bg-brand-50',
    );

  return (
    <nav
      aria-label="Atalhos do painel"
      className="dashboard-bottom-nav border-border bg-surface/95 fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-md xl:hidden"
    >
      {items.map((item) => {
        const active = isActive(item);
        const badge = item.badge ?? 0;
        return (
          <Link
            key={item.label}
            href={item.href}
            {...prefetchOnIntent(item.href)}
            aria-current={active ? 'page' : undefined}
            aria-label={
              badge > 0
                ? `${item.label}, ${badge} ${badge === 1 ? 'pedido novo' : 'pedidos novos'}`
                : undefined
            }
            className={cn(itemClass, active ? 'text-brand-700' : 'text-text-secondary')}
          >
            <span className={iconClass(active)}>
              <item.icon className="h-5 w-5" aria-hidden="true" />
              {badge > 0 ? (
                <span
                  className="bg-brand-600 ring-surface animate-rise absolute -top-1 right-1 min-w-[1.125rem] rounded-full px-1 text-center text-[0.625rem] leading-[1.125rem] font-bold text-white tabular-nums ring-2"
                  aria-hidden="true"
                >
                  {badge > 9 ? '9+' : badge}
                </span>
              ) : null}
            </span>
            {item.label}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={onOpenMenu}
        className={cn(itemClass, moreActive ? 'text-brand-700' : 'text-text-secondary')}
      >
        <span className={iconClass(moreActive)}>
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
        </span>
        Mais
      </button>
    </nav>
  );
}

function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
  if (event.key === 'Home') {
    event.currentTarget.querySelector<HTMLAnchorElement>('a')?.focus();
  }
}

export function DashboardShell({
  children,
  userName,
  tenantRole,
  stores,
  activeStore,
  activeStoreUrl = null,
  activeStoreTimeZone,
  initialNowIso,
  canViewCoupons = false,
  canOperatePos = false,
  canViewOffers = false,
  canViewKds = false,
  canViewDiningRoom = false,
  canViewReports = false,
  canCloseDay = false,
  canUseAssistant = false,
  canViewCustomers = false,
  canViewLoyalty = false,
  merchantPush,
  storeStatus = null,
  canViewOrders = false,
  lockedNav,
}: DashboardShellProps) {
  const pathname = usePathname();
  const isOverview = pathname === '/dashboard';
  const storeSettings = /^\/dashboard\/(stores|delivery|plan)(\/|$)/.test(pathname);
  const storeHome = pathname === '/dashboard/stores/' + activeStore?.id;
  const { theme, toggle: toggleTheme } = useDeviceTheme('pedidolocal:dashboard-theme');
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const isOrdersWorkspace = pathname.startsWith('/dashboard/orders');
  const isKdsWorkspace = pathname.startsWith('/dashboard/kds');
  const isPosWorkspace = pathname.startsWith('/dashboard/pos');
  const operations = useDashboardOperations();
  const hasNotifications = useNotifications() !== null;
  const trimmedSearch = operations.search.trim();
  const hasActiveSearch = /^#?\d+$/.test(trimmedSearch) || trimmedSearch.length >= 2;
  const newOrderCount = useNewOrderBadge(canViewOrders && !isKdsWorkspace, pathname);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;

    const desktopQuery = window.matchMedia('(min-width: 80rem)');
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (!event.matches) return;
      setMobileSearchOpen(false);
    };

    desktopQuery.addEventListener('change', closeOnDesktop);
    return () => desktopQuery.removeEventListener('change', closeOnDesktop);
  }, []);

  const realtimeLabel = {
    unavailable: 'Atualização automática',
    connecting: 'Conectando…',
    connected: 'Tempo real ativo',
    degraded: 'Conexão degradada',
  }[operations.realtimeState];
  const realtimeDot = {
    unavailable: 'bg-info',
    connecting: 'bg-warning',
    connected: 'bg-success',
    degraded: 'bg-warning',
  }[operations.realtimeState];

  const shell = isKdsWorkspace ? (
    <div className="kds-dashboard-shell min-h-dvh">{children}</div>
  ) : (
    <div
      className={cn(
        'dashboard-shell bg-surface-secondary min-h-dvh xl:grid xl:grid-cols-[15rem_minmax(0,1fr)]',
        isOverview && 'overview-shell',
        isOverview && theme === 'dark' && 'dark theme-dark',
      )}
      data-bottom-nav={isPosWorkspace ? 'false' : 'true'}
    >
      <aside className="dashboard-sidebar bg-garrafa-900 sticky top-0 hidden h-dvh p-4 xl:flex xl:flex-col">
        <div className="px-1 py-1">
          <Brand inverse />
        </div>
        <div className="mt-8 flex-1 overflow-y-auto">
          <Navigation
            pathname={pathname}
            activeStoreId={activeStore?.id ?? null}
            canViewCoupons={canViewCoupons}
            canOperatePos={canOperatePos}
            canViewOffers={canViewOffers}
            canViewKds={canViewKds}
            canViewDiningRoom={canViewDiningRoom}
            canViewReports={canViewReports}
            canCloseDay={canCloseDay}
            canUseAssistant={canUseAssistant}
            canViewCustomers={canViewCustomers}
            canViewLoyalty={canViewLoyalty}
            lockedNav={lockedNav}
            appearance="dark"
          />
        </div>
        <InstallAppButton
          appName={PANEL_APPS.painel.shortName}
          appearance="dark"
          className="mb-2 w-full"
        />
        {merchantPush && (
          <div className="mb-2">
            <StorePushSubscription storeName={merchantPush.storeName} />
          </div>
        )}
        {isOrdersWorkspace && (
          <div className="mb-2 px-3 py-2 text-white/65">
            <p className="flex items-center gap-2 text-xs font-medium">
              <span className={cn('h-1.5 w-1.5 rounded-full', realtimeDot)} aria-hidden="true" />
              {realtimeLabel}
            </p>
            <p className="mt-1 text-[0.6875rem] text-white/45">
              {operations.recentOrderCount > 0
                ? `${operations.recentOrderCount} novo(s) nesta sessão`
                : 'Fila sincronizada automaticamente'}
            </p>
          </div>
        )}
        <div className="mt-2 flex items-center gap-2 border-t border-white/10 px-3 pt-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-[0.6875rem] font-bold text-white/80">
            {activeStore ? getInitials(activeStore.name) : 'P'}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-semibold text-white/80">
              {activeStore?.name ?? MERCHANT_BRAND_NAME}
            </span>
            <span className="block text-[0.6875rem] text-white/45">Painel do estabelecimento</span>
          </span>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="dashboard-mobile-header border-border bg-surface/95 sticky top-0 z-30 flex min-h-16 items-center gap-2 border-b px-3 backdrop-blur-md xl:hidden">
          {activeStore ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <Link
                href="/dashboard"
                aria-label={`${MERCHANT_BRAND_NAME} — ir para a visão geral`}
                className="focus-visible:ring-brand-500 shrink-0 rounded-md focus-visible:ring-2 focus-visible:outline-none"
              >
                <PratocaLogo
                  variant="symbol"
                  tone={isOverview && theme === 'dark' ? 'dark' : 'light'}
                  alt=""
                  className="size-9"
                />
              </Link>
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label={`Abrir menu do painel — loja ${activeStore.name}`}
                className="focus-visible:ring-brand-500 hover:bg-surface-secondary flex min-h-11 min-w-0 items-center gap-1 rounded-lg px-1.5 text-left focus-visible:ring-2 focus-visible:outline-none"
              >
                <span className="text-text-primary truncate text-[0.9375rem] leading-tight font-bold">
                  {activeStore.name}
                </span>
                <ChevronDown className="text-text-muted h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="min-w-0 flex-1">
              <Brand inverse={isOverview && theme === 'dark'} />
            </div>
          )}
          <div className="flex shrink-0 items-center gap-1">
            {storeStatus && !storeHome ? (
              <MobileStoreStatus
                storeStatus={storeStatus}
                share={
                  activeStore && activeStoreUrl
                    ? { storeName: activeStore.name, storeUrl: activeStoreUrl }
                    : undefined
                }
              />
            ) : null}
            {isOrdersWorkspace ? (
              <Dialog.Root open={mobileSearchOpen} onOpenChange={setMobileSearchOpen}>
                <Dialog.Trigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="relative"
                    id="orders-mobile-search-trigger"
                    aria-label={hasActiveSearch ? 'Abrir busca, busca ativa' : 'Buscar pedidos'}
                  >
                    <Search aria-hidden="true" />
                    {hasActiveSearch ? (
                      <span
                        className="bg-brand-600 absolute top-1 right-1 h-2 w-2 rounded-full ring-2 ring-white"
                        aria-hidden="true"
                      />
                    ) : null}
                  </Button>
                </Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className="orders-mobile-search-overlay data-[state=open]:animate-fade fixed inset-0 z-40 bg-[rgb(20_18_15/0.45)]" />
                  <Dialog.Content
                    className="orders-mobile-search-sheet border-border bg-surface fixed top-0 right-0 left-0 z-50 mx-auto w-full max-w-xl rounded-b-2xl border border-t-0 px-4 pb-4 shadow-md focus:outline-none"
                    style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
                    aria-describedby="orders-mobile-search-description"
                    onOpenAutoFocus={(event) => {
                      event.preventDefault();
                      mobileSearchInputRef.current?.focus();
                    }}
                    onCloseAutoFocus={(event) => {
                      if (
                        typeof window.matchMedia === 'function' &&
                        window.matchMedia('(min-width: 80rem)').matches
                      ) {
                        event.preventDefault();
                        document.getElementById('orders-desktop-search-input')?.focus();
                      }
                    }}
                  >
                    <header className="flex min-h-11 items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Dialog.Title className="text-text-primary text-lg font-bold">
                          Buscar pedidos
                        </Dialog.Title>
                        <Dialog.Description
                          id="orders-mobile-search-description"
                          className="text-text-secondary mt-0.5 text-sm"
                        >
                          Localize por número, cliente, telefone ou pagamento.
                        </Dialog.Description>
                      </div>
                      <Dialog.Close asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="shrink-0"
                          aria-label="Fechar busca"
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </Dialog.Close>
                    </header>

                    <form
                      role="search"
                      aria-label="Buscar na central de pedidos"
                      className="mt-4"
                      onSubmit={(event) => {
                        event.preventDefault();
                        setMobileSearchOpen(false);
                      }}
                    >
                      <div className="relative">
                        <Search
                          className="text-text-muted pointer-events-none absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2"
                          aria-hidden="true"
                        />
                        <input
                          ref={mobileSearchInputRef}
                          id="orders-mobile-search-input"
                          type="search"
                          inputMode="search"
                          enterKeyHint="search"
                          autoComplete="off"
                          spellCheck={false}
                          maxLength={80}
                          value={operations.search}
                          onChange={(event) => operations.setSearch(event.target.value)}
                          placeholder="Pedido, cliente, telefone…"
                          aria-label="Buscar pedidos"
                          className="border-border bg-surface text-text-primary placeholder:text-text-muted focus-visible:ring-brand-500 h-12 w-full rounded-lg border pr-12 pl-10 text-base focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                        />
                        {operations.search ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="absolute top-1/2 right-0.5 -translate-y-1/2"
                            aria-label="Limpar busca"
                            onClick={() => {
                              operations.setSearch('');
                              mobileSearchInputRef.current?.focus();
                            }}
                          >
                            <X aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>

                      <Button type="submit" className="mt-3 w-full">
                        Ver pedidos
                      </Button>
                    </form>
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            ) : null}
            {isOrdersWorkspace ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="relative"
                id="orders-mobile-filter-trigger"
                aria-haspopup="dialog"
                aria-expanded={operations.filtersOpen}
                aria-controls="orders-mobile-filter-sheet"
                aria-label={
                  operations.activeFilterCount > 0
                    ? `Abrir filtros avançados, ${operations.activeFilterCount} ${operations.activeFilterCount === 1 ? 'filtro ativo' : 'filtros ativos'}`
                    : 'Abrir filtros avançados'
                }
                disabled={!operations.onOpenFilters}
                onClick={() => operations.onOpenFilters?.()}
              >
                <SlidersHorizontal aria-hidden="true" />
                {operations.activeFilterCount > 0 ? (
                  <span className="bg-brand-600 absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 font-mono text-[0.625rem] leading-4 text-white">
                    {Math.min(operations.activeFilterCount, 9)}
                  </span>
                ) : null}
              </Button>
            ) : null}
            <NotificationBell />
            {activeStoreUrl && !isOrdersWorkspace ? (
              <Button asChild variant="ghost" size="icon">
                <a
                  href={activeStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Ver cardápio em nova aba"
                >
                  <ExternalLink aria-hidden="true" />
                </a>
              </Button>
            ) : null}
            <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
              {/* Com a barra inferior, o menu abre pelo nome da loja ou pelo botão Mais. */}
              {isPosWorkspace || !activeStore ? (
                <Dialog.Trigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Abrir menu do painel">
                    <Menu aria-hidden="true" />
                  </Button>
                </Dialog.Trigger>
              ) : null}
              <Dialog.Portal>
                <Dialog.Overlay className="panel-backdrop fixed inset-0 z-40 bg-[rgb(20_18_15/0.45)]" />
                <Dialog.Content className="bg-surface shadow-overlay panel-motion panel-motion-drawer fixed inset-y-0 right-0 z-50 flex w-[min(88vw,20rem)] flex-col rounded-l-2xl p-4 focus:outline-none">
                  <div className="flex min-h-11 items-center justify-between">
                    <Dialog.Title className="text-text-primary text-lg font-bold">
                      Menu do painel
                    </Dialog.Title>
                    <Dialog.Close asChild>
                      <Button variant="ghost" size="icon" aria-label="Fechar menu do painel">
                        <X aria-hidden="true" />
                      </Button>
                    </Dialog.Close>
                  </div>
                  <div className="mt-4 flex-1 overflow-y-auto" onKeyDown={handleMenuKeyDown}>
                    <StoreSwitcher
                      effectiveStatus={storeStatus}
                      stores={stores}
                      activeStore={activeStore}
                      returnTo={pathname}
                      className="mb-5 w-full"
                    />
                    {activeStore && activeStoreUrl ? (
                      <StoreShareCard
                        variant="compact"
                        className="border-border mb-5 border-b pb-5"
                        storeName={activeStore.name}
                        storeUrl={activeStoreUrl}
                      />
                    ) : null}
                    {isOrdersWorkspace ? (
                      <MobileOperationsPanel
                        realtimeLabel={realtimeLabel}
                        realtimeDot={realtimeDot}
                      />
                    ) : null}
                    <Navigation
                      pathname={pathname}
                      activeStoreId={activeStore?.id ?? null}
                      canViewCoupons={canViewCoupons}
                      canOperatePos={canOperatePos}
                      canViewOffers={canViewOffers}
                      canViewKds={canViewKds}
                      canViewDiningRoom={canViewDiningRoom}
                      canViewReports={canViewReports}
                      canCloseDay={canCloseDay}
                      canUseAssistant={canUseAssistant}
                      canViewCustomers={canViewCustomers}
                      canViewLoyalty={canViewLoyalty}
                      lockedNav={lockedNav}
                      onNavigate={() => setMenuOpen(false)}
                    />
                    <InstallAppButton
                      appName={PANEL_APPS.painel.shortName}
                      className="mt-5 w-full"
                    />
                    {merchantPush && (
                      <div className="mt-5 border-t pt-5">
                        <StorePushSubscription
                          storeName={merchantPush.storeName}
                          surface="mobile-menu"
                        />
                      </div>
                    )}
                  </div>
                  {isOverview && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={toggleTheme}
                      className="mb-2 w-full"
                    >
                      {theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
                      {theme === 'dark' ? 'Modo claro' : 'Modo escuro'}
                    </Button>
                  )}
                  <AccountFooter userName={userName} tenantRole={tenantRole} />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </header>

        <header className="dashboard-desktop-header border-border bg-surface/90 sticky top-0 z-30 hidden h-16 items-center gap-4 border-b px-5 backdrop-blur-md xl:flex">
          {isOverview && storeStatus && activeStore && stores.length === 1 ? (
            <MobileStoreStatus
              storeStatus={storeStatus}
              share={
                activeStoreUrl
                  ? { storeName: activeStore.name, storeUrl: activeStoreUrl }
                  : undefined
              }
              trigger={
                <button type="button" className="overview-button overview-store-header">
                  <Store className="text-brand-500 size-[18px]" aria-hidden="true" />
                  <span className="min-w-0 truncate text-[15px]">{activeStore.name}</span>
                  <span
                    className={cn(
                      'ml-1 flex items-center gap-1.5 text-[13px]',
                      storeStatus.state === 'OPEN' ? 'text-success' : 'text-text-secondary',
                    )}
                  >
                    <span
                      className={cn(
                        'size-2 rounded-full',
                        STATE_PRESENTATION[storeStatus.state].dot,
                      )}
                      aria-hidden="true"
                    />
                    {STATE_PRESENTATION[storeStatus.state].label}
                  </span>
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
              }
            />
          ) : (
            <StoreSwitcher
              effectiveStatus={storeStatus}
              stores={stores}
              activeStore={activeStore}
              returnTo={pathname}
              className="w-[min(16rem,24vw)] shrink-0"
            />
          )}
          {isOverview && stores.length > 1 && storeStatus && (
            <MobileStoreStatus storeStatus={storeStatus} />
          )}
          {isOrdersWorkspace ? (
            <div className="relative max-w-xl min-w-52 flex-1">
              <Search
                className="text-text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                id="orders-desktop-search-input"
                type="search"
                maxLength={80}
                value={operations.search}
                onChange={(event) => operations.setSearch(event.target.value)}
                placeholder="Buscar pedido, cliente, telefone ou pagamento"
                aria-label="Buscar na central de pedidos"
                className="border-border bg-surface text-text-primary placeholder:text-text-muted focus-visible:ring-brand-500 h-11 w-full rounded-lg border px-10 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
              />
            </div>
          ) : (
            <span className="flex-1" />
          )}
          <div className="ml-auto flex min-w-0 items-center gap-1.5">
            {(isOverview || storeSettings) && canUseAssistant && activeStore && (
              <AiAssistantLauncher storeId={activeStore.id} inHeader />
            )}
            {activeStoreTimeZone && (
              <div className="hidden min-[1400px]:block">
                <StoreClock timeZone={activeStoreTimeZone} initialNowIso={initialNowIso} />
              </div>
            )}
            {isOrdersWorkspace && (
              <>
                {/* A central de notificações substitui este atalho. */}
                {hasNotifications ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={
                      operations.recentOrderCount > 0
                        ? `Abrir pedido mais recente, ${operations.recentOrderCount} novo(s)`
                        : 'Nenhum pedido novo nesta sessão'
                    }
                    disabled={!operations.onOpenLatestOrder || operations.recentOrderCount === 0}
                    onClick={() => operations.onOpenLatestOrder?.()}
                    className="relative"
                  >
                    <Bell aria-hidden="true" />
                    {operations.recentOrderCount > 0 && (
                      <span className="bg-brand-600 absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 font-mono text-[0.625rem] leading-4 text-white">
                        {Math.min(operations.recentOrderCount, 9)}
                      </span>
                    )}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={
                    operations.soundEnabled
                      ? 'Desativar som de novos pedidos'
                      : 'Ativar som de novos pedidos'
                  }
                  aria-pressed={operations.soundEnabled}
                  disabled={!operations.onToggleSound || operations.soundActivating}
                  onClick={() => operations.onToggleSound?.()}
                >
                  {operations.soundEnabled ? (
                    <Volume2 aria-hidden="true" />
                  ) : (
                    <VolumeX aria-hidden="true" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Atualizar pedidos"
                  disabled={!operations.onRefresh || operations.isRefreshing}
                  aria-busy={operations.isRefreshing}
                  onClick={() => operations.onRefresh?.()}
                >
                  <RefreshCw
                    className={operations.isRefreshing ? 'animate-spin' : undefined}
                    aria-hidden="true"
                  />
                </Button>
                <span className="sr-only" aria-live="polite">
                  <Wifi aria-hidden="true" /> {realtimeLabel}
                </span>
              </>
            )}
            <NotificationBell />
            <AccountMenu
              userName={userName}
              tenantRole={tenantRole}
              theme={isOverview ? theme : undefined}
              onToggleTheme={isOverview ? toggleTheme : undefined}
            />
          </div>
        </header>

        <main
          className={cn(
            'w-full',
            isOverview && 'overview-main',
            storeSettings && 'store-workspace',
            isOrdersWorkspace
              ? 'px-3 py-4 sm:px-4 xl:max-w-none xl:px-4 xl:py-5'
              : 'mx-auto max-w-7xl px-4 py-6 sm:px-6 xl:px-8 xl:py-8',
            // Espaço para a barra inferior do celular.
            !isPosWorkspace && 'pb-24 xl:pb-8',
          )}
        >
          {children}
        </main>
        {/* O PDV tem a própria barra inferior (carrinho) no celular. */}
        {isPosWorkspace ? null : (
          <MobileBottomNav
            pathname={pathname}
            activeStoreId={activeStore?.id ?? null}
            newOrderCount={newOrderCount}
            onOpenMenu={() => setMenuOpen(true)}
          />
        )}
        {!isOverview && !storeSettings && canUseAssistant && activeStore ? (
          <AiAssistantLauncher storeId={activeStore.id} />
        ) : null}
      </div>
    </div>
  );

  return merchantPush ? (
    <StorePushSubscriptionProvider
      key={merchantPush.storeId}
      publicVapidKey={merchantPush.publicVapidKey}
    >
      {shell}
    </StorePushSubscriptionProvider>
  ) : (
    shell
  );
}
