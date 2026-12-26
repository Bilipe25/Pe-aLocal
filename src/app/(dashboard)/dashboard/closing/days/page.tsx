import { requireClosingPage } from '@/features/store-day/access';
import { DayList } from '@/features/store-day/components/day-list';
import { listStoreDays } from '@/server/services/store-day.service';

export const metadata = { title: 'Outros dias' };

export default async function ClosingDaysPage() {
  const { scope } = await requireClosingPage();
  return <DayList days={await listStoreDays(scope)} />;
}
