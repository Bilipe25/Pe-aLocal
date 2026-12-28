'use client';

import { LogoutForm } from '@/components/shared/logout-form';
import { PratocaLogo } from '@/components/brand/pratoca-logo';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { PANEL_APPS } from '@/lib/pwa/manifest';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  LockKeyhole,
  LogOut,
  Moon,
  Search,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';

import { MoreMenuContext } from '@/components/dashboard/more-menu';
import { MORE_HREF, MobileBottomNav, TabletRail } from '@/components/dashboard/panel-shortcuts';
import {
  isPanelItemActive,
  panelActivePath,
  panelNavItems,
  type PanelNavAccess,
  type PanelNavItem,
} from '@/components/dashboard/panel-nav';
import { StoreSwitcher, type StoreSwitcherItem } from '@/components/dashboard/store-switcher';
import { Button } from '@/components/ui/button';
import { NotificationBell } from '@/features/notifications/components/notification-bell';
import { useNotifications } from '@/features/notifications/components/notifications-provider';
import { cn, getInitials } from '@/lib/utils';
import type { TenantRole } from '@/server/permissions';
import { PosChromeContext } from '@/components/dashboard/pos-chrome';
import { useDashboardOperations } from '@/components/dashboard/dashboard-operations-context';
import {
  MobileStoreStatus,
  type DashboardStoreStatus,
} from '@/components/dashboard/mobile-store-status';
import { useNewOrderBadge } from '@/components/dashboard/use-new-order-badge';
import { InstallAppButton, useInstallMode } from '@/components/pwa/install-app-button';
import { AiAssistantLauncher } from '@/features/ai/components/ai-assistant-launcher';
import { useDeviceTheme } from '@/hooks/use-device-theme';
import { useOptimisticPathname } from '@/lib/navigation/navigation-progress';
import { useIntentPrefetch } from '@/lib/navigation/use-intent-prefetch';
import { StorePushSubscriptionProvider } from '@/components/dashboard/store-push-subscription';

interface DashboardShellProps extends PanelNavAccess {
  children: ReactNode;
  userName: string;
  tenantRole: TenantRole;
  stores: StoreSwitcherItem[];
  activeStore: StoreSwitcherItem | null;
  /** Link público do cardápio da loja ativa. */
  activeStoreUrl?: string | null;
  merchantPush?: { publicVapidKey: string; storeId: string; storeName: string };
  /** Status efetivo da loja ativa para o atalho do cabeçalho no celular. */
  storeStatus?: DashboardStoreStatus | null;
  /** Vê os pedidos: pode ligar o som e os avisos neste aparelho. */
  hasDeviceAlerts?: boolean;
}

