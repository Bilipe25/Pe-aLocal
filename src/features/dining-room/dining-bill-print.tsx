'use client';

import { diningServiceFeeCents, DINING_SERVICE_FEE_PERCENT } from '@/domain/dining-room';
import { formatPrintDateTime, PrintRow } from '@/features/pos/components/pos-print';
import { formatFeePercent } from '@/features/table-bill/presentation';
import { formatCurrency } from '@/lib/utils';
import type { DiningSessionDetailDto } from '@/types/dining-room';

/** Conta da mesa para conferência do cliente. Só aparece na impressão. */
export function DiningBillPrint({
  detail,
  printedAt,
  withServiceFee,
}: {
  detail: DiningSessionDetailDto;
  printedAt: string;
  withServiceFee: boolean;
}) {
  const orders = detail.orders.filter(
    (order) => order.status !== 'CANCELLED' && order.paymentStatus !== 'REFUNDED',
  );
  const { totalConsideredCents, paidCents, pendingCents } = detail.financialSummary;
  // A taxa da loja vale para a mesa toda; sem ela, o caixa pode só mostrar o cálculo.
  const { bill } = detail;
  const storeFee = bill?.serviceFee && !bill.serviceFee.waived ? bill.serviceFee : null;
  const paid = bill ? bill.receivedCents : paidCents;
  const pending = bill ? bill.remainingCents + bill.waitingCents : pendingCents;
  const fee = withServiceFee && !storeFee ? diningServiceFeeCents(pending) : 0;
  return (
    <section className="pos-print-sheet" aria-label="Conta da mesa">
      <p className="pos-print-center pos-print-strong">{detail.storeName}</p>
      <p className="pos-print-center">Conferência de conta · não é documento fiscal</p>
      <hr />
      <p className="pos-print-center pos-print-big">{detail.table.label}</p>
      <p className="pos-print-center">{formatPrintDateTime(printedAt)}</p>
      <hr />
      {orders.map((order) => (
        <div key={order.id} className="pos-print-line">
          <p className="pos-print-strong">
            Pedido #{order.orderNumber}
            {order.customerName ? ` · ${order.customerName}` : ''}
          </p>
          {order.items.map((item) => (
            <div key={item.id}>
              <PrintRow
                label={`${item.quantity}× ${item.name}`}
                value={formatCurrency(item.totalCents)}
              />
              {item.details.length ? (
                <p className="pos-print-detail">{item.details.join(', ')}</p>
              ) : null}
            </div>
          ))}
          <PrintRow
            label={order.paymentStatus === 'PAID' ? 'Total do pedido (pago)' : 'Total do pedido'}
            value={formatCurrency(order.total)}
          />
        </div>
      ))}
      <hr />
      {bill && storeFee ? (
        <>
          <PrintRow label="Consumo" value={formatCurrency(bill.consumptionCents)} />
          <PrintRow
            label={`Serviço ${formatFeePercent(storeFee.basisPoints)}% (opcional)`}
            value={formatCurrency(bill.serviceFeeCents)}
          />
        </>
      ) : null}
      <PrintRow
        label="Total"
        value={formatCurrency(bill?.totalCents ?? totalConsideredCents)}
        strong
      />
      {paid > 0 ? <PrintRow label="Já pago" value={formatCurrency(paid)} /> : null}
      <PrintRow label="Falta pagar" value={formatCurrency(pending)} strong />
      {fee > 0 ? (
        <>
          <PrintRow
            label={`Serviço ${DINING_SERVICE_FEE_PERCENT}% (opcional)`}
            value={formatCurrency(fee)}
          />
          <PrintRow label="Com serviço" value={formatCurrency(pending + fee)} strong />
        </>
      ) : null}
      <hr />
      <p className="pos-print-center">Obrigado pela preferência!</p>
    </section>
  );
}
