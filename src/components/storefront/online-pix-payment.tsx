'use client';

import { Check, CheckCircle2, Clock, Copy, ExternalLink, Loader2, QrCode } from 'lucide-react';
import encodeQR from 'qr';
import { useEffect, useMemo, useState } from 'react';

import { PixSteps, PixSummaryCard } from '@/components/storefront/pix-look';
import {
  useStorefrontCartHref,
  useStorefrontNewLook,
} from '@/components/storefront/storefront-look-context';
import { Button } from '@/components/ui/button';
import { reportCheckoutConversionEvent } from '@/lib/checkout/telemetry';
import { formatCurrency } from '@/lib/utils';
import type { CartSnapshot } from '@/stores/cart-store';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import { useCartStore } from '@/stores/cart-store';

interface PixPresentation {
  creationStatus: 'PENDING' | 'CREATED' | 'RETRYABLE_ERROR' | 'FAILED';
  qrCode: string | null;
  ticketUrl: string | null;
  expiresAt: string | null;
}

function remainingLabel(expiresAt: string | null, now: number) {
  if (!expiresAt) return null;
  const remaining = Math.max(0, new Date(expiresAt).getTime() - now);
  if (remaining === 0) return 'Este Pix expirou.';
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  return `Expira em ${minutes}:${String(seconds).padStart(2, '0')}`;
}

function absoluteExpirationLabel(expiresAt: string | null, timeZone: string) {
  if (!expiresAt) return null;
  const expiration = new Date(expiresAt);
  if (Number.isNaN(expiration.getTime())) return null;
  const formatted = new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  })
    .format(expiration)
    .replace(',', ' às');
  return `Válido até ${formatted}`;
}

function PixQr({ value }: { value: string }) {
  const qr = useMemo(() => {
    try {
      const matrix = encodeQR(value, 'raw', { ecc: 'medium', border: 4, scale: 1 });
      const path = matrix
        .flatMap((row, y) => row.flatMap((filled, x) => (filled ? [`M${x} ${y}h1v1h-1z`] : [])))
        .join('');
      return { size: matrix.length, path };
    } catch {
      return null;
    }
  }, [value]);
  if (!qr) return null;
  return (
    <svg
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      className="h-52 w-52"
      role="img"
      aria-label="QR Code Pix"
      shapeRendering="crispEdges"
    >
      <rect width={qr.size} height={qr.size} fill="white" />
      <path d={qr.path} fill="currentColor" />
    </svg>
  );
}

type SyncResult = { paymentStatus?: string; payment?: PixPresentation | null } | null;

function pixEndpoint(storeSlug: string, publicToken: string) {
  return `/api/storefront/${encodeURIComponent(storeSlug)}/orders/${encodeURIComponent(publicToken)}/pix`;
}

// GET lê só o banco local (o webhook e a varredura mantêm o status em dia);
// POST consulta o Mercado Pago e fica para gerar o Pix e para o "Já paguei".
async function requestPix(
  endpoint: string,
  method: 'GET' | 'POST',
  signal?: AbortSignal,
): Promise<SyncResult> {
  const response = await fetch(endpoint, { method, cache: 'no-store', signal });
  if (!response.ok) return null;
  return (await response.json()) as SyncResult;
}

