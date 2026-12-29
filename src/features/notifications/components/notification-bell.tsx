'use client';

import { Bell } from 'lucide-react';
import Link from 'next/link';
import { useState, type ComponentPropsWithoutRef } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

import { badgeCount, bellLabel } from '../presentation';
import { NotificationList } from './notification-list';
import { useNotifications } from './notifications-provider';

type BellTone = 'default' | 'kitchen';

function BellFace({ unread, hot, arrival }: { unread: number; hot: boolean; arrival: number }) {
  return (
    // A chave refaz a entrada animada só quando chega pedido, nunca ao recarregar.
    <span
      key={hot ? arrival : 'calm'}
      className="bell-face"
      data-hot={hot || undefined}
      data-arrived={(hot && arrival > 0) || undefined}
    >
      {hot ? (
        <>
          <span className="bell-wave" aria-hidden="true" />
          <span className="bell-wave bell-wave-late" aria-hidden="true" />
        </>
      ) : null}
      <Bell className="bell-icon size-5" fill={hot ? 'currentColor' : 'none'} aria-hidden="true" />
      {unread > 0 ? (
        <span className="bell-count" aria-hidden="true">
          {badgeCount(unread)}
        </span>
      ) : null}
    </span>
  );
}

function bellClass(tone: BellTone, className?: string) {
  return cn(
    'focus-visible:ring-brand-500 grid size-11 shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:outline-none',
    tone === 'kitchen' ? 'bell-kitchen' : 'text-text-primary',
    className,
  );
}

/** Sininho do topo: no celular abre a página; do tablet para cima, a janela. */
export function NotificationBell({
  tone = 'default',
  className,
}: {
  tone?: BellTone;
  className?: ComponentPropsWithoutRef<'button'>['className'];
}) {
  const notifications = useNotifications();
  const [open, setOpen] = useState(false);
  if (!notifications) return null;

  const { summary, arrival } = notifications;
  const label = bellLabel(summary.unread, summary.newOrders.length);
  const face = (
    <BellFace unread={summary.unread} hot={summary.newOrders.length > 0} arrival={arrival} />
  );

  return (
    <>
      <Link
        href="/dashboard/notifications"
        aria-label={label}
        className={cn(bellClass(tone, className), 'md:hidden')}
      >
        {face}
      </Link>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          type="button"
          aria-label={label}
          className={cn(bellClass(tone, className), 'max-md:hidden')}
        >
          {face}
        </PopoverTrigger>
        <PopoverContent
          align="end"
          collisionPadding={12}
          aria-label="Notificações"
          className="flex max-h-[min(40rem,var(--radix-popover-content-available-height))] w-[26rem] flex-col overflow-hidden p-0"
        >
          <NotificationList surface="window" onNavigate={() => setOpen(false)} />
        </PopoverContent>
      </Popover>
    </>
  );
}
