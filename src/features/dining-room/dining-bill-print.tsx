'use client';

import { diningServiceFeeCents, DINING_SERVICE_FEE_PERCENT } from '@/domain/dining-room';
import {
  formatPrintDateTime,
  PrintRow,
  ThermalPrintRoot,
} from '@/features/pos/components/pos-print';
import { formatCurrency } from '@/lib/utils';
import type { DiningSessionDetailDto } from '@/types/dining-room';

function paperWidth() {
  try {
    // A mesma largura de bobina escolhida no PDV deste computador.
    return window.localStorage.getItem('pedidolocal:pos-paper') === '58' ? '58' : '80';
  } catch {
    return '80';
  }
}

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
  const fee = withServiceFee ? diningServiceFeeCents(pendingCents) : 0;
  return (
    <ThermalPrintRoot paper={paperWidth()}>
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
        <PrintRow label="Total" value={formatCurrency(totalConsideredCents)} strong />
        {paidCents > 0 ? <PrintRow label="Já pago" value={formatCurrency(paidCents)} /> : null}
        <PrintRow label="Falta pagar" value={formatCurrency(pendingCents)} strong />
        {fee > 0 ? (
          <>
            <PrintRow
              label={`Serviço ${DINING_SERVICE_FEE_PERCENT}% (opcional)`}
              value={formatCurrency(fee)}
            />
            <PrintRow label="Com serviço" value={formatCurrency(pendingCents + fee)} strong />
          </>
        ) : null}
        <hr />
        <p className="pos-print-center">Obrigado pela preferência!</p>
      </section>
    </ThermalPrintRoot>
  );
}
