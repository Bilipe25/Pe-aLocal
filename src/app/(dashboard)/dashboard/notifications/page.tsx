import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { PageHeader } from '@/components/shared/page-header';
import { NotificationList } from '@/features/notifications/components/notification-list';
import { Permission } from '@/server/permissions';
import { getActiveStoreContext } from '@/server/services/store-context.service';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';

export const metadata: Metadata = { title: 'Notificações' };

export default async function NotificationsPage() {
  if (!areStoreNotificationsEnabled()) notFound();
  if (!(await getActiveStoreContext(Permission.VIEW_STORE_OVERVIEW))) redirect('/dashboard/stores');
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Notificações" />
      <div className="bg-surface shadow-card overflow-hidden rounded-xl">
        <NotificationList surface="page" />
      </div>
    </div>
  );
}
