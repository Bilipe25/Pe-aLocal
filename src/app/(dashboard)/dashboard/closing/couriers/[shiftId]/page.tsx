import { notFound } from 'next/navigation';
import { z } from 'zod';

import { orNotFound, requireClosingPage } from '@/features/store-day/access';
import { CourierSettle } from '@/features/store-day/components/courier-settle';
import { getCourierShift } from '@/server/services/store-day.service';

export const metadata = { title: 'Acertar com entregador' };

export default async function CourierSettlePage({
  params,
}: {
  params: Promise<{ shiftId: string }>;
}) {
  const { scope, store } = await requireClosingPage();
  const { shiftId } = await params;
  if (!z.string().uuid().safeParse(shiftId).success) notFound();
  const initial = await orNotFound(getCourierShift(scope, shiftId));
  return <CourierSettle key={shiftId} storeId={store.id} initial={initial} />;
}
