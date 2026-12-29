import { Megaphone } from 'lucide-react';
import Link from 'next/link';

import { EmptyState } from '@/components/shared/empty-state';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_TYPES,
  formatBrasilia,
  type AnnouncementStatus,
  type AnnouncementType,
} from '@/domain/notifications/announcements';
import type { AnnouncementBoard } from '@/server/services/platform-announcement.service';

export const TYPE_BADGE: Record<AnnouncementType, BadgeProps['variant']> = {
  NEWS: 'secondary',
  IMPORTANT: 'destructive',
  MAINTENANCE: 'warning',
};

/** Onde o aviso está: agendado, enviando, enviado, cancelado ou retirado. */
export function announcementMoment(item: {
  status: AnnouncementStatus;
  scheduledFor: Date | null;
  sentAt: Date | null;
}) {
  switch (item.status) {
    case 'SCHEDULED':
      return item.scheduledFor ? `Agendado: ${formatBrasilia(item.scheduledFor)}` : 'Agendado';
    case 'CANCELLED':
      return 'Cancelado';
    case 'SENDING':
      return 'Enviando';
    case 'WITHDRAWN':
      return 'Retirado';
    case 'SENT':
      return item.sentAt ? formatBrasilia(item.sentAt) : 'Enviado';
  }
}

const pageHref = (page: number) => `/admin/announcements${page > 1 ? `?page=${page}` : ''}`;

export function AnnouncementList({ board }: { board: AnnouncementBoard }) {
  return (
    <section aria-labelledby="announcements-sent" className="space-y-3">
      <h2 id="announcements-sent" className="text-text-primary text-heading font-semibold">
        Enviados e agendados
      </h2>
      {board.rows.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="size-6" />}
          title="Nenhum aviso ainda"
          description="O que você enviar aparece aqui."
        />
      ) : (
        <ul className="bg-surface shadow-card divide-border divide-y overflow-hidden rounded-xl">
          {board.rows.map((row) => (
            <li key={row.id}>
              <Link
                href={`/admin/announcements/${row.id}`}
                className="hover:bg-surface-secondary focus-visible:ring-brand-600 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3.5 text-sm focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset sm:grid-cols-[minmax(0,1fr)_6.5rem_10rem_5.5rem] sm:px-5"
              >
                <span className="min-w-0">
                  <span className="text-text-primary block font-semibold wrap-anywhere">
                    {row.title}
                  </span>
                  <span className="text-text-secondary">
                    {ANNOUNCEMENT_AUDIENCES[row.audience].description}
                  </span>
                </span>
                <span className="justify-self-end sm:justify-self-start">
                  <Badge variant={TYPE_BADGE[row.type]}>{ANNOUNCEMENT_TYPES[row.type].label}</Badge>
                </span>
                <span className="text-text-secondary">{announcementMoment(row)}</span>
                <span className="text-text-primary justify-self-end font-semibold tabular-nums">
                  {row.sentAt ? (
                    <>
                      <span className="sr-only">Lido por </span>
                      {row.read} de {row.stores}
                      <span className="text-text-secondary font-normal sm:hidden"> leram</span>
                    </>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {board.pageCount > 1 ? (
        <nav aria-label="Páginas" className="flex items-center justify-between gap-3 text-sm">
          {board.page > 1 ? (
            <Link
              href={pageHref(board.page - 1)}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              Anterior
            </Link>
          ) : (
            <span />
          )}
          <span className="text-text-secondary">
            Página {board.page} de {board.pageCount}
          </span>
          {board.page < board.pageCount ? (
            <Link
              href={pageHref(board.page + 1)}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              Próxima
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </section>
  );
}
