'use client';

import * as Dialog from '@radix-ui/react-dialog';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { LockKeyhole, Menu, X } from 'lucide-react';

import { PratocaLogo } from '@/components/brand/pratoca-logo';
import { MoreMenu } from '@/components/dashboard/more-menu';
import {
  isPanelItemActive,
  panelActivePath,
  type PanelNavItem,
} from '@/components/dashboard/panel-nav';
import { Button } from '@/components/ui/button';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { useOptimisticPathname } from '@/lib/navigation/navigation-progress';
import { useIntentPrefetch } from '@/lib/navigation/use-intent-prefetch';
import { cn } from '@/lib/utils';

export const MORE_HREF = '/dashboard/more';

/** Na barra e no menu estreito, estes nomes são mais curtos que no menu do computador. */
const SHORT_LABELS: Partial<Record<PanelNavItem['key'], string>> = {
  overview: 'Início',
  products: 'Catálogo',
};
const BOTTOM_KEYS: PanelNavItem['key'][] = ['overview', 'orders', 'pos', 'products'];
const RAIL_KEYS: PanelNavItem['key'][] = [
  'overview',
  'orders',
  'pos',
  'kds',
  'diningRoom',
  'products',
];

interface ShortcutsProps {
  items: PanelNavItem[];
  pathname: string;
  activeStoreId: string | null;
  newOrderCount: number;
}

/** O que a pessoa pode abrir, na ordem pedida, com o item da tela atual marcado. */
function useShortcuts(
  keys: PanelNavItem['key'][],
  { items, pathname, activeStoreId }: ShortcutsProps,
) {
  const activePath = panelActivePath(useOptimisticPathname(pathname), activeStoreId);
  return keys.flatMap((key) => {
    const item = items.find((candidate) => candidate.key === key);
    if (!item) return [];
    // Sem loja escolhida, todos levam à escolha da loja: nenhum fica marcado.
    const active = activeStoreId !== null && isPanelItemActive(item.href, activePath);
    return [{ ...item, label: SHORT_LABELS[key] ?? item.label, active }];
  });
}

function shortcutName(item: { label: string; lockedPlan?: string }, badge: number) {
  if (badge > 0) return `${item.label}, ${badge} ${badge === 1 ? 'pedido novo' : 'pedidos novos'}`;
  return item.lockedPlan ? `${item.label}, disponível no plano ${item.lockedPlan}` : undefined;
}

