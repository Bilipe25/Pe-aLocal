import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

import { formatCurrency } from '@/lib/utils';
import type { DayListItemDto } from '@/types/store-day';

import { checkLabel, CLOSING, dayHref, dayLabel } from '../presentation';
import { Card, ClosingHeader, ClosingPage } from './parts';

/** Outros dias: fechados, o que está em curso e os que ficaram sem fechar. */
export function DayList({ days }: { days: DayListItemDto[] }) {
  return (
    <ClosingPage>
      <ClosingHeader title="Outros dias" subtitle="Fechamentos da loja" back={CLOSING} />
      <Card label="Dias">
        <ul>
          {days.map((day) => (
            <li key={day.date} className="border-border border-b last:border-b-0">
              <Link
                href={
                  day.status === 'CLOSED'
                    ? dayHref(day.date)
                    : day.status === 'FORGOTTEN'
                      ? `${CLOSING}?date=${day.date}`
                      : CLOSING
                }
                className="flex min-h-16 items-center gap-3 py-2.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{dayLabel(day.date)}</span>
                  <span
                    className={
                      day.status === 'FORGOTTEN'
                        ? 'text-warning block text-sm font-semibold'
                        : 'text-text-secondary block text-sm'
                    }
                  >
                    {day.status === 'OPEN'
                      ? 'Em andamento'
                      : day.status === 'FORGOTTEN'
                        ? 'Não fechado'
                        : checkLabel(day.check!, true) + (day.adjusted ? ' · com ajuste' : '')}
                  </span>
                </span>
                {day.totalCents === null ? null : (
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(day.totalCents)}
                  </span>
                )}
                <ChevronRight className="text-text-secondary size-5 shrink-0" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <p className="text-text-secondary px-1 text-sm">
        Dias de antes do Fechamento ser ligado estão só nos Relatórios.
      </p>
    </ClosingPage>
  );
}
