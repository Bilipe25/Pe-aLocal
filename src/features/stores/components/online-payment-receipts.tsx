import Link from 'next/link';

import { formatCurrency } from '@/lib/utils';
import type { OnlinePaymentReceiptsView } from '@/server/services/payment-provider-alert-query.service';

function formatMoment(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  })
    .format(new Date(value))
    .replace(',', ' às');
}

/** Quanto entrou pelo Pix automático no período, para a loja conferir. */
export function OnlinePaymentReceipts({ receipts }: { receipts: OnlinePaymentReceiptsView }) {
  const cards = [
    { label: 'Pix pagos', value: String(receipts.paidCount) },
    { label: 'Valor recebido', value: formatCurrency(receipts.grossAmount) },
    {
      label: 'Devolvido',
      value: formatCurrency(receipts.refundedAmount),
      hint: receipts.refundedCount ? `${receipts.refundedCount} reembolso(s)` : undefined,
    },
    { label: 'Líquido de devoluções', value: formatCurrency(receipts.netOfRefunds) },
  ];
  return (
    <section
      className="border-border bg-surface mb-5 rounded-xl border p-4 sm:p-5"
      aria-labelledby="online-receipts-heading"
    >
      <h2 id="online-receipts-heading" className="text-text-primary font-semibold">
        Recebimentos pelo Pix automático
      </h2>
      <p className="text-text-secondary mt-0.5 text-sm">Últimos {receipts.days} dias.</p>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="border-border rounded-lg border p-3">
            <dt className="text-text-secondary text-xs">{card.label}</dt>
            <dd className="text-text-primary mt-1 text-lg font-semibold tabular-nums">
              {card.value}
            </dd>
            {card.hint ? <dd className="text-text-muted text-xs">{card.hint}</dd> : null}
          </div>
        ))}
      </dl>
      {receipts.recent.length ? (
        <ul className="divide-border mt-4 divide-y text-sm">
          {receipts.recent.map((row) => (
            <li
              key={row.orderId}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <Link
                href={`/dashboard/orders?order=${encodeURIComponent(row.orderId)}`}
                className="text-text-primary font-medium underline-offset-2 hover:underline"
              >
                Pedido #{String(row.orderNumber).padStart(4, '0')}
              </Link>
              <span className="text-text-secondary">
                {formatMoment(row.paidAt, receipts.timeZone)}
              </span>
              <span className="text-text-primary tabular-nums">
                {formatCurrency(row.amount)}
                {row.refundedAmount ? (
                  <span className="text-error ml-2 text-xs">
                    −{formatCurrency(row.refundedAmount)} devolvido
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-text-secondary mt-3 text-sm">Nenhum Pix automático pago no período.</p>
      )}
      <p className="text-text-muted mt-3 text-xs">
        A taxa do Mercado Pago e a data em que o dinheiro fica disponível aparecem no app ou no site
        do Mercado Pago, em “Dinheiro liberado”.
      </p>
    </section>
  );
}