/** Barra inferior no celular: o que o lojista mais usa; o resto fica em "Mais". */
export function MobileBottomNav(props: ShortcutsProps) {
  const { pathname, newOrderCount } = props;
  const prefetchOnIntent = useIntentPrefetch();
  const shortcuts = useShortcuts(BOTTOM_KEYS, props);
  const links = [
    ...shortcuts,
    {
      key: 'more',
      href: MORE_HREF,
      label: 'Mais',
      icon: Menu,
      lockedPlan: undefined,
      // Páginas que só existem em "Mais" (Clientes, Cupons…) marcam este item.
      active: !shortcuts.some((item) => item.active),
    },
  ];

  return (
    <nav
      aria-label="Atalhos do painel"
      className="dashboard-bottom-nav border-border bg-surface fixed inset-x-0 bottom-0 z-30 grid auto-cols-[minmax(0,1fr)] grid-flow-col border-t md:hidden"
    >
      {links.map((item) => {
        const badge = item.key === 'orders' ? newOrderCount : 0;
        return (
          <Link
            key={item.key}
            href={item.href}
            {...prefetchOnIntent(item.href)}
            aria-current={
              item.active
                ? item.key === 'more' && pathname !== MORE_HREF
                  ? true
                  : 'page'
                : undefined
            }
            aria-label={shortcutName(item, badge)}
            className={cn(
              'focus-visible:ring-brand-600 flex flex-col items-center justify-center gap-0.5 text-[min(0.75rem,3.75vw)] font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
              item.active ? 'text-brand-700 font-bold' : 'text-text-secondary',
            )}
          >
            <span
              className={cn(
                'relative flex h-[30px] w-14 max-w-full items-center justify-center rounded-full transition-colors duration-200',
                item.active && 'bg-brand-100',
              )}
            >
              <item.icon className="size-[22px]" aria-hidden="true" />
              {badge > 0 ? (
                <span
                  className="ring-surface animate-rise absolute -top-1 right-1 min-w-[18px] rounded-full bg-[var(--overview-primary,#d3440f)] px-1 text-center text-xs leading-[18px] font-bold text-white tabular-nums ring-2"
                  aria-hidden="true"
                >
                  {badge > 9 ? '9+' : badge}
                </span>
              ) : null}
              {item.lockedPlan ? (
                <LockKeyhole
                  className="bg-surface absolute top-0 right-2 size-3.5 rounded-full p-px"
                  aria-hidden="true"
                />
              ) : null}
            </span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Menu estreito do tablet: ícone e nome. "Mais" abre um painel ao lado. */
export function TabletRail(props: ShortcutsProps) {
  const { pathname, activeStoreId, newOrderCount } = props;
  const prefetchOnIntent = useIntentPrefetch();
  const shortcuts = useShortcuts(RAIL_KEYS, props);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Guarda a tela em que foi aberto: ao mudar de tela ou de loja, o painel fecha sozinho.
  const place = `${pathname}|${activeStoreId}`;
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === place;
  const close = () => setOpenAt(null);

  return (
    <aside className="dashboard-rail bg-garrafa-900 sticky top-0 z-30 hidden h-dvh md:flex xl:hidden">
      <Link
        href="/dashboard"
        aria-label={`${MERCHANT_BRAND_NAME} — ir para a visão geral`}
        className="dashboard-rail-brand"
      >
        <PratocaLogo variant="symbol" tone="dark" alt="" className="size-10" />
      </Link>
      <nav aria-label="Menu do painel">
        {shortcuts.map((item) => {
          const badge = item.key === 'orders' ? newOrderCount : 0;
          const active = item.active && !open;
          return (
            <Link
              key={item.key}
              href={item.href}
              {...prefetchOnIntent(item.href)}
              aria-current={item.active ? 'page' : undefined}
              aria-label={shortcutName(item, badge)}
              data-active={active || undefined}
              onClick={close}
              className="dashboard-rail-item"
            >
              <span className="relative">
                <item.icon className="size-6" aria-hidden="true" />
                {badge > 0 ? (
                  <span className="dashboard-rail-badge animate-rise" aria-hidden="true">
                    {badge > 9 ? '9+' : badge}
                  </span>
                ) : null}
                {item.lockedPlan ? (
                  <LockKeyhole
                    className="bg-garrafa-900 absolute -top-1 -right-2.5 size-3.5 rounded-full p-px"
                    aria-hidden="true"
                  />
                ) : null}
              </span>
              {item.label}
            </Link>
          );
        })}
        {/* Sem travar a tela: o menu ao lado continua visível e clicável. */}
        <Dialog.Root
          modal={false}
          open={open}
          onOpenChange={(next) => setOpenAt(next ? place : null)}
        >
          <Dialog.Trigger asChild>
            <button
              ref={triggerRef}
              type="button"
              className="dashboard-rail-item"
              data-active={open || !shortcuts.some((item) => item.active) || undefined}
            >
              <Menu className="size-6" aria-hidden="true" />
              Mais
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            {open ? <div className="more-panel-backdrop xl:hidden" aria-hidden="true" /> : null}
            <Dialog.Content
              className="more-panel xl:hidden"
              aria-describedby={undefined}
              onClick={(event) => {
                if ((event.target as Element).closest('a')) close();
              }}
              onInteractOutside={(event) => {
                // O próprio botão "Mais" já fecha o painel.
                if (triggerRef.current?.contains(event.target as Node)) event.preventDefault();
              }}
            >
              <div className="more-panel-heading">
                <Dialog.Title>Mais</Dialog.Title>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon" aria-label="Fechar Mais">
                    <X aria-hidden="true" />
                  </Button>
                </Dialog.Close>
              </div>
              <MoreMenu panel />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </nav>
    </aside>
  );
}
