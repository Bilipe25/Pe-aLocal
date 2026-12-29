'use client';

import { formatPrintDateTime, PrintRow } from '@/features/pos/components/pos-print';
import { formatCurrency } from '@/lib/utils';
import type { ClosedDayDto } from '@/types/store-day';

import { closedDayRows, dayLabel, momentLabel } from '../presentation';

/** Resumo para a impressora de 58 ou 80 mm. Só aparece na impressão. */
export function ClosedDayPrint({
  storeName,
  day,
  printedAt,
}: {
  storeName: string;
  day: ClosedDayDto;
  printedAt: string;
}) {
  const { total, forms, cash, details, pending } = closedDayRows(day);
  return (
    <section className="pos-print-sheet" aria-label="Resumo do fechamento">
      <p className="pos-print-center pos-print-strong">{storeName}</p>
      <p className="pos-print-center">Controle interno · não é documento fiscal</p>
      <hr />
      <p className="pos-print-center pos-print-strong pos-print-item">
        Fechamento de {dayLabel(day.date)}
      </p>
      <hr />
      {total === null ? null : (
        <>
          <PrintRow label="Total recebido" value={formatCurrency(total)} strong />
          {forms.map((form) => (
            <PrintRow key={form.label} label={form.label} value={formatCurrency(form.cents)} />
          ))}
          <PrintRow label="Pedidos" value={String(day.summary.orderCount)} />
          <hr />
        </>
      )}
      {cash.map((row) => (
        <PrintRow key={row.label} label={row.label} value={row.value} />
      ))}
      {details.length ? <hr /> : null}
      {details.map((row) => (
        <PrintRow key={row.label} label={row.label} value={row.value} />
      ))}
      {pending.length ? (
        <>
          <hr />
          <p>Ficou pendente: {pending.join(', ')}</p>
        </>
      ) : null}
      {day.note ? <p>Explicação: {day.note}</p> : null}
      {day.corrected ? <p>Valores com os ajustes feitos depois de fechar.</p> : null}
      <hr />
      <p>
        Fechado por {day.closedByName}, {momentLabel(day.closedAt, day.summary.timeZone)}
      </p>
      <p>Impresso em {formatPrintDateTime(printedAt)}</p>
    </section>
  );
}
