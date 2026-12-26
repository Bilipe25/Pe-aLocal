import { redirect } from 'next/navigation';

import { orNotFound, requireClosingPage, validDate } from '@/features/store-day/access';
import { CashCount } from '@/features/store-day/components/cash-count';
import { dayHref } from '@/features/store-day/presentation';
import { getStoreDayView, isDayClosed } from '@/server/services/store-day.service';

export const metadata = { title: 'Contar o caixa' };

export default async function CashCountPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const { scope, store } = await requireClosingPage();
  const date = validDate((await searchParams).date);
  if (date && (await isDayClosed(scope, date))) redirect(dayHref(date));
  const initial = await orNotFound(getStoreDayView(scope, date));
  return <CashCount key={`${store.id}:${date}`} storeId={store.id} initial={initial} date={date} />;
}
