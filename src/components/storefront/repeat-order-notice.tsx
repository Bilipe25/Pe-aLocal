'use client';

import { Info, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  clearRepeatOrderNotice,
  readRepeatOrderNotice,
  repeatIssueReasonLabel,
  type RepeatOrderNotice as Notice,
} from '@/features/storefront/repeat-order';
import { formatCurrency } from '@/lib/utils';

function signedDifference(cents: number) {
  return `${cents > 0 ? '+' : '−'}${formatCurrency(Math.abs(cents))}`;
}

/**
 * Depois de "Pedir de novo", conta na sacola o que ficou de fora e o que mudou
 * de preço, para o cliente não fechar o pedido sem perceber.
 */
export function RepeatOrderNotice({ storeId }: { storeId: string }) {
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    // sessionStorage só existe no navegador; ler depois de montar evita
    // diferença entre o HTML do servidor e o do aparelho.
    queueMicrotask(() => setNotice(readRepeatOrderNotice(storeId)));
  }, [storeId]);

  if (!notice) return null;

  function dismiss() {
    clearRepeatOrderNotice(storeId);
    setNotice(null);
  }

  return (
    <div className="storefront-repeat-notice" role="status">
      <Info className="storefront-repeat-notice-icon" aria-hidden="true" />
      <div className="storefront-repeat-notice-body">
        {notice.issues.length > 0 ? (
          <>
            <p className="storefront-repeat-notice-title">
              {notice.issues.length === 1
                ? 'Um item do pedido anterior ficou de fora'
                : `${notice.issues.length} itens do pedido anterior ficaram de fora`}
            </p>
            <ul>
              {notice.issues.map((issue, index) => (
                <li key={`${issue.productName}-${index}`}>
                  <b>{issue.productName}</b>: {repeatIssueReasonLabel(issue.reason)}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {notice.withoutOptions?.length ? (
          <>
            <p className="storefront-repeat-notice-title">Acabou hoje</p>
            <ul>
              {notice.withoutOptions.map((item, index) => (
                <li key={`${item.productName}-${index}`}>
                  <b>{item.productName}</b>: voltou sem{' '}
                  {new Intl.ListFormat('pt-BR').format(item.options)}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {notice.priceChanges.length > 0 ? (
          <>
            <p className="storefront-repeat-notice-title">Preço de hoje</p>
            <ul>
              {notice.priceChanges.map((change, index) => (
                <li key={`${change.productName}-${index}`}>
                  <b>{change.productName}</b>: {formatCurrency(change.unitPrice)} (
                  {signedDifference(change.unitPrice - change.previousUnitPrice)})
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
      <button
        type="button"
        className="storefront-repeat-notice-close"
        onClick={dismiss}
        aria-label="Fechar aviso"
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
