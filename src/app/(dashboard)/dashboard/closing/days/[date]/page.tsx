import { notFound, redirect } from 'next/navigation';

import { hideClosedDaySales } from '@/domain/store-day/visibility';
import { orNotFound, requireClosingPage, validDate } from '@/features/store-day/access';
import { ClosedDay } from '@/features/store-day/components/closed-day';
import { CLOSING } from '@/features/store-day/presentation';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { getStoreAvailabilityStateForTenant } from '@/server/services/store-availability.service';
import { getClosedDay, getStoreDayNotice, isDayClosed } from '@/server/services/store-day.service';

export const metadata = { title: 'Dia fechado' };

export default async function ClosedDayPage({ params }: { params: Promise<{ date: string }> }) {
  const { scope, session, store, seesSales } = await requireClosingPage();
  const date = validDate((await params).date);
  if (!date) notFound();
  if (!(await isDayClosed(scope, date))) redirect(`${CLOSING}?date=${date}`);
  const closed = await orNotFound(getClosedDay(scope, date));
  const day = seesSales ? closed : hideClosedDaySales(closed);

  // Fechar o dia não mexe no horário da loja: só pergunta, e só a quem pode mudar.
  let stillOpen = null;
  if (store.status === 'OPEN' && hasTenantPermission(session, Permission.CHANGE_STORE_STATUS)) {
    const [notice, state] = await Promise.all([
      getStoreDayNotice(scope),
      getStoreAvailabilityStateForTenant(scope.tenantId, scope.storeId).catch(() => null),
    ]);
    if (notice?.todayClosed && notice.today === date && state?.availability.state === 'OPEN') {
      stillOpen = { configurationVersion: store.configurationVersion };
    }
  }
  return <ClosedDay storeId={store.id} storeName={store.name} day={day} stillOpen={stillOpen} />;
}
