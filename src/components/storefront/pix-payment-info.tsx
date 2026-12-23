'use client';

import { Check, CheckCircle2, Copy, Loader2, MessageCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';

import { PixSteps, PixSummaryCard } from '@/components/storefront/pix-look';
import { preloadOrderSentScreen } from '@/components/storefront/order-sent-host';
import { Button } from '@/components/ui/button';
import { reportPixPaymentAction } from '@/features/orders/actions';
import { announceOrderChanged } from '@/features/storefront/order-sent';
import { prepareOrderSentSound } from '@/features/storefront/order-sent-sound';
import { pixKeyKindLabel } from '@/lib/brazil';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import {
  clearPaymentReportToken,
  readPaymentReportToken,
  subscribeToPaymentReportToken,
} from '@/lib/orders/payment-report-token-memory';
import type { PaymentStatus } from '@/types';

interface PixPaymentInfoProps {
  pixKeyType: string | null;
  pixKey: string | null;
  pixRecipient: string | null;
  pixBank: string | null;
  pixInstructions: string | null;
  total: number;
  orderNumber: number;
  storeWhatsapp: string | null;
  storeName: string;
  publicToken: string;
  paymentStatus: PaymentStatus;
  /** "Pix copia e cola" com o valor do pedido, quando a loja tem dados para gerá-lo. */
  pixPayload?: string | null;
  pixQrSvg?: string | null;
}

function copyWithSelectionFallback(value: string) {
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.readOnly = true;
  textarea.setAttribute('aria-hidden', 'true');
  textarea.style.position = 'fixed';
  textarea.style.inset = '0';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);

  try {
    textarea.select();
    return typeof document.execCommand === 'function' && document.execCommand('copy');
  } finally {
    textarea.remove();
  }
}

