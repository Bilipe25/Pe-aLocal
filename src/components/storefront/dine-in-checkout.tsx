'use client';
import { reportBannerOrder } from './banner-events';

import {
  ArrowLeft,
  Banknote,
  CreditCard,
  Loader2,
  QrCode,
  ReceiptText,
  Utensils,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';

import { Button } from '@/components/ui/button';
import { OrderPushInvite } from '@/components/pwa/order-push-subscription';
import { OrderSentCheck } from '@/components/storefront/order-sent-check';
import { loyaltyEarningNote } from '@/features/storefront/benefits';
import { prepareOrderSentSound } from '@/features/storefront/order-sent-sound';
import { DiningSessionActions } from '@/components/storefront/dining-session-actions';
import { DiningVisitNotice } from '@/components/storefront/dining-visit-notice';
import { createDineInOrderAction } from '@/features/orders/actions';
import { useCheckoutQuote } from '@/hooks/use-checkout-quote';
import { cartItemToCheckoutLine } from '@/lib/checkout/cart-intent';
import {
  clearCheckoutIdempotency,
  resolveCheckoutIdempotency,
  type CheckoutIdempotencyRecord,
} from '@/lib/orders/checkout-idempotency';
import { MercadoPagoDeviceScript } from '@/components/storefront/mercado-pago-device-script';
import { readMercadoPagoDeviceSessionId } from '@/lib/mercado-pago/device-session';
import { readDiningVisit, rememberDiningVisit } from '@/lib/storefront/dining-visit';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import { formatCurrency } from '@/lib/utils';
import { useCartStore } from '@/stores/cart-store';

type DineInPaymentMethod = 'PIX' | 'CASH' | 'CARD_IN_PERSON';

interface DineInCheckoutProps {
  tableToken: string;
  tableLabel: string;
  storeSlug: string;
  storeName: string;
  cartScopeId: string;
  publicVapidKey?: string | null;
  /** Cliente na conta, em loja com Fidelidade ligada. Nulo: não há o que avisar. */
  loyaltyNote?: { counts: boolean; minimumEarningValue: number } | null;
  paymentMethods: Array<{
    method: DineInPaymentMethod;
    processing: 'ONLINE' | 'MANUAL';
    publicKey?: string;
  }>;
}

const paymentPresentation = {
  CASH: { label: 'Dinheiro', detail: 'Pague à equipe na mesa', icon: Banknote },
  CARD_IN_PERSON: { label: 'Cartão', detail: 'A maquininha vai até você', icon: CreditCard },
  PIX: { label: 'Pix online', detail: 'Confirmação automática', icon: QrCode },
} as const;

function sessionStorageOrNull() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function DineInCheckout({
  tableToken,
  tableLabel,
  storeSlug,
  storeName,
  cartScopeId,
  paymentMethods,
  publicVapidKey = null,
  loyaltyNote = null,
}: DineInCheckoutProps) {
  const items = useCartStore((state) => state.items);
  const activeStoreId = useCartStore((state) => state.storeId);
  const setStore = useCartStore((state) => state.setStore);
  const clearCart = useCartStore((state) => state.clearCart);
  const getCartSnapshot = useCartStore((state) => state.getSnapshot);
  const couponCode = useCartStore((state) => state.couponCode);
  // Na segunda rodada, nome e pagamento já vêm preenchidos e podem ser trocados.
  const [lastVisit] = useState(() => readDiningVisit(cartScopeId));
  const [customerName, setCustomerName] = useState(
    typeof lastVisit?.customerName === 'string' ? lastVisit.customerName : '',
  );
  const [notes, setNotes] = useState('');
  const [payerEmail, setPayerEmail] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [payerEmailError, setPayerEmailError] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<DineInPaymentMethod>(
    (
      paymentMethods.find((option) => option.method === lastVisit?.paymentMethod) ??
      paymentMethods[0]
    )?.method ?? 'CASH',
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [visitCheck, setVisitCheck] = useState(0);
  const [confirmed, setConfirmed] = useState<{
    orderNumber: number;
    token: string;
    sessionToken: string | null;
  } | null>(null);
  const [isPending, startTransition] = useTransition();
  const [openingPix, setOpeningPix] = useState(false);
  const { navigate } = useNavigationTransition();
  const idempotencyRef = useRef<CheckoutIdempotencyRecord | null>(null);
  const customerNameRef = useRef<HTMLInputElement>(null);
  const payerEmailRef = useRef<HTMLInputElement>(null);

  useEffect(prepareOrderSentSound, []);

  useEffect(() => {
    setStore(cartScopeId, storeSlug);
  }, [cartScopeId, setStore, storeSlug]);

  const quoteInput = useMemo(
    () => ({
      couponCode: couponCode ?? undefined,
      items: items.map(cartItemToCheckoutLine),
    }),
    [couponCode, items],
  );
  const quote = useCheckoutQuote({
    storeSlug,
    input: items.length ? quoteInput : null,
    quoteEndpoint: `/api/storefront/q/${encodeURIComponent(tableToken)}/checkout/quote`,
    debounceMs: 100,
  });
  const onlinePixSelected = paymentMethod === 'PIX' && paymentMethods.length > 0;
  // O botão desligado sempre diz por quê, logo acima dele.
  const blockedReason =
    paymentMethods.length === 0
      ? 'Esta loja ainda não configurou o pagamento na mesa. Chame a equipe para fazer o pedido.'
      : quote.isLoading
        ? null
        : quote.quote?.canCheckout
          ? null
          : (quote.quote?.issues[0]?.message ??
            quote.error?.message ??
            'Não foi possível calcular o total agora.');

  const loyaltyText = !loyaltyNote
    ? null
    : !loyaltyNote.counts
      ? 'Pedidos na mesa ainda não contam para a fidelidade.'
      : !quote.quote
        ? null
        : quote.quote.subtotal < loyaltyNote.minimumEarningValue
          ? loyaltyEarningNote(loyaltyNote.minimumEarningValue)
          : 'Este pedido conta para a sua fidelidade.';

  function submit() {
    setSubmitError(null);
    setNameError(null);
    setPayerEmailError(null);
    if (!customerName.trim()) {
      setNameError('Informe como podemos chamar você.');
      customerNameRef.current?.focus();
      return;
    }
    if (!quote.quote?.canCheckout) {
      setSubmitError(
        quote.error?.message ?? quote.quote?.issues[0]?.message ?? 'Aguarde os valores.',
      );
      return;
    }
    if (onlinePixSelected && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(payerEmail.trim())) {
      setPayerEmailError('Informe um e-mail válido para gerar o Pix.');
      payerEmailRef.current?.focus();
      return;
    }

    startTransition(async () => {
      const payload = {
        ...quoteInput,
        customerName: customerName.trim(),
        paymentMethod,
        payerEmail: onlinePixSelected ? payerEmail.trim() : undefined,
        notes: notes.trim(),
        expectedQuoteFingerprint: quote.quote!.quoteFingerprint,
      };
      const storage = sessionStorageOrNull();
      const storageKey = `checkout-idempotency:${cartScopeId}`;
      idempotencyRef.current = await resolveCheckoutIdempotency(
        payload,
        storage,
        storageKey,
        idempotencyRef.current,
      );
      const result = await createDineInOrderAction(
        tableToken,
        { ...payload, idempotencyKey: idempotencyRef.current.key },
        { deviceSessionId: readMercadoPagoDeviceSessionId() },
        readDiningVisit(cartScopeId)?.sessionToken,
      );
      if (!result.success) {
        if (result.error.code === 'QUOTE_CHANGED') await quote.refetch();
        if (result.error.code === 'DINING_TABLE_CHANGED') setVisitCheck((value) => value + 1);
        if (result.error.code === 'PAYMENT_CREATION_FAILED') {
          idempotencyRef.current = null;
          clearCheckoutIdempotency(storage, storageKey);
        }
        setSubmitError(result.error.message);
        return;
      }
      clearCheckoutIdempotency(storage, storageKey);
      idempotencyRef.current = null;
      if (result.data.onlinePayment && storage) {
        try {
          // Se o Pix vencer, o cliente refaz o pedido sem montar a sacola de novo.
          storage.setItem(
            `online-order-cart:${result.data.publicToken}`,
            JSON.stringify({ storeId: cartScopeId, snapshot: getCartSnapshot() }),
          );
        } catch {
          // O backup é uma conveniência local; o pedido confirmado não depende dele.
        }
      }
      if (result.data.diningSessionPublicToken) {
        rememberDiningVisit(cartScopeId, {
          sessionToken: result.data.diningSessionPublicToken,
          orderToken: result.data.publicToken,
          orderNumber: result.data.orderNumber,
          orderTableToken: tableToken,
          customerName: payload.customerName,
          paymentMethod,
        });
      }
      reportBannerOrder(storeSlug, cartScopeId, result.data.publicToken);
      clearCart();
      if (result.data.onlinePayment) {
        // A cozinha só recebe depois do pagamento: dizer "recebido" aqui deixaria a
        // mesa esperando um pedido que ainda não saiu.
        setOpeningPix(true);
        navigate(`/q/${tableToken}/order/${result.data.publicToken}`, { replace: true });
        return;
      }
      setConfirmed({
        orderNumber: result.data.orderNumber,
        token: result.data.publicToken,
        sessionToken: result.data.diningSessionPublicToken,
      });
    });
  }

  if (activeStoreId !== cartScopeId) {
    return <p className="dine-in-loading">Carregando sua sacola…</p>;
  }

  if (confirmed) {
    return (
      <main className="dine-in-success">
        <OrderSentCheck />
        <p className="dine-in-table-chip">
          <Utensils aria-hidden="true" /> {tableLabel}
        </p>
        <h1>Pedido #{confirmed.orderNumber} recebido</h1>
        <p>A equipe vai confirmar em instantes. Acompanhe o preparo sem sair da mesa.</p>
        <OrderPushInvite
          publicToken={confirmed.token}
          storeSlug={storeSlug}
          publicVapidKey={publicVapidKey}
          modality="DINE_IN"
        />
        <div className="dine-in-success-actions">
          <Button asChild className="storefront-primary-action">
            <Link href={`/q/${tableToken}/order/${confirmed.token}`}>Acompanhar pedido</Link>
          </Button>
        </div>
        {confirmed.sessionToken ? (
          <DiningSessionActions
            sessionToken={confirmed.sessionToken}
            continueOrderingHref={`/q/s/${confirmed.sessionToken}/menu`}
            continueVariant="outline"
          />
        ) : null}
      </main>
    );
  }

  if (openingPix) {
    return (
      <p className="dine-in-loading" role="status">
        Abrindo o Pix…
      </p>
    );
  }

  if (items.length === 0) {
    return (
      <main className="dine-in-empty">
        <ReceiptText aria-hidden="true" />
        <h1>Sua sacola está vazia</h1>
        <DiningVisitNotice
          cartScopeId={cartScopeId}
          tableToken={tableToken}
          storeSlug={storeSlug}
          showOrder
        />
        <Button asChild variant="outline">
          <Link href={`/q/${tableToken}`}>Voltar ao cardápio</Link>
        </Button>
      </main>
    );
  }

  return (
    <main className="dine-in-checkout">
      {onlinePixSelected ? (
        <MercadoPagoDeviceScript
          publicKey={paymentMethods.find((method) => method.processing === 'ONLINE')?.publicKey}
        />
      ) : null}
      <Link href={`/q/${tableToken}/cart`} className="dine-in-back-link">
        <ArrowLeft aria-hidden="true" /> Voltar à sacola
      </Link>
      <header className="dine-in-checkout-header">
        <p className="dine-in-table-chip">
          <Utensils aria-hidden="true" /> Você está na {tableLabel}
        </p>
        <h1>Finalizar pedido</h1>
        <p>{storeName}</p>
      </header>

      <DiningVisitNotice
        cartScopeId={cartScopeId}
        tableToken={tableToken}
        storeSlug={storeSlug}
        movedOnly
        refreshKey={visitCheck}
      />

      <section className="dine-in-checkout-summary" aria-labelledby="dine-summary-title">
        <h2 id="dine-summary-title">Seu pedido</h2>
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <span>
                {item.quantity}× {item.productName}
              </span>
              <strong>{formatCurrency(item.quantity * item.unitPrice)}</strong>
            </li>
          ))}
        </ul>
        {(quote.quote?.automaticDiscount ?? 0) > 0 ? (
          <div className="dine-in-checkout-total">
            <span>Economia automática</span>
            <strong>− {formatCurrency(quote.quote?.automaticDiscount ?? 0)}</strong>
          </div>
        ) : null}
        {(quote.quote?.couponDiscount ?? 0) > 0 ? (
          <div className="dine-in-checkout-total">
            <span>Cupom {quote.quote?.coupon?.code}</span>
            <strong>− {formatCurrency(quote.quote?.couponDiscount ?? 0)}</strong>
          </div>
        ) : null}
        <div className="dine-in-checkout-total">
          <span>Total</span>
          <strong>
            {quote.isLoading ? 'Atualizando…' : formatCurrency(quote.quote?.total ?? 0)}
          </strong>
        </div>
        {loyaltyText ? <p className="dine-in-checkout-note">{loyaltyText}</p> : null}
      </section>

      <section className="dine-in-checkout-fields" aria-label="Seus dados e pagamento">
        <label>
          <span>Como podemos chamar você?</span>
          <input
            ref={customerNameRef}
            value={customerName}
            onChange={(event) => {
              setCustomerName(event.target.value);
              setNameError(null);
            }}
            maxLength={40}
            autoComplete="given-name"
            placeholder="Seu primeiro nome"
            aria-invalid={Boolean(nameError)}
            aria-describedby={nameError ? 'dine-customer-name-error' : undefined}
          />
          {nameError ? (
            <small id="dine-customer-name-error" className="dine-in-field-error">
              {nameError}
            </small>
          ) : null}
        </label>

        {paymentMethods.length ? (
          <fieldset>
            <legend>Como prefere pagar?</legend>
            <div className="dine-in-payment-options">
              {paymentMethods.map((method) => {
                const presentation = paymentPresentation[method.method];
                const Icon = presentation.icon;
                return (
                  <label key={method.method} data-selected={paymentMethod === method.method}>
                    <input
                      type="radio"
                      name="dine-in-payment"
                      value={method.method}
                      checked={paymentMethod === method.method}
                      onChange={() => setPaymentMethod(method.method)}
                    />
                    <Icon aria-hidden="true" />
                    <span>
                      <strong>{presentation.label}</strong>
                      <small>{presentation.detail}</small>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {onlinePixSelected ? (
          <label>
            <span>E-mail para gerar o Pix</span>
            <input
              ref={payerEmailRef}
              type="email"
              value={payerEmail}
              onChange={(event) => {
                setPayerEmail(event.target.value);
                setPayerEmailError(null);
              }}
              maxLength={254}
              autoComplete="email"
              placeholder="voce@exemplo.com"
              aria-invalid={Boolean(payerEmailError)}
              aria-describedby={payerEmailError ? 'dine-payer-email-error' : undefined}
            />
            {payerEmailError ? (
              <small id="dine-payer-email-error" className="dine-in-field-error">
                {payerEmailError}
              </small>
            ) : null}
          </label>
        ) : null}

        <label>
          <span>
            Observação <small>(opcional)</small>
          </span>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="Ex.: sem cebola"
          />
        </label>
      </section>

      <footer className="dine-in-checkout-footer">
        {submitError ? (
          <p className="dine-in-checkout-error" role="alert">
            {submitError}
          </p>
        ) : blockedReason ? (
          <p className="dine-in-checkout-error" role="status">
            {blockedReason}
          </p>
        ) : null}
        <span className="dine-in-footer-context">
          <Utensils aria-hidden="true" /> Total na {tableLabel}
        </span>
        <Button
          type="button"
          className="storefront-primary-action"
          disabled={
            isPending || quote.isLoading || !quote.quote?.canCheckout || paymentMethods.length === 0
          }
          onClick={submit}
        >
          {isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {isPending
            ? 'Enviando pedido…'
            : `Confirmar pedido · ${formatCurrency(quote.quote?.total ?? 0)}`}
        </Button>
      </footer>
    </main>
  );
}
