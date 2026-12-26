import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';

import { PageHeader } from '@/components/shared/page-header';
import { visibleNotificationKinds } from '@/domain/notifications/kinds';
import { PUSH_CATEGORIES, pushRule } from '@/domain/notifications/push';
import { PushDeviceCard } from '@/features/notifications/components/push-device-card';
import { PushPreferencesForm } from '@/features/notifications/components/push-preferences';
import { Permission } from '@/server/permissions';
import { getPushPreferences } from '@/server/services/notification-preferences.service';
import { getActiveStoreContext } from '@/server/services/store-context.service';
import { areStoreNotificationsEnabled } from '@/server/services/store-notification.service';
import { canUseStoreStaffPush } from '@/server/services/store-staff-push-subscription.service';

export const metadata: Metadata = { title: 'Avisos no celular' };

export default async function PushSettingsPage() {
  if (!areStoreNotificationsEnabled()) notFound();
  const active = await getActiveStoreContext(Permission.VIEW_STORE_OVERVIEW);
  if (!active) redirect('/dashboard/stores');
  const { session, store } = active;
  // O aparelho só é registrado para quem vê os pedidos.
  if (!canUseStoreStaffPush(session)) redirect('/dashboard/notifications');
  const kinds = visibleNotificationKinds(session);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Avisos no celular"
        description="Escolha o que faz seu celular tocar"
        backHref="/dashboard/notifications"
      />
      <div className="space-y-6">
        <PushDeviceCard storeName={store.name} />
        <PushPreferencesForm
          initial={await getPushPreferences(session)}
          categories={PUSH_CATEGORIES.filter((category) =>
            kinds.some((kind) => pushRule(kind)?.category === category),
          )}
          hasOperationAlerts={kinds.includes('PRINTING_STOPPED')}
        />
      </div>
    </div>
  );
}