export function PixPaymentInfo({
  pixKeyType,
  pixKey,
  pixRecipient,
  pixBank,
  pixInstructions,
  total,
  orderNumber,
  storeWhatsapp,
  storeName,
  publicToken,
  paymentStatus,
  pixPayload = null,
  pixQrSvg = null,
}: PixPaymentInfoProps) {
  const pixKeyTypeLabel = pixKeyKindLabel(pixKeyType);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [reportedStatus, setReportedStatus] = useState<PaymentStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const copyStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useRouter();
  const subscribeToReportToken = useCallback(
    (listener: () => void) => subscribeToPaymentReportToken(publicToken, listener),
    [publicToken],
  );
  const getReportTokenSnapshot = useCallback(
    () => readPaymentReportToken(publicToken),
    [publicToken],
  );
  const reportToken = useSyncExternalStore(
    subscribeToReportToken,
    getReportTokenSnapshot,
    () => null,
  );

  const currentStatus =
    paymentStatus === 'PENDING' ? (reportedStatus ?? paymentStatus) : paymentStatus;

  useEffect(
    () => () => {
      if (copyStatusTimerRef.current) clearTimeout(copyStatusTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (currentStatus !== 'PENDING') {
      clearPaymentReportToken(publicToken);
    }
  }, [currentStatus, publicToken]);

  useEffect(() => void preloadOrderSentScreen().catch(() => undefined), []);
  useEffect(prepareOrderSentSound, []);

  function handleReportPayment() {
    setError(null);
    startTransition(async () => {
      try {
        if (!reportToken) return;
        const result = await reportPixPaymentAction({ reportToken });
        if (!result.success) {
          setError(result.error.message);
          return;
        }
        clearPaymentReportToken(publicToken);
        setReportedStatus(result.data.paymentStatus);
        announceOrderChanged(publicToken);
        router.refresh();
      } catch {
        setError('Não foi possível informar o pagamento agora. Tente novamente.');
      }
    });
  }

  if (currentStatus === 'CUSTOMER_REPORTED_PAID' || currentStatus === 'PAID') {
    return (
      <div
        className="border-erva/30 bg-success-light text-tinta rounded-xl border p-4 text-sm"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-start gap-3">
          <CheckCircle2 className="text-erva mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <h3 className="font-display font-bold">
              {currentStatus === 'PAID' ? 'Pagamento confirmado' : 'Pagamento informado'}
            </h3>
            <p className="text-text-muted mt-1">
              {currentStatus === 'PAID'
                ? 'A loja confirmou o recebimento do seu Pix.'
                : 'A loja recebeu seu aviso e fará a conferência do Pix.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!pixKey) {
    return (
      <div className="border-pimenta/20 bg-pimenta/5 text-tinta rounded-xl border p-4 text-sm">
        Chave Pix não configurada. Entre em contato com a loja.
      </div>
    );
  }

  // Sem dados para gerar o código, a chave é o único jeito de pagar.
  const copyValue = pixPayload ?? pixKey;

  async function handleCopy() {
    if (copyStatusTimerRef.current) clearTimeout(copyStatusTimerRef.current);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(copyValue);
      } else if (!copyWithSelectionFallback(copyValue)) {
        throw new Error('Clipboard indisponível');
      }
      setCopyStatus('success');
      copyStatusTimerRef.current = setTimeout(() => setCopyStatus('idle'), 2500);
    } catch {
      try {
        if (!copyWithSelectionFallback(copyValue)) throw new Error('Fallback indisponível');
        setCopyStatus('success');
        copyStatusTimerRef.current = setTimeout(() => setCopyStatus('idle'), 2500);
      } catch {
        setCopyStatus('error');
      }
    }
  }

  const totalFormatted = (total / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });

  const whatsappUrl = storeWhatsappUrl(
    storeWhatsapp,
    `Olá! Segue o comprovante do pedido #${String(orderNumber).padStart(4, '0')} (${totalFormatted}) na ${storeName}.`,
  );

  const copied = copyStatus === 'success';
  const keyRows = [
    ['Tipo', pixKeyTypeLabel],
    ['Nome', pixRecipient],
    ['Banco', pixBank],
  ].filter((row): row is [string, string] => Boolean(row[1]));
  return (
    <section className="storefront-pix" aria-labelledby="manual-pix-title">
      <PixSummaryCard
        titleId="manual-pix-title"
        amount={totalFormatted}
        payee={storeName}
        qr={
          pixPayload && pixQrSvg ? (
            <div
              role="img"
              aria-label={`QR Code Pix de ${totalFormatted}`}
              // SVG gerado no servidor a partir do código Pix (só números e letras).
              dangerouslySetInnerHTML={{ __html: pixQrSvg }}
            />
          ) : null
        }
      />
      <Button
        type="button"
        className="storefront-primary-action storefront-pix-copy"
        onClick={() => void handleCopy()}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {pixPayload
          ? copied
            ? 'Código copiado'
            : 'Copiar código Pix'
          : copied
            ? 'Chave copiada'
            : 'Copiar chave Pix'}
      </Button>
      <p
        className={copyStatus === 'error' ? 'storefront-pix-message is-error' : 'sr-only'}
        role="status"
        aria-live="polite"
      >
        {copyStatus === 'success'
          ? pixPayload
            ? 'Código Pix copiado.'
            : 'Chave Pix copiada.'
          : copyStatus === 'error'
            ? `Não foi possível copiar. Selecione ${pixPayload ? 'o código' : 'a chave'} abaixo e copie pelo seu aparelho.`
            : ''}
      </p>
      {pixPayload && copyStatus === 'error' && (
        <div className="storefront-pix-key-value">
          <code>{pixPayload}</code>
        </div>
      )}
      <PixSteps
        steps={[
          pixPayload ? (
            <>
              No app do banco, escolha <strong>Pix Copia e Cola</strong>
            </>
          ) : (
            <>
              No app do banco, faça um Pix de <strong>{totalFormatted}</strong> para a chave
            </>
          ),
          'Confira o valor e pague',
          reportToken ? (
            <>
              Volte aqui e toque em <strong>Já paguei</strong>
            </>
          ) : (
            'Volte aqui para acompanhar o pedido'
          ),
        ]}
      />
      <Button
        type="button"
        variant="outline"
        disabled={isPending || !reportToken}
        aria-busy={isPending}
        onClick={handleReportPayment}
      >
        {isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {isPending ? 'Informando pagamento…' : 'Já paguei'}
      </Button>
      <p className="storefront-pix-message">
        {reportToken
          ? 'A loja confere o recebimento antes de preparar.'
          : 'Para informar o pagamento por aqui, use a mesma aba em que fez o pedido.'}
      </p>
      {error && (
        <p className="storefront-pix-message is-error" role="alert">
          {error}
        </p>
      )}
      {whatsappUrl && (
        <Button asChild variant="outline">
          <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
            <MessageCircle aria-hidden="true" />
            Enviar comprovante no WhatsApp
          </a>
        </Button>
      )}
      {!pixPayload && (
        <div className="storefront-tracking-card storefront-pix-key">
          <h3 className="storefront-tracking-card-title">Chave Pix</h3>
          <div className="storefront-pix-key-value">
            <code>{pixKey}</code>
          </div>
          {keyRows.length > 0 && (
            <dl>
              {keyRows.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
      {pixInstructions && (
        <div className="storefront-tracking-card">
          <h3 className="storefront-tracking-card-title">Recado da loja</h3>
          <p className="storefront-pix-instructions">{pixInstructions}</p>
        </div>
      )}
    </section>
  );
}
