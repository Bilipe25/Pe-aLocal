import 'server-only';

import type { Prisma } from '@prisma/client';

import type { ResolvedReportPeriod } from '@/domain/reports/report-period';
import { inclusiveLocalDays } from '@/domain/reports/report-period';
import { NO_SALES, sumSales, type StoreSales } from '@/domain/reports/store-sales';
import { addLocalDays } from '@/features/stores/availability';
import { businessDayStart, type StoreSchedule } from '@/features/stores/next-business-day';
import { getDb } from '@/server/database/client';
import { NotFoundError } from '@/server/errors';
import * as salesRepo from '@/server/repositories/store-sales.repository';
import type { StoreScope } from '@/server/repositories/store-sales.repository';

type Client = Pick<Prisma.TransactionClient, 'store' | '$queryRaw'>;

/** Horários da loja, para saber onde cada dia de funcionamento começa e termina. */
export async function getStoreSchedule(
  { tenantId, storeId }: StoreScope,
  client: Pick<Client, 'store'> = getDb(),
): Promise<StoreSchedule> {
  const store = await client.store.findFirst({
    where: { id: storeId, tenantId },
    select: {
      timeZone: true,
      openingHours: {
        where: { isActive: true },
        select: { dayOfWeek: true, openTime: true, closeTime: true },
      },
      scheduleExceptions: {
        select: { date: true, type: true, openTime: true, closeTime: true },
      },
    },
  });
  if (!store) throw new NotFoundError('Loja');
  return store;
}

/** Do começo do dia da loja até o começo do seguinte: a madrugada fica com a noite anterior. */
export function storeDayWindow(schedule: StoreSchedule, date: string) {
  return {
    start: businessDayStart(schedule, date),
    end: businessDayStart(schedule, addLocalDays(date, 1)),
  };
}

export async function getSalesOfDay(
  scope: StoreScope,
  schedule: StoreSchedule,
  date: string,
  client?: Client,
): Promise<StoreSales> {
  const { start, end } = storeDayWindow(schedule, date);
  return (await salesRepo.querySales(scope, [start], end, client)).get(0) ?? { ...NO_SALES };
}

export type DailySales = StoreSales & { localDate: string };

/** Um item por dia do período, inclusive os dias sem venda. */
export async function getSalesByDay(
  scope: StoreScope,
  schedule: StoreSchedule,
  period: Pick<ResolvedReportPeriod, 'startLocalDate' | 'endLocalDate' | 'current'>,
): Promise<DailySales[]> {
  const count = inclusiveLocalDays(period.startLocalDate, period.endLocalDate);
  const dates = Array.from({ length: count }, (_, index) =>
    addLocalDays(period.startLocalDate, index),
  );
  const starts = dates.map((date) => businessDayStart(schedule, date));
  const sales = await salesRepo.querySales(scope, starts, period.current.end);
  return dates.map((localDate, index) => ({ localDate, ...(sales.get(index) ?? NO_SALES) }));
}

/**
 * Vendas do período e do anterior comparável. Se a loja ainda não vendia quando o anterior
 * começou, ele volta zerado: comparar com um pedaço de período mostraria alta falsa.
 */
export async function getComparedSales(
  scope: StoreScope,
  schedule: StoreSchedule,
  period: ResolvedReportPeriod,
) {
  const [days, previous, firstOrder] = await Promise.all([
    getSalesByDay(scope, schedule, period),
    salesRepo.querySales(scope, [period.previous.start], period.previous.end),
    salesRepo.firstOrderAt(scope),
  ]);
  const secondDay = businessDayStart(schedule, addLocalDays(period.previousStartLocalDate, 1));
  const hasBase = firstOrder !== null && firstOrder < secondDay;
  return {
    days,
    current: sumSales(days),
    previous: (hasBase && previous.get(0)) || { ...NO_SALES },
    hasBase,
    firstOrder,
  };
}
