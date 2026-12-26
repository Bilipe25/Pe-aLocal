import Link from 'next/link';
import { notFound } from 'next/navigation';

import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_TYPES,
  announcementTarget,
  formatBrasilia,
} from '@/domain/notifications/announcements';
import { AnnouncementEndButton } from '@/features/announcements/components/announcement-end-button';
import {
  announcementMoment,
  TYPE_BADGE,
} from '@/features/announcements/components/announcement-list';
import {
  getAnnouncement,
  type AnnouncementDetail,
} from '@/server/services/platform-announcement.service';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';

export const metadata = { title: 'Aviso' };

function StoreGroup({
  title,
  stores,
  detail,
}: {
  title: string;
  stores: AnnouncementDetail['stores'];
  detail?: (store: AnnouncementDetail['stores'][number]) => string;
}) {
  if (stores.length === 0) return null;
  return (
    <section aria-label={title} className="bg-surface shadow-card overflow-hidden rounded-xl">
      <h2 className="border-border text-text-primary border-b px-4 py-3 font-semibold sm:px-5">
        {title} <span className="text-text-secondary tabular-nums">({stores.length})</span>
      </h2>
      <ul className="divide-border max-h-96 divide-y overflow-y-auto">
        {stores.map((store) => (
          <li
            key={store.storeId}
            className="flex items-center justify-between gap-4 px-4 py-3 text-sm sm:px-5"
          >
            <span className="text-text-primary min-w-0 wrap-anywhere">{store.name}</span>
            {detail ? <span className="text-text-secondary shrink-0">{detail(store)}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function AdminAnnouncementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!areStoreNotificationsEnabled()) notFound();
  const announcement = await getAnnouncement((await params).id);
  if (!announcement) notFound();
  const { status, stores } = announcement;
  const read = stores.filter((store) => store.firstReadAt);
  const facts = [
    ['Situação', `${status === 'SENT' ? 'Enviado: ' : ''}${announcementMoment(announcement)}`],
    ['Para', ANNOUNCEMENT_AUDIENCES[announcement.audience].description],
    ['Ao tocar, abre', announcementTarget(announcement.target)?.label ?? 'Nada'],
    [
      'Faixa no topo',
      announcement.bannerUntil ? `Até ${formatBrasilia(announcement.bannerUntil)}` : 'Não',
    ],
    ['No celular', announcement.pushEnabled ? 'Sim' : 'Não'],
    ['Enviado por', announcement.createdBy ?? 'Conta removida'],
    ...(announcement.sentAt ? [['Lido por', `${read.length} de ${stores.length} lojas`]] : []),
  ];

  return (
    <>
      <PageHeader
        title={announcement.title}
        backHref="/admin/announcements"
        actions={
          status === 'SCHEDULED' ? (
            <>
              <AnnouncementEndButton id={announcement.id} action="cancel" />
              <Link
                href={`/admin/announcements?edit=${announcement.id}`}
                className={buttonVariants()}
              >
                Editar
              </Link>
            </>
          ) : status === 'SENT' || status === 'SENDING' ? (
            <AnnouncementEndButton id={announcement.id} action="withdraw" />
          ) : undefined
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section
          aria-label="Aviso"
          className="bg-surface shadow-card space-y-4 rounded-xl p-4 sm:p-6"
        >
          <Badge variant={TYPE_BADGE[announcement.type]}>
            {ANNOUNCEMENT_TYPES[announcement.type].label}
          </Badge>
          <p className="text-text-primary wrap-anywhere">{announcement.message}</p>
          <dl>
            {facts.map(([label, value]) => (
              <div
                key={label}
                className="border-border flex justify-between gap-4 border-b py-2.5 text-sm last:border-b-0"
              >
                <dt className="text-text-secondary">{label}</dt>
                <dd className="text-text-primary text-right font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <div className="space-y-6">
          {announcement.sentAt ? (
            <>
              <StoreGroup
                title="Ainda não leram"
                stores={stores.filter((store) => store.deliveredAt && !store.firstReadAt)}
              />
              <StoreGroup
                title="Leram"
                stores={read}
                detail={(store) => (store.firstReadAt ? formatBrasilia(store.firstReadAt) : '')}
              />
              <StoreGroup
                title={status === 'SENDING' ? 'Recebendo agora' : 'Não receberam'}
                stores={stores.filter((store) => !store.deliveredAt)}
              />
            </>
          ) : announcement.audience === 'CHOSEN' ? (
            <StoreGroup title="Lojas escolhidas" stores={stores} />
          ) : null}
        </div>
      </div>
    </>
  );
}
