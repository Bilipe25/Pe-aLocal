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
import { useStorefrontNewLook } from '@/components/storefront/storefront-look-context';
import { Button } from '@/components/ui/button';
import { reportPixPaymentAction } from '@/features/orders/actions';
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
  const newLook = useStorefrontNewLook();
  const pixKeyTypeLabel = pixKeyKindLabel(pixKeyType);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [copyTarget, setCopyTarget] = useState<'key' | 'code'>('key');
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

  async function handleCopy(target: 'key' | 'code' = 'key') {
    if (copyStatusTimerRef.current) clearTimeout(copyStatusTimerRef.current);
    const value = target === 'code' && pixPayload ? pixPayload : pixKey!;
    setCopyTarget(target);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else if (!copyWithSelectionFallback(value)) {
        throw new Error('Clipboard indisponível');
      }
      setCopyStatus('success');
      copyStatusTimerRef.current = setTimeout(() => setCopyStatus('idle'), 2500);
    } catch {
      try {
        if (!copyWithSelectionFallback(value)) throw new Error('Fallback indisponível');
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

  if (newLook) {
    const mainTarget = pixPayload ? 'code' : 'key';
    const mainCopied = copyStatus === 'success' && copyTarget === mainTarget;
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
          onClick={() => void handleCopy(mainTarget)}
        >
          {mainCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {pixPayload
            ? mainCopied
              ? 'Código copiado'
              : 'Copiar código Pix'
            : mainCopied
              ? 'Chave copiada'
              : 'Copiar chave Pix'}
        </Button>
        <p
          className={copyStatus === 'error' ? 'storefront-pix-message is-error' : 'sr-only'}
          role="status"
          aria-live="polite"
        >
          {copyStatus === 'success'
            ? copyTarget === 'code'
              ? 'Código Pix copiado.'
              : 'Chave Pix copiada.'
            : copyStatus === 'error'
              ? 'Não foi possível copiar. Selecione a chave abaixo e copie pelo seu aparelho.'
              : ''}
        </p>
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
        <div className="storefront-tracking-card storefront-pix-key">
          <h3 className="storefront-tracking-card-title">
            {pixPayload ? 'Prefere usar a chave?' : 'Chave Pix'}
          </h3>
          <div className="storefront-pix-key-value">
            <code>{pixKey}</code>
            {pixPayload && (
              <button
                type="button"
                onClick={() => void handleCopy('key')}
                aria-label={
                  copyStatus === 'success' && copyTarget === 'key'
                    ? 'Chave Pix copiada'
                    : 'Copiar chave Pix'
                }
              >
                {copyStatus === 'success' && copyTarget === 'key' ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Copy aria-hidden="true" />
                )}
              </button>
            )}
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
          {pixInstructions && <p className="storefront-pix-instructions">{pixInstructions}</p>}
        </div>
      </section>
    );
  }

  return (
    <div className="border-tinta/10 bg-papel rounded-xl border p-4 shadow-sm">
      <h3 className="font-display text-tinta text-base font-bold">Pagamento via Pix</h3>

      {pixPayload && (
        <div className="mt-3 flex flex-col items-center gap-3 text-center">
          <p className="text-text-muted text-sm">
            Valor de <strong className="text-tinta">{totalFormatted}</strong> já vem preenchido.
          </p>
          {pixQrSvg && (
            <div
              role="img"
              aria-label={`QR Code Pix de ${totalFormatted}`}
              className="pix-qr-code border-tinta/10 hidden w-48 rounded-lg border bg-white p-2 sm:block [&_svg]:h-auto [&_svg]:w-full"
              // SVG gerado no servidor a partir do código Pix (só números e letras).
              dangerouslySetInnerHTML={{ __html: pixQrSvg }}
            />
          )}
          <Button
            type="button"
            onClick={() => handleCopy('code')}
            className="storefront-primary-action w-full"
            aria-label={
              copyStatus === 'success' && copyTarget === 'code'
                ? 'Código Pix copiado'
                : 'Copiar código Pix copia e cola'
            }
          >
            {copyStatus === 'success' && copyTarget === 'code' ? (
              <Check className="mr-2 h-4 w-4" aria-hidden="true" />
            ) : (
              <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
            )}
            {copyStatus === 'success' && copyTarget === 'code'
              ? 'Código copiado!'
              : 'Copiar código Pix'}
          </Button>
          <p className="text-text-muted text-xs">
            No app do banco, escolha <strong>Pix copia e cola</strong>
            {pixQrSvg ? <span className="hidden sm:inline"> ou leia o QR Code</span> : null}.
          </p>
          {pixQrSvg && (
            <details className="text-text-muted w-full text-xs sm:hidden">
              <summary className="cursor-pointer py-1">Mostrar QR Code</summary>
              <div
                role="img"
                aria-label={`QR Code Pix de ${totalFormatted}`}
                className="border-tinta/10 mx-auto mt-2 w-48 rounded-lg border bg-white p-2 [&_svg]:h-auto [&_svg]:w-full"
                dangerouslySetInnerHTML={{ __html: pixQrSvg }}
              />
            </details>
          )}
          <p className="text-text-muted border-tinta/10 w-full border-t pt-3 text-left text-xs">
            Prefere digitar? Use a chave:
          </p>
        </div>
      )}

      <div className="mt-3 space-y-2 text-sm">
        {pixKeyTypeLabel && (
          <div className="flex justify-between gap-3">
            <span className="text-text-muted">Tipo de chave</span>
            <span className="text-tinta text-right break-words">{pixKeyTypeLabel}</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <span className="text-text-muted shrink-0">Chave Pix</span>
          <div className="flex min-w-0 items-center gap-1">
            <code className="bg-kraft/50 text-tinta min-w-0 rounded px-2 py-1 font-mono text-sm font-bold break-all">
              {pixKey}
            </code>
            <button
              type="button"
              onClick={() => handleCopy('key')}
              aria-label={
                copyStatus === 'success' && copyTarget === 'key'
                  ? 'Chave Pix copiada'
                  : 'Copiar chave Pix'
              }
              className="text-text-muted hover:bg-tinta/5 hover:text-tinta flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md"
            >
              {copyStatus === 'success' && copyTarget === 'key' ? (
                <Check className="text-erva h-4 w-4" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        <p
          className={`text-xs ${
            copyStatus === 'error'
              ? 'text-error'
              : copyStatus === 'success'
                ? 'text-success'
                : 'sr-only'
          }`}
          role="status"
          aria-live="polite"
        >
          {copyStatus === 'success'
            ? copyTarget === 'code'
              ? 'Código Pix copiado. Abra o app do banco e escolha "Pix copia e cola".'
              : 'Chave Pix copiada para a área de transferência.'
            : copyStatus === 'error'
              ? copyTarget === 'code'
                ? 'Não foi possível copiar. Use o QR Code ou a chave abaixo.'
                : 'Não foi possível copiar. Selecione a chave manualmente.'
              : ''}
        </p>
        {pixRecipient && (
          <div className="flex justify-between gap-3">
            <span className="text-text-muted">Beneficiário</span>
            <span className="text-tinta text-right break-words">{pixRecipient}</span>
          </div>
        )}
        {pixBank && (
          <div className="flex justify-between gap-3">
            <span className="text-text-muted">Banco</span>
            <span className="text-tinta text-right break-words">{pixBank}</span>
          </div>
        )}
        <div className="flex justify-between gap-3 font-semibold">
          <span className="text-tinta">Valor</span>
          <span className="storefront-action-text font-mono font-bold">{totalFormatted}</span>
        </div>
      </div>

      {pixInstructions && (
        <div className="bg-kraft/40 text-tinta/90 border-tinta/10 mt-3 rounded-lg border p-2.5 text-xs font-medium break-words">
          {pixInstructions}
        </div>
      )}

      {whatsappUrl && (
        <Button
          asChild
          className="bg-erva font-body hover:bg-erva/90 mt-3 w-full font-medium text-white"
        >
          <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />
            Enviar comprovante via WhatsApp
          </a>
        </Button>
      )}

      <Button
        type="button"
        variant="outline"
        className="mt-3 w-full"
        disabled={isPending || !reportToken}
        aria-busy={isPending}
        onClick={handleReportPayment}
      >
        {isPending ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
        )}
        {isPending ? 'Informando pagamento…' : 'Já paguei'}
      </Button>
      <p className="text-text-muted mt-2 text-xs">
        {reportToken
          ? 'Use esta opção somente depois de concluir o Pix. A loja ainda verificará o recebimento.'
          : 'Para informar o pagamento por aqui, use a mesma aba ou sessão em que o pedido foi realizado.'}
      </p>
      {error && (
        <p className="bg-error-light text-error mt-2 rounded-lg px-3 py-2 text-sm" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
