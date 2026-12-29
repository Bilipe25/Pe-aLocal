import { notFound } from 'next/navigation';

import { PageHeader } from '@/components/shared/page-header';
import { AnnouncementComposer } from '@/features/announcements/components/announcement-composer';
import { AnnouncementList } from '@/features/announcements/components/announcement-list';
import { getAnnouncementPushKey } from '@/server/services/announcement-test.service';
import {
  getAnnouncement,
  getAnnouncementAudience,
  listAnnouncements,
} from '@/server/services/platform-announcement.service';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';

export const metadata = { title: 'Avisos' };

type Param = string | string[] | undefined;
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

export default async function AdminAnnouncementsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: Param; edit?: Param }>;
}) {
  if (!areStoreNotificationsEnabled()) notFound();
  const params = await searchParams;
  const editId = first(params.edit);
  const [audience, board, found] = await Promise.all([
    getAnnouncementAudience(),
    listAnnouncements(Math.trunc(Number(first(params.page))) || 1),
    editId ? getAnnouncement(editId) : null,
  ]);
  const editing = found?.status === 'SCHEDULED' ? found : null;

  return (
    <>
      <PageHeader
        title={editing ? 'Editar aviso agendado' : 'Novo aviso'}
        description="Chega no sininho do painel das lojas"
        backHref={editing ? `/admin/announcements/${editing.id}` : undefined}
      />
      <AnnouncementComposer
        key={editing?.id ?? 'new'}
        audience={audience}
        editing={editing}
        publicVapidKey={getAnnouncementPushKey()}
      >
        {editing ? null : <AnnouncementList board={board} />}
      </AnnouncementComposer>
    </>
  );
}
