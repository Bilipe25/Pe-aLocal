'use client';

import { Check, Copy } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { orderItemsLabel } from '@/features/storefront/order-summary';
import { countdownLabel, useRemainingSeconds } from '@/hooks/use-remaining-seconds';
import { formatCurrency } from '@/lib/utils';
import type { CustomerOrderSummaryDTO } from '@/types/order-tracking';

// O desenho do QR só é baixado por quem tem um Pix para pagar.
const PixQr = dynamic(() => import('@/components/storefront/pix-qr').then((mod) => mod.PixQr), {
  ssr: false,
});

/** Pedido que ainda não chegou à loja porque falta o Pix automático. */
export function OrderPixCard({
  order,
  href,
  receivedAt,
  onExpire,
  repeating,
  repeatDisabled,
  onRepeat,
}: {
  order: CustomerOrderSummaryDTO;
  href: string;
  receivedAt: number;
  onExpire: () => void;
  repeating: string | null;
  repeatDisabled: boolean;
  onRepeat: () => void;
}) {
  const remaining = useRemainingSeconds(order.pix?.remainingSeconds ?? null, receivedAt);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const code = order.pix?.qrCode ?? null;
  const expired = remaining === 0;

  // Venceu com a tela aberta: confere no servidor se o pagamento não entrou no fim.
  const wasRunningRef = useRef(false);
  useEffect(() => {
    if (expired && wasRunningRef.current) onExpire();
    wasRunningRef.current = !expired;
  }, [expired, onExpire]);

  const copy = async () => {
    if (!code) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard-unavailable');
      await navigator.clipboard.writeText(code);
      setCopyFailed(false);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopyFailed(true);
    }
  };

  return (
    <li className="storefront-order-card is-pix">
      <div className="storefront-order-card-top">
        <span>Pedido #{order.orderNumber}</span>
        {order.totalCents ? <strong>{formatCurrency(order.totalCents)}</strong> : null}
      </div>
      <p className="storefront-order-card-status">{expired ? 'O Pix expirou' : 'Falta pagar'}</p>
      {expired ? (
        <p className="storefront-order-card-forecast">
          O pedido não foi para a loja. Se você já pagou, aguarde: a confirmação aparece aqui.
        </p>
      ) : (
        <p className="storefront-order-card-forecast">
          {code
            ? 'A loja recebe o pedido assim que o Pix cair.'
            : 'Seu Pix está sendo gerado. Abra o pedido para continuar.'}
        </p>
      )}
      {!expired && code && (
        <>
          <div className="storefront-order-pix-qr">
            <PixQr value={code} />
          </div>
          {remaining !== null && (
            <p className="storefront-order-pix-time">
              Vence em <strong>{countdownLabel(remaining)}</strong>
            </p>
          )}
        </>
      )}
      <div className="storefront-order-card-actions">
        {expired ? (
          <button
            type="button"
            className="storefront-primary-action"
            onClick={onRepeat}
            disabled={repeatDisabled}
          >
            {repeating ?? 'Pedir de novo'}
          </button>
        ) : code ? (
          <button type="button" className="storefront-primary-action" onClick={() => void copy()}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            <span aria-live="polite">{copied ? 'Código copiado' : 'Copiar código Pix'}</span>
          </button>
        ) : null}
        {copyFailed && code && !expired && (
          <label className="storefront-order-pix-code">
            <span role="alert">Não foi possível copiar. Selecione o código abaixo.</span>
            <textarea
              readOnly
              rows={3}
              value={code}
              aria-label="Pix Copia e Cola"
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
        )}
        <Link href={href} aria-label={`Ver pedido ${order.orderNumber}: ${orderItemsLabel(order)}`}>
          Ver pedido
        </Link>
      </div>
    </li>
  );
}
