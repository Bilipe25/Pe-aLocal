import type {
  ClosedDayDto,
  DayListItemDto,
  StoreDaySummary,
  StoreDayView,
} from '@/types/store-day';

import type { DaySales } from './summary';

/**
 * Quem fecha o dia mas não vê vendas e relatórios recebe só a conta do caixa. Os totais são
 * apagados no servidor: não basta a tela esconder.
 */
const NO_SALES: DaySales = { totalCents: 0, forms: { PIX: 0, CARD: 0, CASH: 0 } };

function hideTotals(summary: StoreDaySummary): StoreDaySummary {
  return {
    ...summary,
    sales: NO_SALES,
    receipts: { PIX: 0, CARD: 0, CASH: 0 },
    orderCount: 0,
    averageCents: 0,
    deliveryFeeCents: 0,
    serviceFeeCents: 0,
    discountCents: 0,
    cancelled: { count: 0, cents: 0 },
    refunded: { count: 0, cents: 0 },
  };
}

export function hideViewSales(view: StoreDayView): StoreDayView {
  return { ...view, salesHidden: true, summary: hideTotals(view.summary) };
}

export function hideClosedDaySales(day: ClosedDayDto): ClosedDayDto {
  return {
    ...day,
    salesHidden: true,
    summary: hideTotals(day.summary),
    corrected: day.corrected && { ...day.corrected, sales: NO_SALES },
  };
}

export function hideListSales(days: DayListItemDto[]): DayListItemDto[] {
  return days.map((day) => ({ ...day, totalCents: null }));
}
