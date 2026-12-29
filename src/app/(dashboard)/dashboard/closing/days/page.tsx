import { hideListSales } from '@/domain/store-day/visibility';
import { requireClosingPage } from '@/features/store-day/access';
import { DayList } from '@/features/store-day/components/day-list';
import { listStoreDays } from '@/server/services/store-day.service';

export const metadata = { title: 'Outros dias' };

export default async function ClosingDaysPage() {
  const { scope, seesSales } = await requireClosingPage();
  const days = await listStoreDays(scope);
  return <DayList days={seesSales ? days : hideListSales(days)} />;
}
