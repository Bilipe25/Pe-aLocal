'use client';

import Link from 'next/link';
import { createContext, useContext, type ReactNode } from 'react';
import {
  Bell,
  BellOff,
  ChevronRight,
  ExternalLink,
  LoaderCircle,
  LockKeyhole,
  LogOut,
} from 'lucide-react';

import { LogoutForm } from '@/components/shared/logout-form';
import type { DashboardStoreStatus } from '@/components/dashboard/mobile-store-status';
import type { PanelNavItem } from '@/components/dashboard/panel-nav';
import { useStorePushSubscription } from '@/components/dashboard/store-push-subscription';
import { StoreSwitcher, type StoreSwitcherItem } from '@/components/dashboard/store-switcher';
import { InstallAppButton } from '@/components/pwa/install-app-button';
import { Button } from '@/components/ui/button';
import { useIntentPrefetch } from '@/lib/navigation/use-intent-prefetch';
import { PANEL_APPS } from '@/lib/pwa/manifest';
import { getInitials } from '@/lib/utils';

export interface MoreMenuData {
  items: PanelNavItem[];
  stores: StoreSwitcherItem[];
  activeStore: StoreSwitcherItem | null;
  activeStoreUrl: string | null;
  storeStatus: DashboardStoreStatus | null;
  userName: string;
  roleLabel: string;
  /** Vê os pedidos: pode ligar o som e os avisos neste aparelho. */
  hasDeviceAlerts: boolean;
}

/** O painel já calcula o que a pessoa pode abrir; a página "Mais" só mostra. */
export const MoreMenuContext = createContext<MoreMenuData | null>(null);

const GROUPS: { title: string; keys: PanelNavItem['key'][] }[] = [
  { title: 'Operação', keys: ['kds', 'diningRoom', 'closing'] },
  { title: 'Vender mais', keys: ['offers', 'coupons', 'loyalty'] },
  { title: 'Gestão', keys: ['customers', 'reports', 'assistant'] },
];

function Tile({ item }: { item: PanelNavItem }) {
  const prefetchOnIntent = useIntentPrefetch();
  return (
    <Link href={item.href} {...prefetchOnIntent(item.href)} className="more-tile">
      <item.icon className="size-6" aria-hidden="true" />
      <span className="more-tile-label">{item.label}</span>
      {item.lockedPlan ? (
        <span className="more-tile-lock">
          <LockKeyhole className="size-3" aria-hidden="true" />
          <span className="sr-only">, disponível no plano</span> {item.lockedPlan}
        </span>
      ) : null}
    </Link>
  );
}

function RowLink({
  href,
  icon,
  label,
  note,
  status,
  arrow = true,
}: {
  href: string;
  icon: ReactNode;
  label: string;
  note?: string | null;
  status?: string | null;
  arrow?: boolean;
}) {
  return (
    <Link href={href} className="more-row">
      {icon}
      <span className="min-w-0 flex-1">
        {label}
        {note ? (
          <span className="more-row-note" role="status">
            {note}
          </span>
        ) : null}
      </span>
      {status ? <span className="more-row-status">{status}</span> : null}
      {arrow ? <ChevronRight className="size-5" aria-hidden="true" /> : null}
    </Link>
  );
}

function DeviceAlertsRow() {
  const push = useStorePushSubscription();
  const state = push?.checked ? push.state : null;
  const on = state === 'enabled' || state === 'testing' || state === 'disabling';
  const busy = state === 'subscribing';
  const denied = state === 'permission-denied';
  // Bloqueado ou sem suporte: a tela de avisos explica o que fazer.
  const canEnable = busy || state === 'permission-default' || state === 'error';
  const Icon = state && !on ? BellOff : Bell;
  return (
    <div className="flex">
      <RowLink
        href="/dashboard/notifications/settings"
        label="Avisos neste aparelho"
        icon={<Icon className="size-[22px]" aria-hidden="true" />}
        note={state === 'error' ? push?.message : null}
        arrow={!canEnable}
        status={on ? 'Ligados' : denied ? 'Bloqueados' : null}
      />
      {canEnable ? (
        <button
          type="button"
          className="more-row-action"
          aria-label="Ativar avisos neste aparelho"
          disabled={busy}
          onClick={() => void push?.enable()}
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}
          Ativar
        </button>
      ) : null}
    </div>
  );
}

/**
 * `panel`: ao lado do menu do tablet, que já traz Cozinha e Salão. O título vem
 * de quem abre o painel.
 */
export function MoreMenu({ panel = false }: { panel?: boolean }) {
  const data = useContext(MoreMenuContext);
  if (!data) return null;
  const { items, stores, activeStore } = data;
  const store = items.find((item) => item.key === 'store');
  const closing = panel ? items.find((item) => item.key === 'closing') : undefined;
  return (
    <div className="more-menu" data-panel={panel || undefined}>
      {panel ? null : <h1>Mais</h1>}
      {stores.length > 1 ? (
        <section aria-labelledby="more-switch">
          <h2 id="more-switch">Trocar de loja</h2>
          <StoreSwitcher
            effectiveStatus={data.storeStatus}
            stores={stores}
            activeStore={activeStore}
            returnTo="/dashboard"
            className="w-full"
          />
        </section>
      ) : null}
      {GROUPS.slice(panel ? 1 : 0).map((group) => {
        const tiles = items.filter((item) => group.keys.includes(item.key));
        if (tiles.length === 0) return null;
        return (
          <section key={group.title} aria-label={group.title}>
            <h2>{group.title}</h2>
            <div className="more-tiles">
              {tiles.map((item) => (
                <Tile key={item.key} item={item} />
              ))}
            </div>
          </section>
        );
      })}
      <nav aria-label="Loja e aparelho" className="more-list">
        {closing ? (
          <RowLink
            href={closing.href}
            label="Fechamento do dia"
            icon={<closing.icon className="size-[22px]" aria-hidden="true" />}
          />
        ) : null}
        {store ? (
          <RowLink
            href={store.href}
            label={store.label}
            icon={<store.icon className="size-[22px]" aria-hidden="true" />}
          />
        ) : null}
        {data.activeStoreUrl ? (
          <a href={data.activeStoreUrl} target="_blank" rel="noreferrer" className="more-row">
            <ExternalLink className="size-[22px]" aria-hidden="true" />
            <span className="min-w-0 flex-1">Ver cardápio</span>
            <span className="sr-only">(abre em nova aba)</span>
            <ChevronRight className="size-5" aria-hidden="true" />
          </a>
        ) : null}
        {data.hasDeviceAlerts ? <DeviceAlertsRow /> : null}
        <InstallAppButton appName={PANEL_APPS.painel.shortName} appearance="row" />
      </nav>
      <div className="more-account">
        <span className="more-avatar" aria-hidden="true">
          {getInitials(data.userName)}
        </span>
        <span className="min-w-0 flex-1">
          <strong className="block truncate text-[15px] leading-5">{data.userName}</strong>
          <span className="text-text-secondary block text-sm">{data.roleLabel}</span>
        </span>
        <LogoutForm>
          <Button type="submit" variant="outline" className="overview-button">
            <LogOut aria-hidden="true" /> Sair
          </Button>
        </LogoutForm>
      </div>
    </div>
  );
}
