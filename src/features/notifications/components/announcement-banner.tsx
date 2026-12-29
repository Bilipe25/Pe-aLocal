'use client';

import { ChevronRight, CircleAlert, Megaphone, Wrench, X } from 'lucide-react';
import { useState } from 'react';

import type { AnnouncementType } from '@/domain/notifications/announcements';
import { cn } from '@/lib/utils';

import { closeAnnouncementBanner } from '../client';
import type { AnnouncementBanner as Banner } from '../types';
import { useNotifications } from './notifications-provider';

const LOOK = {
  NEWS: { tone: 'bg-info-light text-info', icon: Megaphone },
  IMPORTANT: { tone: 'bg-error-light text-error', icon: CircleAlert },
  MAINTENANCE: { tone: 'bg-warning-light text-warning', icon: Wrench },
} satisfies Record<AnnouncementType, unknown>;

export function AnnouncementBannerView({
  banner,
  onOpen,
  onClose,
}: {
  banner: Banner;
  onOpen?: () => void;
  onClose?: () => void;
}) {
  const { tone, icon: Icon } = LOOK[banner.type];
  const text = (
    <>
      <Icon className="size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 wrap-anywhere">
        <strong className="block">{banner.title}</strong>
        <span className="text-text-primary">{banner.message}</span>
      </span>
    </>
  );
  const content = 'flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl p-4 text-left';
  return (
    <div className={cn('flex items-center rounded-xl text-sm', tone)}>
      {banner.href ? (
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            content,
            'focus-visible:ring-brand-600 focus-visible:ring-2 focus-visible:outline-none',
          )}
        >
          {text}
          <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
        </button>
      ) : (
        <div className={content}>{text}</div>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label={`Fechar aviso: ${banner.title}`}
        className="focus-visible:ring-brand-600 mr-1.5 grid size-11 shrink-0 place-items-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
      >
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Aviso do Super Admin no topo do painel, até a pessoa fechar ou a data acabar. */
export function AnnouncementBanner() {
  const notifications = useNotifications();
  const [closedId, setClosedId] = useState<string | null>(null);
  const banner = notifications?.summary.banner;
  if (!notifications || !banner || banner.id === closedId) return null;
  const { storeId, refresh, goTo } = notifications;

  function close(id: string) {
    setClosedId(id);
    // Sem internet, some desta tela e volta na próxima vez.
    void closeAnnouncementBanner(storeId, id)
      .catch(() => undefined)
      .then(refresh);
  }

  return (
    <div role="region" aria-label="Aviso importante" className="mb-4">
      <AnnouncementBannerView
        banner={banner}
        onClose={() => close(banner.id)}
        onOpen={() => {
          close(banner.id);
          if (banner.href) goTo(banner.href);
        }}
      />
    </div>
  );
}
