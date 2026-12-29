'use client';

import { Bot, Building2, LayoutDashboard, Megaphone, ReceiptText, Settings } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { cn } from '@/lib/utils';

const items = [
  { href: '/admin', label: 'Visão geral', icon: LayoutDashboard },
  { href: '/admin/tenants', label: 'Estabelecimentos', icon: Building2 },
  { href: '/admin/billing', label: 'Cobranças', icon: ReceiptText },
  { href: '/admin/announcements', label: 'Avisos', icon: Megaphone },
  { href: '/admin/ai', label: 'Uso de IA', icon: Bot },
  { href: '/admin/settings', label: 'Configurações', icon: Settings },
] as const;

function isCurrent(pathname: string, href: string) {
  return href === '/admin' ? pathname === href : pathname.startsWith(href);
}

function NavigationLinks({
  toReview,
  announcements,
}: {
  toReview: number;
  announcements: boolean;
}) {
  const pathname = usePathname();

  return items.map((item) => {
    if (item.href === '/admin/announcements' && !announcements) return null;
    const current = isCurrent(pathname, item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={current ? 'page' : undefined}
        className={cn(
          'relative flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors',
          current
            ? 'bg-brand-50 text-brand-700'
            : 'text-text-secondary hover:bg-surface-secondary hover:text-text-primary',
        )}
      >
        <item.icon className="h-4 w-4" aria-hidden="true" />
        {item.label}
        {item.href === '/admin/billing' && toReview > 0 ? (
          <span className="bg-info-light text-info rounded-full px-2 text-xs font-semibold">
            <span aria-hidden="true">{toReview}</span>
            <span className="sr-only">, {toReview} para conferir</span>
          </span>
        ) : null}
      </Link>
    );
  });
}

export function AdminNavigation({
  mobile = false,
  toReview = 0,
  announcements = false,
}: {
  mobile?: boolean;
  /** Faturas em que o dono avisou que pagou. */
  toReview?: number;
  /** Só com a central de notificações ligada. */
  announcements?: boolean;
}) {
  const navRef = useRef<HTMLElement>(null);
  const pathname = usePathname();
  // No celular o menu rola de lado: a página atual precisa aparecer inteira.
  useEffect(() => {
    const nav = navRef.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !current) return;
    const left = current.getBoundingClientRect().left - nav.getBoundingClientRect().left;
    nav.scrollLeft += left - (nav.clientWidth - current.offsetWidth) / 2;
  }, [pathname]);

  return (
    <nav
      ref={navRef}
      aria-label={mobile ? 'Administração geral no celular' : 'Administração geral'}
      className={
        mobile
          ? 'border-border mx-auto mt-3 flex max-w-7xl items-center gap-1 overflow-x-auto border-t pt-3 lg:hidden'
          : 'hidden items-center gap-1 lg:flex'
      }
    >
      <NavigationLinks toReview={toReview} announcements={announcements} />
    </nav>
  );
}
