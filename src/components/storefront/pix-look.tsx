import type { ReactNode } from 'react';

/** Topo da tela de Pix: valor, situação e QR Code. */
export function PixSummaryCard({
  titleId,
  amount,
  payee,
  status,
  deadline,
  qr,
  qrHint = 'Pagando por outro aparelho? Leia o QR Code.',
}: {
  titleId: string;
  amount: string | null;
  payee?: string | null;
  status?: string;
  deadline?: ReactNode;
  qr?: ReactNode;
  qrHint?: string;
}) {
  return (
    <div className="storefront-tracking-card storefront-pix-summary">
      <h2 id={titleId}>Pague com Pix</h2>
      {amount && <p className="storefront-pix-amount">{amount}</p>}
      {payee && <p className="storefront-pix-payee">para {payee}</p>}
      {status && <p className="storefront-pix-status">{status}</p>}
      {deadline && <div className="storefront-pix-deadline">{deadline}</div>}
      {qr && (
        <>
          <div className="storefront-pix-qr">{qr}</div>
          <p className="storefront-pix-hint">{qrHint}</p>
        </>
      )}
    </div>
  );
}

/** Liga o envio ao pagamento: o pedido saiu, e ainda falta uma coisa. */
export function PixPendingNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="storefront-pix-pending" role="status">
      <strong>{title}</strong>
      <span>{children}</span>
    </div>
  );
}

export function PixSteps({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="storefront-tracking-card storefront-pix-steps" aria-label="Como pagar">
      {steps.map((step, index) => (
        <li key={index}>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}
