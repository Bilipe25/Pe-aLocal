import { formatCurrency } from '@/lib/utils';
import type { PublicDiningBillDto } from '@/types/dining-room';

const statusLabels: Record<string, string> = {
  AWAITING_PAYMENT: 'Aguardando o Pix',
  PENDING: 'Aguardando a loja aceitar',
  CONFIRMED: 'Confirmado',
  PREPARING: 'Em preparo',
  READY: 'Pronto, já vai para a mesa',
  DELIVERED: 'Servido',
};

/**
 * Conta da mesa para o cliente: valores e situação. Itens e nomes ficam de fora
 * porque todos da mesa usam o mesmo link e ele abre também longe da loja.
 */
export function DiningPublicBill({ bill }: { bill: PublicDiningBillDto }) {
  if (!bill.orders.length) return null;
  return (
    <section className="dining-public-bill" aria-labelledby="dining-public-bill-title">
      <h2 id="dining-public-bill-title">Conta da mesa</h2>
      <ul>
        {bill.orders.map((order) => (
          <li key={order.id}>
            <div className="dining-public-bill-row">
              <strong>Pedido #{order.orderNumber}</strong>
              <strong>{formatCurrency(order.totalCents)}</strong>
            </div>
            <p>
              {statusLabels[order.status] ?? 'Em andamento'} · {order.paid ? 'Pago' : 'A pagar'}
            </p>
          </li>
        ))}
      </ul>
      <dl>
        <div className="dining-public-bill-row">
          <dt>Total da mesa</dt>
          <dd>{formatCurrency(bill.totalCents)}</dd>
        </div>
        {bill.paidCents > 0 ? (
          <div className="dining-public-bill-row">
            <dt>Já pago</dt>
            <dd>{formatCurrency(bill.paidCents)}</dd>
          </div>
        ) : null}
        <div className="dining-public-bill-row dining-public-bill-pending">
          <dt>Falta pagar</dt>
          <dd>{formatCurrency(bill.pendingCents)}</dd>
        </div>
      </dl>
    </section>
  );
}