export function OnlinePixPayment({
  storeSlug,
  publicToken,
  rebuildBaseHref: rebuildBaseHrefOverride,
  timeZone,
  initialPayment,
  amount,
  storeName,
}: {
  storeSlug: string;
  publicToken: string;
  /** Cardápio para refazer o pedido: na mesa é o do QR Code, não o da entrega. */
  rebuildBaseHref?: string;
  timeZone: string;
  initialPayment: PixPresentation;
  /** Total do pedido em centavos, mostrado ao lado do QR. */
  amount?: number;
  storeName?: string;
}) {
  const newLook = useStorefrontNewLook();
  const storeCartHref = useStorefrontCartHref(encodeURIComponent(storeSlug));
  const rebuildBaseHref = rebuildBaseHrefOverride ?? `/${encodeURIComponent(storeSlug)}`;
  // Na mesa a sacola é outra página; na loja, a chave decide entre página e janela.
  const rebuildCartHref = rebuildBaseHrefOverride ? `${rebuildBaseHref}/cart` : storeCartHref;
  const [payment, setPayment] = useState(initialPayment);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [finalStatus, setFinalStatus] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const completed = finalStatus !== null;
  const hasQr = Boolean(payment.qrCode);

  const { navigate } = useNavigationTransition();
  const rebuildCart = () => {
    try {
      const serialized = window.sessionStorage.getItem(`online-order-cart:${publicToken}`);
      if (!serialized) throw new Error('cart-backup-unavailable');
      const backup = JSON.parse(serialized) as { storeId: string; snapshot: CartSnapshot };
      const cart = useCartStore.getState();
      cart.setStore(backup.storeId, storeSlug);
      cart.restoreSnapshot(backup.snapshot, useCartStore.getState().revision);
      navigate(rebuildCartHref);
    } catch {
      navigate(rebuildBaseHref);
    }
  };

  const endpoint = pixEndpoint(storeSlug, publicToken);
  const apply = (result: SyncResult) => {
    if (result?.payment) setPayment(result.payment);
    if (result?.paymentStatus && result.paymentStatus !== 'PENDING') {
      setFinalStatus(result.paymentStatus);
    }
  };

  useEffect(() => {
    if (payment.creationStatus === 'FAILED' || completed) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const synchronize = () => {
      void requestPix(
        pixEndpoint(storeSlug, publicToken),
        hasQr ? 'GET' : 'POST',
        controller.signal,
      )
        .then((result) => {
          if (result?.payment) setPayment(result.payment);
          if (result?.paymentStatus && result.paymentStatus !== 'PENDING') {
            setFinalStatus(result.paymentStatus);
          }
        })
        .catch(() => undefined);
    };
    const canSynchronize = () => document.visibilityState === 'visible' && navigator.onLine;
    const schedule = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      if (!canSynchronize()) return;
      timer = window.setTimeout(async () => {
        synchronize();
        schedule();
      }, 15_000);
    };
    const resume = () => {
      if (canSynchronize()) {
        synchronize();
        schedule();
      } else if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
    resume();
    window.addEventListener('online', resume);
    window.addEventListener('offline', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener('online', resume);
      window.removeEventListener('offline', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [completed, hasQr, payment.creationStatus, publicToken, storeSlug]);

  useEffect(() => {
    if (!payment.expiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [payment.expiresAt]);

  useEffect(() => {
    if (!payment.qrCode) return;
    reportCheckoutConversionEvent(storeSlug, publicToken, 'checkout_completed');
    reportCheckoutConversionEvent(storeSlug, publicToken, 'pix_created');
  }, [payment.qrCode, publicToken, storeSlug]);

  const copyCode = async () => {
    if (!payment.qrCode) return;
    setCopyError(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard-unavailable');
      await navigator.clipboard.writeText(payment.qrCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  };

  const confirmPayment = async () => {
    setChecking(true);
    setCheckMessage(null);
    try {
      const result = await requestPix(endpoint, 'POST');
      apply(result);
      if (!result) {
        setCheckMessage('Não foi possível conferir agora. Tente de novo em alguns segundos.');
      } else if (!result.paymentStatus || result.paymentStatus === 'PENDING') {
        setCheckMessage(
          'Ainda não recebemos a confirmação. Pode levar alguns segundos depois do pagamento.',
        );
      }
    } catch {
      setCheckMessage('Não foi possível conferir agora. Tente de novo em alguns segundos.');
    } finally {
      setChecking(false);
    }
  };

  if (finalStatus === 'PAID') {
    return (
      <section className="storefront-tracking-card" aria-live="polite">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="text-success h-7 w-7 shrink-0" aria-hidden="true" />
          <div>
            <h3 className="storefront-tracking-card-title">Pagamento confirmado!</h3>
            <p className="text-text-secondary mt-1 text-sm">
              {storeName ? `${storeName} já recebeu seu Pix.` : 'A loja já recebeu seu Pix.'} Agora
              é só acompanhar o pedido.
            </p>
          </div>
        </div>
      </section>
    );
  }
  if (completed) return null;

  if (!payment.qrCode) {
    return (
      <section className="storefront-tracking-card" aria-live="polite">
        <div className="flex items-center gap-3">
          {payment.creationStatus === 'FAILED' ? (
            <QrCode className="text-error h-6 w-6" aria-hidden="true" />
          ) : (
            <Loader2 className="text-brand-600 h-6 w-6 animate-spin" aria-hidden="true" />
          )}
          <div>
            <h3 className="storefront-tracking-card-title">
              {payment.creationStatus === 'FAILED' ? 'Pix indisponível' : 'Gerando seu Pix'}
            </h3>
            <p className="text-text-secondary mt-1 text-sm">
              {payment.creationStatus === 'FAILED'
                ? 'Não foi possível gerar a cobrança. Tente fazer um novo pedido.'
                : 'Aguarde alguns instantes. Você não precisa criar outro pedido.'}
            </p>
            {payment.creationStatus === 'FAILED' && !newLook ? (
              <Button type="button" variant="outline" className="mt-3" onClick={rebuildCart}>
                Refazer este pedido
              </Button>
            ) : null}
          </div>
        </div>
        {payment.creationStatus === 'FAILED' && newLook ? (
          <Button
            type="button"
            className="storefront-primary-action mt-4 w-full"
            onClick={rebuildCart}
          >
            Refazer este pedido
          </Button>
        ) : null}
      </section>
    );
  }

  const expired = Boolean(payment.expiresAt && new Date(payment.expiresAt).getTime() <= now);
  const expirationLabel = remainingLabel(payment.expiresAt, now);
  const absoluteExpiration = absoluteExpirationLabel(payment.expiresAt, timeZone);
  const payee =
    amount !== undefined
      ? `${formatCurrency(amount)}${storeName ? ` para ${storeName}` : ''}`
      : (storeName ?? null);

  if (expired) {
    return (
      <section className="storefront-tracking-card" aria-labelledby="online-pix-title">
        <div className="flex items-start gap-3">
          <Clock className="text-error mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          <div>
            <h3 id="online-pix-title" className="storefront-tracking-card-title">
              {newLook ? 'Este Pix venceu' : 'Pix expirado'}
            </h3>
            <p className="text-text-secondary mt-1 text-sm">
              O prazo para pagar este Pix terminou e ele não pode mais ser usado. Se você já pagou,
              aguarde: a confirmação aparece aqui sozinha.
            </p>
          </div>
        </div>
        <Button
          type="button"
          className={newLook ? 'storefront-primary-action mt-4 w-full' : 'mt-4 w-full'}
          onClick={rebuildCart}
        >
          Refazer este pedido
        </Button>
      </section>
    );
  }

  const mercadoPagoSeal = (
    <div className="storefront-pix-seal text-text-muted mt-4 flex items-center justify-center gap-2 text-xs">
      {/* Logo oficial (checklist de qualidade do Mercado Pago). Enquanto o
            arquivo da marca não estiver em public/brands, fica só o texto. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- SVG pequeno e estático */}
      <img
        src="/brands/mercado-pago.svg"
        alt=""
        aria-hidden="true"
        className="h-5 w-auto"
        onError={(event) => {
          event.currentTarget.hidden = true;
        }}
      />
      <span>Pagamento processado com segurança pelo Mercado Pago.</span>
    </div>
  );

  if (newLook) {
    // Se a cópia falhar, o código abre logo abaixo do aviso, para copiar à mão.
    const codeBlock = (
      <details className="storefront-pix-code" open={copyError || undefined}>
        <summary>Ver o código Pix</summary>
        <textarea
          readOnly
          rows={4}
          aria-label="Pix Copia e Cola"
          value={payment.qrCode}
          onFocus={(event) => event.currentTarget.select()}
        />
        {payment.ticketUrl && (
          <a href={payment.ticketUrl} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden="true" /> Abrir no Mercado Pago
          </a>
        )}
      </details>
    );
    return (
      <section className="storefront-pix" aria-labelledby="online-pix-title">
        <PixSummaryCard
          titleId="online-pix-title"
          amount={amount !== undefined ? formatCurrency(amount) : null}
          payee={storeName}
          status="Esperando o pagamento"
          deadline={
            expirationLabel || absoluteExpiration ? (
              <>
                {expirationLabel && <strong>{expirationLabel}</strong>}
                {absoluteExpiration && <span>{absoluteExpiration}</span>}
              </>
            ) : null
          }
          qr={<PixQr value={payment.qrCode} />}
        />
        <Button
          type="button"
          className="storefront-primary-action storefront-pix-copy"
          onClick={() => void copyCode()}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span aria-live="polite">{copied ? 'Código copiado' : 'Copiar código Pix'}</span>
        </Button>
        {copyError && (
          <p className="storefront-pix-message is-error" role="alert">
            Não foi possível copiar. Selecione o código abaixo e copie pelo seu aparelho.
          </p>
        )}
        {copyError && codeBlock}
        <PixSteps
          steps={[
            <>
              Toque em <strong>Copiar código Pix</strong>
            </>,
            <>
              No app do banco, escolha <strong>Pix Copia e Cola</strong>
            </>,
            'Volte aqui: a confirmação aparece sozinha',
          ]}
        />
        <Button
          type="button"
          variant="outline"
          disabled={checking}
          onClick={() => void confirmPayment()}
        >
          {checking && <Loader2 className="animate-spin" aria-hidden="true" />}
          {checking ? 'Conferindo pagamento…' : 'Já paguei'}
        </Button>
        {checkMessage && (
          <p className="storefront-pix-message" role="status">
            {checkMessage}
          </p>
        )}
        {!copyError && codeBlock}
        {mercadoPagoSeal}
      </section>
    );
  }

  return (
    <section className="storefront-tracking-card" aria-labelledby="online-pix-title">
      <div className="text-center">
        <h3 id="online-pix-title" className="storefront-tracking-card-title">
          Pague com Pix
        </h3>
        {payee ? <p className="text-tinta mt-1 text-base font-semibold">{payee}</p> : null}
        <p className="text-text-secondary mt-1 text-sm">A confirmação é automática.</p>
      </div>
      <div className="mt-4 flex justify-center text-black">
        <PixQr value={payment.qrCode} />
      </div>
      {expirationLabel || absoluteExpiration ? (
        <div className="text-text-secondary mt-3 text-center text-sm">
          {expirationLabel ? <p className="font-semibold">{expirationLabel}</p> : null}
          {absoluteExpiration ? <p className="mt-0.5 text-xs">{absoluteExpiration}</p> : null}
        </div>
      ) : null}
      <ol className="text-text-secondary mt-4 list-decimal space-y-0.5 pl-5 text-sm">
        <li>Abra o app do seu banco e entre em Pix.</li>
        <li>Escolha “Ler QR Code” ou “Pix Copia e Cola”.</li>
        <li>Confira o valor e confirme o pagamento.</li>
      </ol>
      <label htmlFor="pix-copy-code" className="text-tinta mt-4 block text-sm font-semibold">
        Pix Copia e Cola
      </label>
      <textarea
        id="pix-copy-code"
        readOnly
        rows={3}
        value={payment.qrCode}
        onFocus={(event) => event.currentTarget.select()}
        className="border-tinta/15 bg-papel text-tinta mt-1 w-full resize-none rounded-xl border p-3 font-mono text-xs leading-relaxed break-all focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        aria-describedby="pix-copy-help"
      />
      <p id="pix-copy-help" className="text-text-secondary mt-1.5 text-xs">
        Se a cópia automática falhar, toque no código para selecioná-lo manualmente.
      </p>
      <Button type="button" className="mt-4 w-full gap-2" onClick={() => void copyCode()}>
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        {copied ? 'Código copiado' : 'Copiar código Pix'}
      </Button>
      {copyError ? (
        <p className="text-error mt-2 text-center text-sm" role="alert">
          Não foi possível copiar automaticamente. Tente abrir o Pix ou copie pelo seu dispositivo.
        </p>
      ) : null}
      {payment.ticketUrl ? (
        <Button asChild type="button" variant="outline" className="mt-2 w-full gap-2">
          <a href={payment.ticketUrl} target="_blank" rel="noreferrer">
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> Abrir Pix
          </a>
        </Button>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className="mt-2 w-full gap-2"
        disabled={checking}
        onClick={() => void confirmPayment()}
      >
        {checking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
        {checking ? 'Conferindo pagamento…' : 'Já paguei'}
      </Button>
      {checkMessage ? (
        <p className="text-text-secondary mt-2 text-center text-sm" role="status">
          {checkMessage}
        </p>
      ) : null}
      {mercadoPagoSeal}
    </section>
  );
}
