import { cn } from '@/lib/utils';

export type OrderHistoryTone = 'active' | 'waiting' | 'done' | 'cancelled';

/** Pedido na lista de "Meus pedidos" do visual novo, com ou sem conta. */
export function OrderHistoryCard({
  orderNumber,
  tone,
  status,
  total,
  summary,
  estimate,
  meta,
  children,
}: {
  orderNumber: number;
  tone: OrderHistoryTone;
  status: string;
  total: string | null;
  summary: string | null;
  estimate?: string | null;
  meta: string;
  /** Botões do pedido. */
  children?: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        'storefront-order-card',
        (tone === 'active' || tone === 'waiting') && 'is-current',
      )}
    >
      <div className="storefront-order-card-top">
        <strong>Pedido #{orderNumber}</strong>
        {total && <strong>{total}</strong>}
      </div>
      <p className={`storefront-order-card-status is-${tone}`}>{status}</p>
      {estimate && <p className="storefront-order-card-estimate">{estimate}</p>}
      {summary && <p className="storefront-order-card-summary">{summary}</p>}
      <p className="storefront-order-card-meta">{meta}</p>
      {children && <div className="storefront-order-card-actions">{children}</div>}
    </li>
  );
}