/** O modo escuro só cobre a Visão geral. Fica guardado até valer para todas as telas. */
const DARK_THEME_AVAILABLE: boolean = false;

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
  items,
  pathname,
  activeStoreId,
  appearance = 'light',
  label,
  onNavigate,
}: {
  items: PanelNavItem[];
  pathname: string;
  activeStoreId: string | null;
  appearance?: 'light' | 'dark';
  /** Bloco de um item só: o nome vai para o leitor de tela, sem título à vista. */
  label?: string;
  onNavigate?: () => void;
}) {
  const prefetchOnIntent = useIntentPrefetch();
  const activePath = panelActivePath(useOptimisticPathname(pathname), activeStoreId);
  // Marca só o item mais específico: em /dashboard/catalog/categories, "Categorias" e não "Produtos".
  const activeHref = items
    .filter((item) => isPanelItemActive(item.href, activePath))
    .reduce<string | null>(
      (best, item) => (best === null || item.href.length > best.length ? item.href : best),
      null,
    );

  return (
    <nav
      aria-label={label ?? 'Navegação do estabelecimento'}
      className={appearance === 'dark' ? 'space-y-0.5' : 'space-y-1.5'}
    >
      {items.map((item, index) => {
        const active = item.href === activeHref;
        const startsGroup = index === 0 || items[index - 1]?.group !== item.group;
        const link = (
          <Link
            href={item.href}
            {...prefetchOnIntent(item.href)}
            aria-current={active ? 'page' : undefined}
            onClick={onNavigate}
            className={cn(
              'relative flex min-h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-[background-color,color] duration-200 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none pointer-coarse:min-h-11',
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
                appearance === 'dark' && active && 'text-brand-300',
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
          <div key={item.key}>
            {startsGroup && !label ? (
              <p
                className={cn(
                  'px-3 pb-1 text-xs font-medium',
                  index > 0 && 'pt-3',
                  appearance === 'dark' ? 'text-white/65' : 'text-text-muted',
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

/** Ligar, testar ou desligar os avisos deste aparelho. */
function DevicePushLink({ onNavigate }: { onNavigate: () => void }) {
  return (
    <Link
      href="/dashboard/notifications/settings"
      onClick={onNavigate}
      className="text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <Bell className="h-4 w-4" aria-hidden="true" />
      Avisos neste aparelho
    </Link>
  );
}

/** As instruções de instalação abrem por cima e ainda fazem parte do menu. */
function isOutsideMenu(menu: Element | null, target: Element) {
  return !menu?.contains(target) && !target.closest('[role="dialog"]');
}

function AccountMenu({
  userName,
  tenantRole,
  hasDevicePush,
  switcher,
  theme,
  onToggleTheme,
}: {
  userName: string;
  tenantRole: TenantRole;
  hasDevicePush: boolean;
  /** Trocar de loja, só com mais de uma. */
  switcher?: ReactNode;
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

    function isOutside(target: EventTarget | null) {
      return target instanceof Element && isOutsideMenu(wrapperRef.current, target);
    }

    function handlePointerDown(event: PointerEvent) {
      if (isOutside(event.target)) setOpen(false);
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
        // Sem destino (toque no Safari), quem decide é o toque fora do menu.
        const next = event.relatedTarget;
        if (next && isOutsideMenu(event.currentTarget, next)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Abrir menu da conta de ${userName}, ${roleLabel}`}
        aria-expanded={open}
        aria-controls="dashboard-account-menu"
        onClick={() => setOpen((current) => !current)}
        className="focus-visible:ring-brand-600 hover:bg-surface-secondary flex min-h-11 max-w-[12rem] items-center gap-2.5 rounded-lg px-1 text-left transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none xl:px-2"
      >
        <span className="bg-brand-100 text-text-primary flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold">
          {getInitials(userName)}
        </span>
        <span className="text-text-primary hidden min-w-0 truncate text-sm font-semibold xl:block">
          {userName.trim().split(/\s+/)[0]}
        </span>
        <ChevronDown
          className={cn(
            'text-text-muted hidden h-4 w-4 shrink-0 transition-transform xl:block',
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
          {switcher ? <div className="mb-1">{switcher}</div> : null}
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
          {hasDevicePush && <DevicePushLink onNavigate={() => setOpen(false)} />}
          <InstallAppButton appName={PANEL_APPS.painel.shortName} appearance="menu" />
          <LogoutForm>
            <button
              ref={logoutRef}
              type="submit"
              className="text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sair da conta
            </button>
          </LogoutForm>
        </div>
      )}
    </div>
  );
}

export function DashboardShell({
  children,
  userName,
  tenantRole,
  stores,
  activeStore,
  activeStoreUrl = null,
  merchantPush,
  storeStatus = null,
  hasDeviceAlerts = false,
  ...access
}: DashboardShellProps) {
  const pathname = usePathname();
  useInstallMode();
  const isOverview = pathname === '/dashboard';
  // Relatórios põe o botão da IA ao lado do título, para não cobrir os números.
  const isReports = pathname === '/dashboard/reports';
  const storeSettings = /^\/dashboard\/(stores|delivery|plan)(\/|$)/.test(pathname);
  const storeHome = pathname === '/dashboard/stores/' + activeStore?.id;
  const deviceTheme = useDeviceTheme('pedidolocal:dashboard-theme');
  const theme = DARK_THEME_AVAILABLE ? deviceTheme.theme : 'light';
  const toggleTheme = deviceTheme.toggle;
  const isMore = pathname === MORE_HREF;
  // Busca e som são da Central; a página de antigos é uma página comum.
  const isOrdersWorkspace = pathname === '/dashboard/orders';
  const isKdsWorkspace = pathname.startsWith('/dashboard/kds');
  // Fora do plano, a tela do PDV é só o convite: a barra de baixo continua.
  const isPosWorkspace = pathname.startsWith('/dashboard/pos') && access.canOperatePos === true;
  const [posActions, setPosActions] = useState<HTMLElement | null>(null);
  const [posTools, setPosTools] = useState<HTMLElement | null>(null);
  const [posFullScreen, setPosFullScreen] = useState(false);
  const fullScreen = isPosWorkspace && posFullScreen;
  const posChrome = useMemo(
    () => ({
      actions: posActions,
      tools: posTools,
      fullScreen: posFullScreen,
      setFullScreen: setPosFullScreen,
    }),
    [posActions, posFullScreen, posTools],
  );
  const operations = useDashboardOperations();
  const hasNotifications = useNotifications() !== null;
  const newOrderCount = useNewOrderBadge(
    Boolean(activeStore) && access.canViewOrders !== false && !isKdsWorkspace,
    pathname,
  );

  const activeStoreId = activeStore?.id ?? null;
  const items = panelNavItems(activeStoreId, access);

  // No PDV, o tablet usa a tela inteira: produtos, total e botão de finalizar precisam da largura.
  const hasRail = !isPosWorkspace;
  const shortcuts = { items, pathname, activeStoreId, newOrderCount };
  const share =
    activeStore && activeStoreUrl
      ? { storeName: activeStore.name, storeUrl: activeStoreUrl }
      : undefined;

  const shell = isKdsWorkspace ? (
    <div className="kds-dashboard-shell min-h-dvh">{children}</div>
  ) : (
    <div
      className={cn(
        'dashboard-shell bg-surface-secondary min-h-dvh',
        !fullScreen && 'xl:grid xl:grid-cols-[15rem_minmax(0,1fr)]',
        hasRail && 'md:grid md:grid-cols-[4.875rem_minmax(0,1fr)]',
        (isOverview || isMore) && 'overview-shell',
        isOverview && theme === 'dark' && 'dark theme-dark',
      )}
      data-bottom-nav={isPosWorkspace ? 'false' : 'true'}
    >
      <aside
        className={cn(
          'dashboard-sidebar bg-garrafa-900 sticky top-0 hidden h-dvh p-4',
          !fullScreen && 'xl:flex xl:flex-col',
        )}
      >
        <div className="px-1">
          <Brand inverse />
        </div>
        <div className="dashboard-sidebar-scroll">
          <Navigation
            items={items.filter((item) => item.key !== 'store')}
            pathname={pathname}
            activeStoreId={activeStoreId}
            appearance="dark"
          />
        </div>
        {/* "Minha loja" fica sempre à vista, no pé do menu. */}
        <div className="border-t border-white/10 pt-3">
          <Navigation
            items={items.filter((item) => item.key === 'store')}
            pathname={pathname}
            activeStoreId={activeStoreId}
            appearance="dark"
            label="Loja"
          />
        </div>
      </aside>
      {hasRail ? <TabletRail {...shortcuts} /> : null}

      <div className="min-w-0">
        {/* Um topo só para celular, tablet e computador. */}
        <header className="dashboard-header border-border bg-surface/95 sticky top-0 z-30 flex items-center gap-1 border-b backdrop-blur-md">
          <div className="dashboard-header-store">
            {isPosWorkspace ? (
              <div className="flex min-w-0 items-center gap-1 md:gap-3 xl:hidden">
                <Button
                  asChild
                  variant="ghost"
                  className="md:border-border-strong -ml-2 min-h-11 min-w-11 shrink-0 px-0 md:ml-0 md:border md:px-4"
                >
                  <Link href="/dashboard" aria-label="Sair do PDV">
                    <ArrowLeft className="size-5!" aria-hidden="true" />
                    <span className="max-md:hidden">Sair</span>
                  </Link>
                </Button>
                <div className="min-w-0">
                  <h1 className="text-text-primary truncate text-lg leading-tight font-bold">
                    Novo pedido
                  </h1>
                  {/* Com mais de uma loja, a pessoa precisa ver em qual está vendendo. */}
                  {stores.length > 1 && activeStore ? (
                    <p className="text-text-secondary truncate text-xs">{activeStore.name}</p>
                  ) : null}
                </div>
              </div>
            ) : null}
            <div
              className={
                isPosWorkspace ? 'hidden min-w-0 items-center gap-1.5 xl:flex' : 'contents'
              }
            >
              {activeStore ? (
                <>
                  <Link
                    href="/dashboard"
                    aria-label={`${MERCHANT_BRAND_NAME} — ir para a visão geral`}
                    className="focus-visible:ring-brand-500 -ml-1 grid size-11 shrink-0 place-items-center rounded-md focus-visible:ring-2 focus-visible:outline-none md:hidden"
                  >
                    <PratocaLogo
                      variant="symbol"
                      tone={isOverview && theme === 'dark' ? 'dark' : 'light'}
                      alt=""
                      className="size-9"
                    />
                  </Link>
                  {stores.length > 1 ? (
                    <StoreSwitcher
                      asTitle
                      stores={stores}
                      activeStore={activeStore}
                      returnTo={pathname}
                    />
                  ) : (
                    <span className="dashboard-store-name">{activeStore.name}</span>
                  )}
                </>
              ) : (
                <>
                  <div className="md:hidden">
                    <Brand inverse={isOverview && theme === 'dark'} />
                  </div>
                  <StoreSwitcher
                    stores={stores}
                    activeStore={null}
                    returnTo={pathname}
                    className="hidden w-64 md:block"
                  />
                </>
              )}
            </div>
          </div>
          {storeStatus && !storeHome ? (
            <div className={isPosWorkspace ? 'hidden xl:block' : 'contents'}>
              <MobileStoreStatus storeStatus={storeStatus} share={share} />
            </div>
          ) : null}
          {isOrdersWorkspace ? (
            <div className="relative hidden max-w-xl min-w-52 flex-1 xl:block">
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
                placeholder="Buscar número, nome ou telefone"
                aria-label="Buscar na central de pedidos"
                className="border-border bg-surface text-text-primary placeholder:text-text-muted focus-visible:ring-brand-500 h-11 w-full rounded-lg border px-10 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
              />
            </div>
          ) : (
            <span className="hidden flex-1 xl:block" />
          )}
          <div className="flex shrink-0 items-center gap-1 xl:gap-1.5">
            {(isOverview || storeSettings) && access.canUseAssistant && activeStore && (
              <div className="hidden xl:block">
                <AiAssistantLauncher storeId={activeStore.id} inHeader />
              </div>
            )}
            {isOrdersWorkspace && (
              <div className="hidden items-center gap-1.5 xl:flex">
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
              </div>
            )}
            {isPosWorkspace ? <div ref={setPosActions} className="mr-1 empty:hidden" /> : null}
            <NotificationBell />
            {isPosWorkspace ? <div ref={setPosTools} className="min-w-11" /> : null}
            <div className={isPosWorkspace ? 'hidden xl:block' : 'hidden md:block'}>
              <AccountMenu
                userName={userName}
                tenantRole={tenantRole}
                hasDevicePush={hasDeviceAlerts}
                switcher={
                  stores.length > 1 ? (
                    <StoreSwitcher
                      effectiveStatus={storeStatus}
                      stores={stores}
                      activeStore={activeStore}
                      returnTo={pathname}
                      className="w-full"
                    />
                  ) : null
                }
                theme={isOverview ? theme : undefined}
                onToggleTheme={DARK_THEME_AVAILABLE && isOverview ? toggleTheme : undefined}
              />
            </div>
          </div>
        </header>

        <main
          className={cn(
            'w-full',
            (isOverview || isMore) && 'overview-main',
            storeSettings && 'store-workspace',
            isOrdersWorkspace
              ? 'px-3 py-4 sm:px-4 xl:max-w-none xl:px-4 xl:py-4'
              : !isPosWorkspace && 'mx-auto max-w-7xl px-4 py-6 sm:px-6 xl:px-8 xl:py-8',
            // Espaço para a barra inferior do celular.
            !isPosWorkspace && 'pb-24 md:pb-8',
          )}
        >
          <PosChromeContext value={posChrome}>{children}</PosChromeContext>
        </main>
        {/* O PDV tem a própria barra inferior (carrinho) no celular. */}
        {isPosWorkspace ? null : <MobileBottomNav {...shortcuts} />}
        {!isOverview &&
        !isMore &&
        !storeSettings &&
        !isReports &&
        // No PDV o botão flutuante cobriria o total e o botão de finalizar.
        !isPosWorkspace &&
        access.canUseAssistant &&
        activeStore ? (
          <AiAssistantLauncher storeId={activeStore.id} />
        ) : null}
      </div>
    </div>
  );

  const framed = (
    <MoreMenuContext
      value={{
        items,
        stores,
        activeStore,
        activeStoreUrl,
        storeStatus,
        userName,
        roleLabel: TENANT_ROLE_LABELS[tenantRole],
        hasDeviceAlerts,
      }}
    >
      {shell}
    </MoreMenuContext>
  );

  return merchantPush ? (
    <StorePushSubscriptionProvider
      key={merchantPush.storeId}
      publicVapidKey={merchantPush.publicVapidKey}
    >
      {framed}
    </StorePushSubscriptionProvider>
  ) : (
    framed
  );
}
