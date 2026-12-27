'use client';

import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import {
  Bike,
  CalendarClock,
  CheckCheck,
  Clock,
  ClockAlert,
  CircleCheck,
  PackageCheck,
  Printer,
  QrCode,
  ReceiptText,
  Settings,
  ShoppingBag,
  Star,
  TriangleAlert,
  UserRoundCheck,
  Wallet,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { PratocaLogo } from '@/components/brand/pratoca-logo';
import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import type { NotificationKind } from '@/domain/notifications/kinds';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { cn } from '@/lib/utils';

import { fetchNotificationPage, markNotificationsRead, openNotificationById } from '../client';
import { groupByDay, unreadLabel, whenLabel } from '../presentation';
import type { NotificationFilter, NotificationItem } from '../types';
import { notificationKeys, useNotifications } from './notifications-provider';

const ICONS: Record<Exclude<NotificationKind, 'ANNOUNCEMENT'>, LucideIcon> = {
  NEW_ORDER: ShoppingBag,
  ORDER_LATE: Clock,
  PIX_TO_CONFIRM: QrCode,
  DELIVERY_ISSUE: Bike,
  LATE_ORDERS: ClockAlert,
  STALE_ORDERS: Clock,
  PRINTING_STOPPED: Printer,
  PAYMENT_PROBLEM: TriangleAlert,
  PAYMENT_ACCOUNT: TriangleAlert,
  INVOICE: ReceiptText,
  TRIAL_ENDING: CalendarClock,
  DAY_NOT_CLOSED: Wallet,
  REVIEWS_PENDING: Star,
  REVIEW_LOW: Star,
  REVIEW: Star,
  INVOICE_PAID: CircleCheck,
  INVITE_ACCEPTED: UserRoundCheck,
  OPTION_BACK: PackageCheck,
  PREP_TIME_ENDED: Clock,
};

const EMPTY_TEXT: Record<NotificationFilter, { title: string; description: string }> = {
  all: { title: 'Tudo em dia', description: 'Os avisos da loja aparecem aqui.' },
  pending: { title: 'Nada pendente', description: 'O que precisar de você aparece aqui.' },
  news: {
    title: 'Nenhuma novidade',
    description: `Os avisos do ${MERCHANT_BRAND_NAME} aparecem aqui.`,
  },
};

function useOnline() {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('online', onChange);
      window.addEventListener('offline', onChange);
      return () => {
        window.removeEventListener('online', onChange);
        window.removeEventListener('offline', onChange);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

/** "há 5 min" precisa andar mesmo sem aviso novo. */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(interval);
  }, []);
  return now;
}

export function NotificationRow({
  item,
  when,
  onOpen,
}: {
  item: NotificationItem;
  when: string;
  /** Ausente na prévia do Super Admin. */
  onOpen?: (item: NotificationItem) => void;
}) {
  const Icon = item.kind === 'ANNOUNCEMENT' ? null : ICONS[item.kind];
  return (
    <li className="border-border relative flex items-start gap-3 border-t px-4 py-3 first:border-t-0">
      {Icon ? (
        <span
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-full',
            item.needsAction
              ? 'bg-brand-50 text-brand-700'
              : 'bg-surface-secondary text-text-secondary',
          )}
        >
          <Icon className="size-5" aria-hidden="true" />
        </span>
      ) : (
        <PratocaLogo variant="symbol" alt="" className="size-10 shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onOpen?.(item)}
          className={cn(
            'focus-visible:after:ring-brand-500 block w-full text-left text-[0.9375rem] leading-snug break-words after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset',
            item.read ? 'text-text-primary font-medium' : 'text-text-primary font-bold',
          )}
        >
          {item.read ? null : <span className="sr-only">Não lida: </span>}
          {item.title}
        </button>
        {item.body ? (
          <p className="text-text-secondary mt-0.5 text-sm leading-snug break-words">{item.body}</p>
        ) : null}
        <p className="text-text-muted mt-1 text-xs">
          {when}
          {item.resolved ? ' · Resolvido' : ''}
        </p>
        {item.action ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            // Acima da área de toque da linha.
            className="relative z-10 mt-2 h-11"
            aria-label={`${item.action}: ${item.title}`}
            onClick={() => onOpen?.(item)}
          >
            {item.action}
          </Button>
        ) : null}
      </div>
      {item.read ? null : (
        <span className="bg-brand-500 mt-1.5 size-2.5 shrink-0 rounded-full" aria-hidden="true" />
      )}
    </li>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="text-text-secondary bg-surface-secondary px-4 py-2 text-sm font-semibold">
        {title}
      </h3>
      <ul>{children}</ul>
    </section>
  );
}

