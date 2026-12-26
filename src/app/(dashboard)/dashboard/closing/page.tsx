import { redirect } from 'next/navigation';

import { orNotFound, requireClosingPage, validDate } from '@/features/store-day/access';
import { ClosingOverview } from '@/features/store-day/components/closing-overview';
import { dayHref } from '@/features/store-day/presentation';
import { getStoreDayView, isDayClosed } from '@/server/services/store-day.service';

export const metadata = { title: 'Fechamento' };

export default async function ClosingPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const { scope, store } = await requireClosingPage();
  const date = validDate((await searchParams).date);
  if (date && (await isDayClosed(scope, date))) redirect(dayHref(date));
  const initial = await orNotFound(getStoreDayView(scope, date));
  return (
    <ClosingOverview key={`${store.id}:${date}`} storeId={store.id} initial={initial} date={date} />
  );
}