export function NotificationList({
  surface,
  onNavigate,
}: {
  surface: 'window' | 'page';
  onNavigate?: () => void;
}) {
  const notifications = useNotifications();
  if (!notifications) return null;
  return <ListContent surface={surface} onNavigate={onNavigate} notifications={notifications} />;
}

function ListContent({
  surface,
  onNavigate,
  notifications,
}: {
  surface: 'window' | 'page';
  onNavigate?: () => void;
  notifications: NonNullable<ReturnType<typeof useNotifications>>;
}) {
  const { storeId, timeZone, summary, refresh, goTo } = notifications;
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [notice, setNotice] = useState<{ message: string; href: string | null } | null>(null);
  const online = useOnline();
  const now = useMinuteClock();

  const query = useInfiniteQuery({
    queryKey: [...notificationKeys(storeId), 'list', filter],
    queryFn: ({ pageParam }) => fetchNotificationPage(storeId, filter, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: 0,
    retry: 1,
  });
  const pages = query.data?.pages;
  const pending = pages?.[0]?.pending ?? [];
  const items = pages?.flatMap((page) => page.items) ?? [];

  const markRead = useMutation({
    mutationFn: (before: string) => markNotificationsRead(storeId, before),
    onSuccess: refresh,
    onError: () =>
      setNotice({ message: 'Não foi possível marcar como lidas. Tente de novo.', href: null }),
  });

  function leaveTo(href: string) {
    onNavigate?.();
    goTo(href);
  }

  async function open(item: NotificationItem) {
    setNotice(null);
    try {
      const result = await openNotificationById(storeId, item.id);
      void refresh();
      if (result.state === 'missing') setNotice({ message: result.message, href: null });
      // Quem tocou em algo já marcado como resolvido só quer ver.
      else if (result.state === 'resolved' && !item.resolved) {
        setNotice({ message: result.message, href: result.href });
      } else if (result.href) leaveTo(result.href);
    } catch {
      // A leitura fica para depois; o lugar certo abre mesmo assim.
      if (item.href && navigator.onLine) leaveTo(item.href);
      else
        setNotice({ message: 'Sem internet. Tente de novo quando a conexão voltar.', href: null });
    }
  }

  const filters: { value: NotificationFilter; label: string; count: number }[] = [
    { value: 'all', label: 'Todas', count: 0 },
    { value: 'pending', label: 'Pendentes', count: summary.pending },
    { value: 'news', label: MERCHANT_BRAND_NAME, count: summary.news },
  ];
  const row = (item: NotificationItem) => (
    <NotificationRow
      key={item.id}
      item={item}
      when={whenLabel(item.occurredAt, timeZone, now)}
      onOpen={(value) => void open(value)}
    />
  );
  const hiddenPending = filter === 'all' ? summary.pending - pending.length : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-14 items-center justify-between gap-2 px-4 pt-2">
        {surface === 'window' ? (
          <h2 className="text-lg font-bold">Notificações</h2>
        ) : (
          <p className="text-text-secondary text-sm">
            {summary.unread > 0 ? unreadLabel(summary.unread) : 'Nenhuma não lida'}
          </p>
        )}
        <div className="flex shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-11"
            disabled={summary.unread === 0 || markRead.isPending || !pages?.[0]}
            onClick={() => pages?.[0] && markRead.mutate(pages[0].readAt)}
          >
            <CheckCheck aria-hidden="true" />
            Marcar lidas
          </Button>
          <Button asChild variant="ghost" size="icon" className="size-11">
            <Link
              href="/dashboard/notifications/settings"
              aria-label="Configurar avisos no celular"
              onClick={onNavigate}
            >
              <Settings aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>

      <div
        role="group"
        aria-label="Filtrar notificações"
        className="flex gap-2 overflow-x-auto px-4 pt-1 pb-3"
      >
        {filters.map(({ value, label, count }) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={cn(
              'focus-visible:ring-brand-500 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none pointer-coarse:h-11',
              filter === value
                ? 'bg-garrafa-900 border-transparent text-white'
                : 'border-border text-text-secondary',
            )}
          >
            {label}
            {count > 0 ? <span className="tabular-nums">{count}</span> : null}
          </button>
        ))}
      </div>

      {online ? null : (
        <p
          role="status"
          className="bg-warning-light text-warning flex items-center gap-2 px-4 py-2 text-sm font-semibold"
        >
          <WifiOff className="size-4 shrink-0" aria-hidden="true" />
          {pages ? 'Sem internet. Esta lista pode estar desatualizada.' : 'Sem internet.'}
        </p>
      )}
      {notice ? (
        <div
          role="status"
          className="bg-info-light text-info flex items-center justify-between gap-3 px-4 py-2 text-sm font-semibold"
        >
          <span>{notice.message}</span>
          {notice.href ? (
            <button
              type="button"
              className="min-h-11 shrink-0 underline"
              onClick={() => notice.href && leaveTo(notice.href)}
            >
              Ver mesmo assim
            </button>
          ) : null}
        </div>
      ) : null}

      <div
        className={cn('border-border border-t', surface === 'window' && 'min-h-0 overflow-y-auto')}
        aria-busy={query.isFetching}
      >
        {!pages && query.isError ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <p className="text-text-secondary text-sm">
              Não foi possível carregar as notificações.
            </p>
            <Button type="button" variant="outline" onClick={() => void query.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : !pages && online ? (
          <div role="status" className="space-y-4 p-4">
            <span className="sr-only">Carregando notificações…</span>
            {[0, 1, 2].map((key) => (
              <div key={key} className="flex gap-3" aria-hidden="true">
                <span className="bg-surface-secondary size-10 rounded-full" />
                <span className="flex-1 space-y-2">
                  <span className="bg-surface-secondary block h-4 w-3/4 rounded" />
                  <span className="bg-surface-secondary block h-3 w-1/2 rounded" />
                </span>
              </div>
            ))}
          </div>
        ) : pages && pending.length + items.length === 0 ? (
          <EmptyState bare {...EMPTY_TEXT[filter]} />
        ) : (
          <>
            {pending.length > 0 ? (
              <Section title="Precisam de você">{pending.map(row)}</Section>
            ) : null}
            {hiddenPending > 0 && pending.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                className="h-11 w-full rounded-none"
                onClick={() => setFilter('pending')}
              >
                Ver as {summary.pending} pendentes
              </Button>
            ) : null}
            {groupByDay(items, timeZone, now).map((group) => (
              <Section key={group.title} title={group.title}>
                {group.items.map(row)}
              </Section>
            ))}
            {query.hasNextPage ? (
              <Button
                type="button"
                variant="ghost"
                className="h-11 w-full rounded-none"
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                {query.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
              </Button>
            ) : null}
          </>
        )}
      </div>

      {surface === 'window' ? (
        <div className="border-border border-t p-2">
          <Button asChild variant="ghost" className="h-11 w-full">
            <Link href="/dashboard/notifications" onClick={onNavigate}>
              Ver todas
            </Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
