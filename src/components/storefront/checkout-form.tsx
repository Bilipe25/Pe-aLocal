'use client';
import { reportBannerOrder } from './banner-events';

import { zodResolver } from '@hookform/resolvers/zod';
import { ReceiptText } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import {
  type FormEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react';
import {
  type FieldPath,
  type SubmitErrorHandler,
  type SubmitHandler,
  useForm,
  useWatch,
} from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { OfferEligibilityNotices } from '@/components/storefront/offer-eligibility-notices';
import {
  checkoutFormSchema,
  formatPostalCode,
  type CheckoutFormValues,
} from '@/components/storefront/checkout-form-schema';
import { LoyaltyBenefitsChooser } from '@/components/storefront/checkout-parts';
import { CheckoutOnePage } from '@/components/storefront/checkout-one-page';
import {
  chargedDeliveryFee,
  type CartFulfillmentOptions,
} from '@/features/storefront/cart-fulfillment';
import { useCheckoutQuote } from '@/hooks/use-checkout-quote';
import {
  clearVisitorMemory,
  readVisitorMemory,
  rememberVisitor,
} from '@/lib/checkout/visitor-memory';
import {
  readCartQuote,
  readPendingCartQuote,
  rememberCartQuote,
  rememberConfirmedPostalCode,
} from '@/lib/checkout/quote-handoff';
import { sendOrder } from '@/lib/checkout/send-order';
import {
  clearSavedCustomer,
  postalCodeDigits,
  readSavedCustomer,
  writeSavedCustomer,
} from '@/lib/checkout/saved-customer';
import {
  clearCheckoutDraft,
  readCheckoutDraft,
  writeCheckoutDraft,
} from '@/lib/checkout/checkout-draft';
import { writeLastFulfillment } from '@/lib/checkout/last-fulfillment';
import {
  reportCheckoutAbandonment,
  reportCheckoutConversionEvent,
  reportCheckoutEvent,
} from '@/lib/checkout/telemetry';
import {
  MERCADO_PAGO_SANDBOX_PIX_AMOUNT_CENTS,
  MERCADO_PAGO_SANDBOX_PIX_AMOUNT_MESSAGE,
  MERCADO_PAGO_SANDBOX_PIX_PAYER_EMAIL,
} from '@/lib/mercado-pago/sandbox';
import {
  clearCheckoutIdempotency,
  resolveCheckoutIdempotency,
  type CheckoutIdempotencyRecord,
} from '@/lib/orders/checkout-idempotency';
import { cartItemToCheckoutLine } from '@/lib/checkout/cart-intent';
import { storePaymentReportToken } from '@/lib/orders/payment-report-token-memory';
import {
  changeForError,
  formatEstimateRange,
  parseChangeForCents,
} from '@/lib/storefront/checkout-change';
import type { CheckoutQuoteInput } from '@/schemas/checkout';
import { selectCartCouponCode, subscribeToCartStorage, useCartStore } from '@/stores/cart-store';
import { formatScheduledSlotLabel } from '@/features/stores/scheduling';
import { rememberOrderCustomer, showSentOrder } from '@/features/storefront/order-sent';
import { prepareOrderSentSound } from '@/features/storefront/order-sent-sound';
import { formatCurrency } from '@/lib/utils';
import { usePublicOrderHistoryStore } from '@/stores/public-order-history-store';
import type {
  CustomerRecognitionConfirmationResult,
  CustomerRecognitionResult,
  MaskedCustomerAddressDto,
} from '@/types/customer-recognition';
import type {
  CheckoutQuoteDto,
  PublicCheckoutPaymentConfig,
  PublicDeliveryFeeMode,
  PublicDeliveryZoneDto,
  PublicStoreSchedulingDto,
} from '@/types/storefront';
import { MercadoPagoDeviceScript } from '@/components/storefront/mercado-pago-device-script';
import { preloadOrderSentScreen } from '@/components/storefront/order-sent-host';
import { ScheduledSlotPicker } from '@/components/storefront/scheduled-slot-picker';
import { readMercadoPagoDeviceSessionId } from '@/lib/mercado-pago/device-session';

export function preloadCustomerRecognitionDialog() {
  return import('@/components/storefront/customer-recognition-dialog');
}

const CustomerRecognitionDialog = dynamic(
  () => preloadCustomerRecognitionDialog().then((module) => module.CustomerRecognitionDialog),
  { ssr: false },
);

export interface AutomaticRecognitionBootstrap {
  storeSlug: string;
  request: Promise<unknown>;
}

/** Etapa enviada às métricas: a página é uma só, então ela sempre abre na primeira. */
const CHECKOUT_STEP = 'identification';

export type RecognizedCustomer = Extract<CustomerRecognitionResult, { recognized: true }>;
export type RecognitionAction = 'confirm' | 'new-address' | 'not-me' | 'forget';

export interface CheckoutFormProps {
  storeId: string;
  storeSlug: string;
  minOrderValue: number;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  paymentConfig: PublicCheckoutPaymentConfig;
  initialModality?: 'DELIVERY' | 'PICKUP';
  initialCouponCode?: string;
  deliveryZones?: PublicDeliveryZoneDto[];
  /** Como a loja cobra a entrega. Ausente = por região. */
  deliveryFeeMode?: PublicDeliveryFeeMode;
  /** Liga o convite de avisos na tela de pedido enviado. */
  publicVapidKey?: string | null;
  /** O que a loja oferece para receber o pedido; a escolha feita na sacola já vem pronta. */
  fulfillmentOptions: CartFulfillmentOptions;
  /** Este aparelho tem dados salvos: espera o reconhecimento antes de mostrar os campos. */
  expectsDeviceRecognition?: boolean;
  storeName?: string;
  /** A tela de pedido enviado oferece mandar uma cópia no WhatsApp da loja. */
  storeHasWhatsapp?: boolean;
  storeCity?: string;
  storeState?: string;
  automaticRecognitionManaged?: boolean;
  automaticRecognitionBootstrap?: AutomaticRecognitionBootstrap | null;
  initialAuthenticatedCustomer?: {
    name: string;
    phone: string;
    address: {
      street: string;
      number: string;
      complement: string | null;
      reference: string | null;
      zipCode: string | null;
    } | null;
  };
  loyaltyAdvancedEnabled?: boolean;
  /** Horários agendáveis; `null` quando a loja não aceita agendamento agora. */
  scheduling?: PublicStoreSchedulingDto | null;
  /** Loja fechada pelo horário: o pedido só pode ser agendado. */
  schedulingRequired?: boolean;
}

function getSessionStorage() {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Problemas da cotação que impedem a entrega no endereço informado. */
const DELIVERY_BLOCKING_ISSUES = new Set<string>([
  'OUTSIDE_DELIVERY_AREA',
  'DELIVERY_ZONE_REQUIRED',
  'STORE_UNAVAILABLE',
]);

/**
 * A cotação confirmou a entrega: por região há uma região; nos modos fixo e
 * por km basta não haver problema de cobertura.
 */
function quoteResolvesDelivery(quote: CheckoutQuoteDto | null | undefined): boolean {
  if (!quote) return false;
  if (!quote.deliveryFeeMode || quote.deliveryFeeMode === 'ZONES') {
    return Boolean(quote.deliveryZoneId);
  }
  return !quote.issues.some((issue) => DELIVERY_BLOCKING_ISSUES.has(issue.code));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMaskedAddress(value: unknown): value is MaskedCustomerAddressDto {
  return (
    isRecord(value) &&
    typeof value.opaqueReference === 'string' &&
    typeof value.label === 'string' &&
    typeof value.maskedAddress === 'string' &&
    typeof value.isDefault === 'boolean' &&
    typeof value.requiresDeliveryZoneSelection === 'boolean' &&
    (value.lastUsedLabel === undefined || typeof value.lastUsedLabel === 'string')
  );
}

function isRecognitionResult(value: unknown): value is CustomerRecognitionResult {
  if (!isRecord(value) || typeof value.recognized !== 'boolean') return false;
  if (!value.recognized) {
    return (
      typeof value.message === 'string' &&
      (value.recognitionUnavailable === undefined ||
        typeof value.recognitionUnavailable === 'boolean') &&
      (value.retryAfterSeconds === undefined || typeof value.retryAfterSeconds === 'number')
    );
  }
  return (
    typeof value.maskedName === 'string' &&
    typeof value.maskedPhone === 'string' &&
    Array.isArray(value.maskedAddresses) &&
    value.maskedAddresses.length <= 5 &&
    value.maskedAddresses.every(isMaskedAddress)
  );
}

function isRecognitionConfirmation(value: unknown): value is CustomerRecognitionConfirmationResult {
  return (
    isRecord(value) &&
    value.confirmed === true &&
    (value.mode === 'NEW_ADDRESS' ||
      (value.mode === 'SAVED_ADDRESS' && typeof value.opaqueReference === 'string'))
  );
}

function quoteFromErrorDetails(
  details: Record<string, unknown>[] | undefined,
): CheckoutQuoteDto | null {
  const candidate = details?.find((detail) => detail.quote)?.quote;
  if (
    !candidate ||
    typeof candidate !== 'object' ||
    !('quoteFingerprint' in candidate) ||
    typeof candidate.quoteFingerprint !== 'string'
  ) {
    return null;
  }
  return candidate as CheckoutQuoteDto;
}

/** Teto da espera pelos dados salvos; depois disso os campos aparecem. */
const RECOGNITION_WAIT_MS = 6_000;
const RECOGNITION_FALLBACK_NOTICE =
  'Não conseguimos buscar seus endereços salvos agora. É só preencher os dados abaixo.';

export function CheckoutForm({
  storeId,
  storeSlug,
  deliveryEnabled,
  pickupEnabled,
  paymentConfig,
  deliveryZones = [],
  deliveryFeeMode = 'ZONES',
  fulfillmentOptions,
  publicVapidKey = null,
  expectsDeviceRecognition = false,
  storeName = '',
  storeHasWhatsapp = false,
  storeCity = '',
  storeState = '',
  initialModality,
  initialCouponCode = '',
  automaticRecognitionManaged = false,
  automaticRecognitionBootstrap,
  initialAuthenticatedCustomer,
  loyaltyAdvancedEnabled = false,
  scheduling = null,
  schedulingRequired = false,
}: CheckoutFormProps) {
  const { navigate } = useNavigationTransition();
  const schedulingAvailable = Boolean(scheduling?.available && scheduling.slots.length > 0);
  const [scheduledFor, setScheduledFor] = useState<string | null>(() =>
    schedulingRequired && schedulingAvailable ? (scheduling?.slots[0]?.startsAt ?? null) : null,
  );
  const items = useCartStore((state) => state.items);
  const activeStoreId = useCartStore((state) => state.storeId);
  const setStore = useCartStore((state) => state.setStore);
  const clearCart = useCartStore((state) => state.clearCart);
  const getCartSnapshot = useCartStore((state) => state.getSnapshot);
  const cartCouponCode = useCartStore(selectCartCouponCode);
  const setCartCouponCode = useCartStore((state) => state.setCouponCode);
  const rememberOrder = usePublicOrderHistoryStore((state) => state.rememberOrder);
  const [isPending, startTransition] = useTransition();
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Fica ligado até a próxima tela chegar: o checkout não volta a parecer editável.
  const [orderSent, setOrderSent] = useState(false);
  const [couponReviewError, setCouponReviewError] = useState<string | null>(null);
  const [selectedLoyaltyRewardId, setSelectedLoyaltyRewardId] = useState<string | null>(null);
  const [changedQuote, setChangedQuote] = useState<CheckoutQuoteDto | null>(null);
  const [acceptedChangedQuote, setAcceptedChangedQuote] = useState<CheckoutQuoteDto | null>(null);
  const [recognizedCustomer, setRecognizedCustomer] = useState<RecognizedCustomer | null>(null);
  const [recognitionDialogOpen, setRecognitionDialogOpen] = useState(false);
  const [recognitionPending, setRecognitionPending] = useState(false);
  const [recognitionAction, setRecognitionAction] = useState<RecognitionAction | null>(null);
  const [recognitionError, setRecognitionError] = useState<string | null>(null);
  const [recognitionNotice, setRecognitionNotice] = useState<string | null>(null);
  const [selectedAddressReference, setSelectedAddressReference] = useState<string | null>(null);
  const [confirmedSavedAddress, setConfirmedSavedAddress] =
    useState<MaskedCustomerAddressDto | null>(null);
  // Os dados salvos neste aparelho entram sem abrir a janela.
  const [recognizedByDevice, setRecognizedByDevice] = useState(false);
  // Guardados no próprio celular no último pedido: valem na hora, sem consultar o servidor.
  const [savedCustomer, setSavedCustomer] = useState(() =>
    initialAuthenticatedCustomer ? null : readSavedCustomer(storeId),
  );
  const [recognitionSettled, setRecognitionSettled] = useState(
    !expectsDeviceRecognition || Boolean(initialAuthenticatedCustomer) || savedCustomer !== null,
  );
  // Bairro da sacola, guardado quando um endereço salvo passa a definir a região.
  const [bagZoneId, setBagZoneId] = useState<string | null>(null);
  const [savedAddressAccepted, setSavedAddressAccepted] = useState(false);
  const reopeningSavedAddressesRef = useRef(false);
  const submitLockRef = useRef(false);
  const idempotencyRef = useRef<CheckoutIdempotencyRecord | null>(null);
  const recognitionTriggerRef = useRef<HTMLButtonElement>(null);
  const recognitionSessionActiveRef = useRef(false);
  const automaticRecognitionRequestRef = useRef<{
    storeId: string;
    request: Promise<CustomerRecognitionResult | null>;
  } | null>(null);
  const completedRef = useRef(false);
  const restoredRef = useRef(false);
  const telemetryStartedRef = useRef(false);
  const telemetryAbandonedRef = useRef(false);
  const [focusRequest, setFocusRequest] = useState<{
    field: FieldPath<CheckoutFormValues>;
  } | null>(null);
  const canDeliver = deliveryEnabled;
  const recognitionEndpoint = `/api/storefront/${encodeURIComponent(storeSlug)}/checkout/recognition`;
  const defaultModality =
    initialModality === 'DELIVERY' && canDeliver
      ? 'DELIVERY'
      : initialModality === 'PICKUP' && pickupEnabled
        ? 'PICKUP'
        : canDeliver
          ? 'DELIVERY'
          : 'PICKUP';
  const onlinePixMethod = paymentConfig.methods.find(
    (method) => method.method === 'PIX' && method.processing === 'ONLINE',
  );
  const onlinePayment = Boolean(onlinePixMethod);
  const onlineSandbox = onlinePixMethod?.environment === 'SANDBOX';
  const availablePaymentMethods = useMemo<Array<'PIX' | 'CASH' | 'CARD_ON_DELIVERY'>>(
    () =>
      paymentConfig.methods
        .map((method) => method.method)
        .filter(
          (method): method is 'PIX' | 'CASH' | 'CARD_ON_DELIVERY' => method !== 'CARD_IN_PERSON',
        ),
    [paymentConfig.methods],
  );
  const defaultPayment = availablePaymentMethods[0] ?? 'PIX';

  const form = useForm<CheckoutFormValues>({
    resolver: zodResolver(checkoutFormSchema),
    mode: 'onBlur',
    defaultValues: {
      identityMode: initialAuthenticatedCustomer ? 'AUTHENTICATED' : 'VISITOR',
      customerName: initialAuthenticatedCustomer?.name ?? '',
      customerPhone: initialAuthenticatedCustomer?.phone ?? '',
      modality: defaultModality,
      deliveryFeeMode,
      deliveryZoneId: '',
      deliveryPostalCode: formatPostalCode(initialAuthenticatedCustomer?.address?.zipCode ?? ''),
      savedAddressReference: '',
      address: {
        street: initialAuthenticatedCustomer?.address?.street ?? '',
        number: initialAuthenticatedCustomer?.address?.number ?? '',
        neighborhood: '',
        complement: initialAuthenticatedCustomer?.address?.complement ?? '',
        reference: initialAuthenticatedCustomer?.address?.reference ?? '',
      },
      // Já vem ligado, à vista e fácil de desligar; a página de privacidade diz o mesmo.
      saveCustomerData: true,
      addressLabel: 'HOME',
      setAddressAsDefault: false,
      paymentMethod: defaultPayment,
      onlinePayment,
      onlineSandbox,
      payerEmail: onlineSandbox ? MERCADO_PAGO_SANDBOX_PIX_PAYER_EMAIL : '',
      cashWithoutChange: false,
      changeFor: '',
      couponCode: initialCouponCode,
      notes: '',
    },
  });
  const { control, handleSubmit, setValue, setError, setFocus, clearErrors, getValues, reset } =
    form;

  const [
    identityMode,
    modality,
    deliveryZoneId,
    deliveryPostalCode,
    savedAddressReference,
    paymentMethod,
    couponCode,
  ] = useWatch({
    control,
    name: [
      'identityMode',
      'modality',
      'deliveryZoneId',
      'deliveryPostalCode',
      'savedAddressReference',
      'paymentMethod',
      'couponCode',
    ],
  });
  const normalizedPostalCode = deliveryPostalCode.replace(/\D/g, '');
  const quotePostalCode = normalizedPostalCode.length === 8 ? normalizedPostalCode : '';
  const onlinePixSelected = onlinePayment && paymentMethod === 'PIX';
  const quoteInput = useMemo<CheckoutQuoteInput | null>(() => {
    if (activeStoreId !== storeId || items.length === 0) return null;
    if (modality === 'DELIVERY' && !savedAddressReference) {
      if (deliveryFeeMode === 'ZONES' && !deliveryZoneId) return null;
      // Por km, sem CEP completo não há distância para calcular.
      if (deliveryFeeMode === 'DISTANCE' && !quotePostalCode) return null;
    }
    return {
      modality,
      deliveryZoneId: modality === 'DELIVERY' && deliveryZoneId ? deliveryZoneId : undefined,
      deliveryPostalCode: modality === 'DELIVERY' && quotePostalCode ? quotePostalCode : undefined,
      savedAddressReference:
        modality === 'DELIVERY' && savedAddressReference ? savedAddressReference : undefined,
      couponCode: couponCode.trim() || undefined,
      loyaltyRewardId: selectedLoyaltyRewardId ?? undefined,
      useVerifiedOffers: identityMode === 'AUTHENTICATED',
      scheduledFor: scheduledFor ?? undefined,
      items: items.map(cartItemToCheckoutLine),
    };
  }, [
    activeStoreId,
    scheduledFor,
    couponCode,
    selectedLoyaltyRewardId,
    identityMode,
    deliveryZoneId,
    deliveryFeeMode,
    items,
    modality,
    quotePostalCode,
    savedAddressReference,
    storeId,
  ]);
  const hasAccount = Boolean(initialAuthenticatedCustomer);
  // Com conta, a sacola já contou as ofertas dela; pedindo para outra pessoa, não valem.
  const sharesCartQuote = useCallback(
    (input: Partial<CheckoutQuoteInput>) => !(hasAccount && input.useVerifiedOffers === false),
    [hasAccount],
  );
  const readKnownQuote = useCallback(
    (input: Partial<CheckoutQuoteInput>) =>
      sharesCartQuote(input) ? readCartQuote(storeSlug, input) : null,
    [sharesCartQuote, storeSlug],
  );
  const readPendingQuote = useCallback(
    (input: Partial<CheckoutQuoteInput>) =>
      sharesCartQuote(input) ? readPendingCartQuote(storeSlug, input) : null,
    [sharesCartQuote, storeSlug],
  );
  const shareAnswer = useCallback(
    (input: Partial<CheckoutQuoteInput>, answer: CheckoutQuoteDto) => {
      if (sharesCartQuote(input)) rememberCartQuote(storeSlug, input, answer);
    },
    [sharesCartQuote, storeSlug],
  );
  const {
    quote,
    isCurrent: quoteIsCurrent,
    error: quoteError,
    isLoading: quoteLoading,
    refetch: refetchQuote,
  } = useCheckoutQuote({
    storeSlug,
    input: quoteInput,
    readKnownQuote,
    readPendingQuote,
    onAnswer: shareAnswer,
  });
  useEffect(() => {
    if (!quoteIsCurrent || !quote?.canCheckout || !quotePostalCode) return;
    if (quote.deliveryZoneId && quote.deliveryZoneId === deliveryZoneId) {
      rememberConfirmedPostalCode(storeSlug, deliveryZoneId, quotePostalCode);
    }
  }, [deliveryZoneId, quote, quoteIsCurrent, quotePostalCode, storeSlug]);
  const effectiveQuote = acceptedChangedQuote ?? quote;
  const couponQuoteIssue =
    effectiveQuote?.issues.find((issue) => issue.code === 'COUPON_INVALID') ?? null;
  const couponCorrectionMessage = couponReviewError ?? couponQuoteIssue?.message ?? null;
  const hasAuthenticatedCustomer = Boolean(initialAuthenticatedCustomer);
  const bagZone = deliveryZones.find((zone) => zone.id === bagZoneId) ?? null;
  // O bairro escolhido na sacola não é o do endereço salvo: o cliente decide antes de enviar.
  const savedAddressConflict = Boolean(
    modality === 'DELIVERY' &&
    confirmedSavedAddress &&
    !savedAddressAccepted &&
    bagZone &&
    quote?.deliveryZoneId &&
    quote.deliveryZoneId !== bagZone.id,
  );
  const draftZoneId =
    deliveryZoneId ||
    (confirmedSavedAddress ? (!savedAddressConflict && quote?.deliveryZoneId) || bagZoneId : null);
  useEffect(() => {
    setStore(storeId, storeSlug);
    return subscribeToCartStorage(storeId, storeSlug);
  }, [setStore, storeId, storeSlug]);

  useEffect(() => {
    if (!focusRequest) return;
    const frame = requestAnimationFrame(() => {
      // Bairro e troco são botões, não campos do formulário.
      const target = document.querySelector<HTMLElement>(
        focusRequest.field === 'deliveryZoneId'
          ? '[data-cart-place], #deliveryPostalCode'
          : focusRequest.field === 'changeFor'
            ? '#changeFor, [data-change-options] button'
            : `[name="${focusRequest.field}"]`,
      );
      if (target) target.focus();
      else setFocus(focusRequest.field);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRequest, setFocus]);

  // O aviso de preço novo fica acima do botão fixo: leva o cliente até ele.
  useEffect(() => {
    if (!changedQuote) return;
    document.querySelector<HTMLElement>('[data-quote-changed]')?.focus();
  }, [changedQuote]);

  const applyDeviceRecognition = useEffectEvent(async (customer: RecognizedCustomer) => {
    const touched = getValues(['customerName', 'customerPhone', 'address.street']).some(Boolean);
    const preferred =
      customer.maskedAddresses.find((address) => address.isDefault) ?? customer.maskedAddresses[0];
    // Quem já começou a preencher não perde o que digitou: só recebe a oferta.
    if (!touched) {
      if (preferred) await confirmSavedAddress(customer, preferred.opaqueReference, false);
      else await continueWithNewAddress(false);
    }
    setRecognitionSettled(true);
  });

  useEffect(() => {
    if (recognitionSettled) return;
    const timer = window.setTimeout(() => setRecognitionSettled(true), RECOGNITION_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [recognitionSettled]);

  useEffect(() => {
    if (savedCustomer) return;
    const bootstrappedRequest =
      automaticRecognitionBootstrap?.storeSlug === storeSlug
        ? automaticRecognitionBootstrap.request
        : null;
    if (automaticRecognitionManaged && !bootstrappedRequest) return;
    if (
      !bootstrappedRequest &&
      (!automaticRecognitionRequestRef.current ||
        automaticRecognitionRequestRef.current.storeId !== storeId)
    ) {
      automaticRecognitionRequestRef.current = {
        storeId,
        request: fetch(recognitionEndpoint, {
          method: 'GET',
          cache: 'no-store',
        })
          .then(async (response) => {
            const body = (await response.json()) as unknown;
            return response.ok && isRecognitionResult(body) ? body : null;
          })
          .catch(() => null),
      };
    }

    const request = bootstrappedRequest
      ? bootstrappedRequest.then((body) => (isRecognitionResult(body) ? body : null))
      : automaticRecognitionRequestRef.current?.request;
    if (!request) return;

    let active = true;
    void request.then((body) => {
      if (!active) return;
      if (!body?.recognized || hasAuthenticatedCustomer) {
        setRecognitionSettled(true);
        return;
      }

      recognitionSessionActiveRef.current = true;
      setRecognizedCustomer(body);
      setRecognitionError(null);
      setRecognitionNotice(null);
      const preferredAddress =
        body.maskedAddresses.find((address) => address.isDefault) ?? body.maskedAddresses[0];
      setSelectedAddressReference(preferredAddress?.opaqueReference ?? null);
      setRecognizedByDevice(true);
      void applyDeviceRecognition(body);
      return;
    });

    return () => {
      active = false;
    };
  }, [
    automaticRecognitionBootstrap,
    automaticRecognitionManaged,
    hasAuthenticatedCustomer,
    recognitionEndpoint,
    savedCustomer,
    storeId,
    storeSlug,
  ]);

  useEffect(() => {
    if (activeStoreId !== storeId || items.length === 0) return;
    if (telemetryStartedRef.current) return;
    telemetryStartedRef.current = true;
    reportCheckoutEvent(storeSlug, { event: 'checkout_started', step: CHECKOUT_STEP });
    reportCheckoutEvent(storeSlug, { event: 'checkout_step_viewed', step: CHECKOUT_STEP });
  }, [activeStoreId, items.length, storeId, storeSlug]);

  useEffect(() => {
    const reportAbandonment = (reason: 'navigation' | 'page_hidden') => {
      if (completedRef.current || !telemetryStartedRef.current || telemetryAbandonedRef.current) {
        return;
      }
      telemetryAbandonedRef.current = true;
      reportCheckoutAbandonment(storeSlug, CHECKOUT_STEP, reason);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') reportAbandonment('page_hidden');
    };
    const handlePageHide = () => reportAbandonment('navigation');
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      if (recognitionSessionActiveRef.current && !completedRef.current) {
        void fetch(recognitionEndpoint, {
          method: 'DELETE',
          cache: 'no-store',
          keepalive: true,
        }).catch(() => undefined);
      }
    };
  }, [recognitionEndpoint, storeSlug]);

  // A confirmação já está no aparelho quando a loja responde.
  useEffect(() => void preloadOrderSentScreen().catch(() => undefined), []);
  useEffect(prepareOrderSentSound, []);

  useEffect(() => {
    if (activeStoreId !== storeId || restoredRef.current) return;
    restoredRef.current = true;
    const draft = readCheckoutDraft(getSessionStorage(), storeId);
    const visitor = initialAuthenticatedCustomer ? undefined : readVisitorMemory(storeId);
    if (initialAuthenticatedCustomer) {
      // A conta traz os próprios dados: os do celular não podem competir com ela.
      clearVisitorMemory();
      clearSavedCustomer(storeId);
    }
    if (!draft && !visitor && !savedCustomer) {
      if (!initialCouponCode && cartCouponCode) {
        setValue('couponCode', cartCouponCode);
      }
      return;
    }
    const byZone = deliveryFeeMode === 'ZONES';
    const knownZone = (id: string | null | undefined) =>
      id && deliveryZones.some((zone) => zone.id === id) ? id : '';
    const chosenZoneId = knownZone(draft?.deliveryZoneId);
    const typedPostalCode =
      visitor && visitor.deliveryZoneId === draft?.deliveryZoneId
        ? (visitor.deliveryPostalCode ?? '')
        : '';
    // O endereço guardado só entra se for do bairro e do CEP escolhidos na sacola.
    const savedAddress =
      savedCustomer?.address &&
      !visitor?.address &&
      (!byZone || !chosenZoneId || savedCustomer.address.zoneId === chosenZoneId) &&
      (!typedPostalCode || postalCodeDigits(typedPostalCode) === savedCustomer.address.postalCode)
        ? savedCustomer.address
        : null;
    reset((current) => ({
      ...current,
      ...visitor,
      customerName: visitor?.customerName ?? savedCustomer?.name ?? current.customerName,
      customerPhone: visitor?.customerPhone ?? savedCustomer?.phone ?? current.customerPhone,
      address:
        visitor?.address ??
        (savedAddress
          ? {
              street: savedAddress.street,
              number: savedAddress.number,
              neighborhood: savedAddress.neighborhood,
              complement: savedAddress.complement,
              reference: savedAddress.reference,
            }
          : current.address),
      deliveryPostalCode:
        typedPostalCode ||
        (savedAddress
          ? formatPostalCode(savedAddress.postalCode)
          : visitor
            ? ''
            : current.deliveryPostalCode),
      // Com a escolha na sacola, ela vale mais que um endereço antigo do checkout.
      modality:
        draft?.modality === 'DELIVERY' && canDeliver
          ? 'DELIVERY'
          : draft?.modality === 'PICKUP' && pickupEnabled
            ? 'PICKUP'
            : defaultModality,
      paymentMethod:
        draft && availablePaymentMethods.includes(draft.paymentMethod)
          ? draft.paymentMethod
          : defaultPayment,
      deliveryZoneId: chosenZoneId || (byZone ? knownZone(savedAddress?.zoneId) : ''),
      couponCode: initialCouponCode || cartCouponCode || '',
    }));
  }, [
    activeStoreId,
    initialAuthenticatedCustomer,
    availablePaymentMethods,
    canDeliver,
    cartCouponCode,
    defaultModality,
    defaultPayment,
    deliveryFeeMode,
    deliveryZones,
    initialCouponCode,
    onlinePayment,
    pickupEnabled,
    reset,
    savedCustomer,
    setValue,
    storeId,
  ]);

  const { subscribe } = form;
  useEffect(
    () =>
      subscribe({
        formState: { values: true },
        callback: ({ values }) => {
          if (
            !restoredRef.current ||
            completedRef.current ||
            useCartStore.getState().storeId !== storeId ||
            !useCartStore.getState().items.length
          )
            return;
          if (values.identityMode !== 'VISITOR' || initialAuthenticatedCustomer) {
            clearVisitorMemory();
            return;
          }
          const {
            customerName,
            customerPhone,
            address,
            deliveryPostalCode,
            deliveryZoneId,
            notes,
            cashWithoutChange,
            changeFor,
            saveCustomerData,
          } = values;
          rememberVisitor(storeId, {
            customerName,
            customerPhone,
            address: { ...address },
            deliveryPostalCode,
            deliveryZoneId: deliveryZoneId || undefined,
            notes,
            cashWithoutChange,
            changeFor,
            // Quem desligou não pode encontrar ligado ao voltar da sacola.
            saveCustomerData,
          });
        },
      }),
    [subscribe, storeId, initialAuthenticatedCustomer],
  );

  useEffect(() => {
    if (!restoredRef.current || completedRef.current) return;
    const timer = window.setTimeout(() => {
      writeCheckoutDraft(getSessionStorage(), storeId, {
        step: CHECKOUT_STEP,
        modality,
        deliveryZoneId: draftZoneId || undefined,
        paymentMethod,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [draftZoneId, modality, paymentMethod, storeId]);

  useEffect(() => {
    if (activeStoreId !== storeId || !restoredRef.current) return;
    const timer = window.setTimeout(() => {
      setCartCouponCode(couponCode);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [activeStoreId, couponCode, setCartCouponCode, storeId]);

  const quoteInputKey = useMemo(() => JSON.stringify(quoteInput), [quoteInput]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setChangedQuote(null);
      setAcceptedChangedQuote(null);
      setSubmitError(null);
      setCouponReviewError(null);
    });
    return () => {
      active = false;
    };
  }, [quoteInputKey]);

  async function requestRecognition() {
    setRecognitionPending(true);
    setRecognitionError(null);
    setRecognitionNotice(null);
    setRecognizedCustomer(null);
    setConfirmedSavedAddress(null);
    setSelectedAddressReference(null);
    setValue('savedAddressReference', '');
    setValue('identityMode', 'VISITOR', { shouldDirty: false });
    recognitionSessionActiveRef.current = true;

    try {
      const [customerPhone, customerName] = getValues(['customerPhone', 'customerName']);
      const response = await fetch(recognitionEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerPhone,
          customerName,
        }),
        cache: 'no-store',
      });
      const body = (await response.json()) as unknown;
      if (!isRecognitionResult(body)) {
        throw new Error('Resposta de reconhecimento inválida.');
      }

      if (!body.recognized) {
        // Cliente novo não tem nada a recuperar: seguir em frente sem aviso.
        // Antes aparecia "Não foi possível recuperar…", que parecia um erro.
        setRecognitionNotice(
          body.recognitionUnavailable
            ? RECOGNITION_FALLBACK_NOTICE
            : 'Não encontramos um endereço salvo com esse nome e WhatsApp. É só preencher abaixo.',
        );
        return;
      }

      setRecognizedCustomer(body);
      setRecognizedByDevice(false);
      if (body.maskedAddresses.length === 0) {
        await continueWithNewAddress(false);
        return;
      }

      const preferredAddress =
        body.maskedAddresses.find((address) => address.isDefault) ?? body.maskedAddresses[0];
      setSelectedAddressReference(preferredAddress.opaqueReference);
      setRecognitionDialogOpen(true);
    } catch {
      setRecognizedCustomer(null);
      setRecognitionNotice(RECOGNITION_FALLBACK_NOTICE);
    } finally {
      setRecognitionPending(false);
    }
  }

  async function patchRecognition(body: Record<string, string>) {
    const response = await fetch(recognitionEndpoint, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    const result = (await response.json()) as unknown;
    if (!response.ok || !isRecognitionConfirmation(result)) {
      throw new Error('Não foi possível confirmar os dados salvos.');
    }
    return result;
  }

  async function confirmSavedAddress(
    customer = recognizedCustomer,
    reference = selectedAddressReference,
    chosenByCustomer = true,
  ) {
    if (!reference || !customer) return;
    setRecognitionAction('confirm');
    setRecognitionError(null);
    try {
      const confirmation = await patchRecognition({
        action: 'CONFIRM_ADDRESS',
        opaqueReference: reference,
      });
      if (confirmation.mode !== 'SAVED_ADDRESS') {
        throw new Error('A confirmação do endereço é inválida.');
      }
      const address = customer.maskedAddresses.find(
        (candidate) => candidate.opaqueReference === reference,
      );
      if (!address) throw new Error('O endereço escolhido não está mais disponível.');

      reopeningSavedAddressesRef.current = false;
      // Lê antes: logo abaixo o campo é limpo, e a região passa a vir do endereço.
      const chosenZoneId = getValues('deliveryZoneId');
      if (chosenZoneId) setBagZoneId(chosenZoneId);
      setSavedAddressAccepted(chosenByCustomer);
      setConfirmedSavedAddress(address);
      setValue('identityMode', 'RECOGNIZED', { shouldDirty: false });
      setValue('savedAddressReference', confirmation.opaqueReference, { shouldDirty: true });
      if (!address.requiresDeliveryZoneSelection) {
        setValue('deliveryZoneId', '', { shouldDirty: true });
      } else if (!getValues('deliveryZoneId') && bagZoneId) {
        setValue('deliveryZoneId', bagZoneId, { shouldDirty: true });
      }
      clearErrors();
      setRecognitionDialogOpen(false);
    } catch (error) {
      setRecognitionError(
        error instanceof Error
          ? error.message
          : 'Este endereço não está mais disponível. Informe um novo endereço.',
      );
    } finally {
      setRecognitionAction(null);
    }
  }

  /** Sem o endereço salvo, volta a valer o bairro escolhido na sacola. */
  function restoreBagZone() {
    if (bagZoneId && !getValues('deliveryZoneId')) {
      setValue('deliveryZoneId', bagZoneId, { shouldDirty: true });
    }
  }

  /** "Outro endereço" encerra as referências salvas no servidor: voltar a elas pede uma nova leitura. */
  async function reopenSavedAddresses() {
    setRecognitionAction('confirm');
    setRecognitionError(null);
    try {
      const response = await fetch(recognitionEndpoint, { method: 'GET', cache: 'no-store' });
      const body = (await response.json()) as unknown;
      if (!response.ok || !isRecognitionResult(body) || !body.recognized) {
        throw new Error('Endereços salvos indisponíveis.');
      }
      reopeningSavedAddressesRef.current = true;
      recognitionSessionActiveRef.current = true;
      setRecognizedCustomer(body);
      const preferred =
        body.maskedAddresses.find((address) => address.isDefault) ?? body.maskedAddresses[0];
      setSelectedAddressReference(preferred?.opaqueReference ?? null);
      setRecognitionDialogOpen(true);
    } catch {
      setRecognitionNotice('Não conseguimos abrir seus endereços salvos agora. Preencha abaixo.');
    } finally {
      setRecognitionAction(null);
    }
  }

  async function continueWithNewAddress(showDialogError = true) {
    setRecognitionAction('new-address');
    setRecognitionError(null);
    let recognized = false;
    try {
      await patchRecognition({ action: 'USE_NEW_ADDRESS' });
      recognized = true;
    } catch {
      if (showDialogError) {
        setRecognitionNotice(RECOGNITION_FALLBACK_NOTICE);
      }
    } finally {
      reopeningSavedAddressesRef.current = false;
      restoreBagZone();
      setConfirmedSavedAddress(null);
      setSelectedAddressReference(null);
      setValue('savedAddressReference', '', { shouldDirty: true });
      setValue('identityMode', recognized ? 'RECOGNIZED' : 'VISITOR', {
        shouldDirty: false,
      });
      setRecognitionDialogOpen(false);
      setRecognitionAction(null);
    }
  }

  async function rejectRecognizedCustomer(action: 'not-me' | 'forget' = 'not-me') {
    setRecognitionAction(action);
    setRecognitionError(null);
    try {
      await fetch(`${recognitionEndpoint}?forgetDevice=1`, {
        method: 'DELETE',
        cache: 'no-store',
      });
    } catch {
      // O checkout visitante continua seguro; a sessão expira no servidor.
    } finally {
      recognitionSessionActiveRef.current = false;
      restoreBagZone();
      setRecognizedByDevice(false);
      setRecognizedCustomer(null);
      setConfirmedSavedAddress(null);
      setSelectedAddressReference(null);
      setValue('savedAddressReference', '', { shouldDirty: true });
      setValue('customerName', '', { shouldDirty: true });
      setValue('customerPhone', '', { shouldDirty: true });
      setValue('saveCustomerData', false, { shouldDirty: true });
      setValue('setAddressAsDefault', false, { shouldDirty: true });
      setValue('identityMode', 'VISITOR', { shouldDirty: false });
      setRecognitionDialogOpen(false);
      setRecognitionAction(null);
      setRecognitionNotice(
        'Reconhecimento removido desta loja. Informe seus dados para continuar.',
      );
    }
  }

  async function forgetRecognizedCustomer() {
    if (savedCustomer) {
      clearSavedCustomer(storeId);
      setSavedCustomer(null);
      clearCustomerFields();
    }
    await rejectRecognizedCustomer('forget');
  }

  function handleRecognitionDialogOpenChange(open: boolean) {
    setRecognitionDialogOpen(open);
    // Fechou sem escolher: mantém o endereço novo, agora com a leitura refeita.
    if (!open && reopeningSavedAddressesRef.current) void continueWithNewAddress(false);
  }

  const handleValidSubmit: SubmitHandler<CheckoutFormValues> = (validValues) => {
    setSubmitError(null);
    setChangedQuote(null);
    if (savedAddressConflict) {
      document.querySelector<HTMLElement>('[data-address-conflict] button')?.focus();
      return;
    }
    const coverageIssue = effectiveQuote?.issues.find((issue) =>
      DELIVERY_BLOCKING_ISSUES.has(issue.code),
    );
    if (coverageIssue && !validValues.savedAddressReference) {
      setError('deliveryPostalCode', { message: coverageIssue.message });
      setFocusRequest({ field: 'deliveryPostalCode' });
      return;
    }
    if (
      !effectiveQuote ||
      !effectiveQuote.canCheckout ||
      (!acceptedChangedQuote && !quoteIsCurrent)
    ) {
      setSubmitError(
        effectiveQuote?.issues[0]?.message ??
          quoteError?.message ??
          'Aguarde a atualização dos valores antes de confirmar.',
      );
      return;
    }
    if (
      onlinePixSelected &&
      onlineSandbox &&
      effectiveQuote.total !== MERCADO_PAGO_SANDBOX_PIX_AMOUNT_CENTS
    ) {
      setError('paymentMethod', { message: MERCADO_PAGO_SANDBOX_PIX_AMOUNT_MESSAGE });
      setSubmitError(MERCADO_PAGO_SANDBOX_PIX_AMOUNT_MESSAGE);
      setFocusRequest({ field: 'paymentMethod' });
      return;
    }
    if (validValues.paymentMethod === 'CASH' && !validValues.cashWithoutChange) {
      // O total pode ter mudado depois de escolher o troco (cupom, fidelidade).
      const message = changeForError(validValues.changeFor, effectiveQuote.total);
      if (message) {
        setError('changeFor', { message });
        setFocusRequest({ field: 'changeFor' });
        return;
      }
    }

    startTransition(async () => {
      try {
        const changeFor =
          validValues.paymentMethod === 'CASH' &&
          !validValues.cashWithoutChange &&
          validValues.changeFor
            ? (parseChangeForCents(validValues.changeFor) ?? undefined)
            : undefined;
        const commonPayload = {
          ...quoteInput!,
          deliveryAddress:
            validValues.modality === 'DELIVERY' && !validValues.savedAddressReference
              ? {
                  postalCode: normalizedPostalCode || undefined,
                  street: validValues.address.street,
                  number: validValues.address.number,
                  neighborhood: validValues.address.neighborhood || undefined,
                  complement: validValues.address.complement,
                  reference: validValues.address.reference,
                }
              : undefined,
          saveCustomerData: validValues.saveCustomerData,
          addressLabel: validValues.addressLabel,
          setAddressAsDefault:
            validValues.saveCustomerData && !validValues.savedAddressReference
              ? validValues.setAddressAsDefault
              : false,
          paymentMethod: validValues.paymentMethod,
          payerEmail: onlinePixSelected ? validValues.payerEmail.trim() : undefined,
          changeFor,
          notes: validValues.notes,
          expectedQuoteFingerprint: effectiveQuote.quoteFingerprint,
        };
        const payload =
          identityMode !== 'VISITOR'
            ? {
                ...commonPayload,
                identityMode,
              }
            : {
                ...commonPayload,
                identityMode: 'VISITOR' as const,
                customerName: validValues.customerName,
                customerPhone: validValues.customerPhone,
              };
        const storage = getSessionStorage();
        const storageKey = `checkout-idempotency:${storeSlug}`;
        idempotencyRef.current = await resolveCheckoutIdempotency(
          payload,
          storage,
          storageKey,
          idempotencyRef.current,
        );
        const result = await sendOrder(
          storeSlug,
          { ...payload, idempotencyKey: idempotencyRef.current.key },
          { deviceSessionId: readMercadoPagoDeviceSessionId() },
        );

        if (!result.success) {
          if (result.error.code === 'QUOTE_CHANGED') {
            const nextQuote = quoteFromErrorDetails(result.error.details);
            if (nextQuote) {
              reportCheckoutEvent(storeSlug, {
                event: 'checkout_quote_changed',
                step: 'review',
                reason: 'quote_changed',
              });
              setChangedQuote(nextQuote);
              setAcceptedChangedQuote(null);
              return;
            }
          }
          if (result.error.code === 'OUTSIDE_DELIVERY_AREA') {
            const field = 'deliveryPostalCode';
            if (validValues.savedAddressReference) setSubmitError(result.error.message);
            else setError(field, { message: result.error.message });
            setFocusRequest({ field });
            return;
          }
          if (result.error.code === 'COUPON_INVALID') {
            setCouponReviewError(result.error.message);
            return;
          }
          const changeForIssue =
            result.error.details?.some((detail) => detail.path === 'changeFor') ||
            /troco/iu.test(result.error.message);
          if (changeForIssue) {
            setError('changeFor', { message: result.error.message });
            setFocusRequest({ field: 'changeFor' });
            return;
          }
          const payerEmailIssue = result.error.details?.some(
            (detail) => detail.path === 'payerEmail',
          );
          if (payerEmailIssue || result.error.code === 'PAYMENT_CREATION_FAILED') {
            idempotencyRef.current = null;
            clearCheckoutIdempotency(storage, storageKey);
            if (payerEmailIssue) setError('payerEmail', { message: result.error.message });
            setSubmitError(result.error.message);
            setFocusRequest({ field: payerEmailIssue ? 'payerEmail' : 'paymentMethod' });
            return;
          }
          setSubmitError(result.error.message);
          return;
        }

        completedRef.current = true;
        clearVisitorMemory();
        if (
          validValues.saveCustomerData &&
          validValues.identityMode === 'VISITOR' &&
          !initialAuthenticatedCustomer
        ) {
          writeSavedCustomer(storeId, {
            name: validValues.customerName,
            phone: validValues.customerPhone,
            address:
              validValues.modality === 'DELIVERY'
                ? {
                    ...validValues.address,
                    zoneId: validValues.deliveryZoneId || null,
                    postalCode: normalizedPostalCode,
                  }
                : // Retirada não muda o endereço de quem já tinha um.
                  savedCustomer?.phone === validValues.customerPhone
                  ? savedCustomer.address
                  : null,
          });
        }
        recognitionSessionActiveRef.current = false;
        reportBannerOrder(storeSlug, storeId, result.data.publicToken);
        if (!result.data.onlinePayment) {
          reportCheckoutEvent(storeSlug, { event: 'checkout_completed', step: 'review' });
        } else if (result.data.onlinePaymentState === 'READY') {
          reportCheckoutConversionEvent(storeSlug, result.data.publicToken, 'checkout_completed');
          reportCheckoutConversionEvent(storeSlug, result.data.publicToken, 'pix_created');
        }
        idempotencyRef.current = null;
        clearCheckoutIdempotency(storage, storageKey);
        clearCheckoutDraft(storage, storeId);
        writeLastFulfillment(storeId, {
          modality: validValues.modality,
          deliveryZoneId: validValues.deliveryZoneId || draftZoneId || null,
        });
        if (result.data.paymentReportToken) {
          storePaymentReportToken(result.data.publicToken, result.data.paymentReportToken);
        }
        const orderCreatedAt = new Date().toISOString();
        const publicOrderRecord = {
          trackingToken: result.data.publicToken,
          storeId,
          storeSlug,
          createdAt: orderCreatedAt,
        };
        rememberOrder(publicOrderRecord);
        if (result.data.onlinePayment && storage) {
          try {
            storage.setItem(
              `online-order-cart:${result.data.publicToken}`,
              JSON.stringify({ storeId, snapshot: getCartSnapshot() }),
            );
          } catch {
            // O backup é uma conveniência local; o pedido confirmado não depende dele.
          }
        }
        clearCart();
        try {
          // Um toque curto no celular confirma que deu certo, mesmo sem olhar a tela.
          navigator.vibrate?.(40);
        } catch {
          // Vibração é opcional.
        }
        const orderPath = `/${storeSlug}/order/${result.data.publicToken}`;
        rememberOrderCustomer(result.data.publicToken, validValues.customerName);
        // Com Pix falta pagar: vai direto a ele, e a confirmação aparece depois.
        if (validValues.paymentMethod !== 'PIX') {
          const slot = scheduledFor
            ? scheduling?.slots.find((option) => option.startsAt === scheduledFor)
            : undefined;
          showSentOrder({
            kind: 'SENT',
            publicToken: result.data.publicToken,
            storeSlug,
            orderPath,
            menuPath: `/${storeSlug}`,
            orderNumber: result.data.orderNumber,
            firstName: validValues.customerName.trim().split(/\s+/)[0]?.slice(0, 30) || null,
            storeName,
            modality: validValues.modality,
            when:
              scheduledFor && scheduling
                ? formatScheduledSlotLabel(scheduledFor, slot?.endsAt ?? null, scheduling.timeZone)
                : (formatEstimateRange(
                    effectiveQuote.estimatedMinMinutes,
                    effectiveQuote.estimatedMaxMinutes,
                  ) ?? fulfillmentOptions.estimatedTime),
            scheduled: Boolean(scheduledFor),
            total: formatCurrency(effectiveQuote.total),
            paymentLabel: validValues.paymentMethod === 'CASH' ? 'em dinheiro' : 'no cartão',
            publicVapidKey,
            whatsapp: storeHasWhatsapp ? 'LOADING' : null,
          });
        }
        setOrderSent(true);
        // Substitui o checkout no histórico: voltar não reabre um pedido já enviado.
        navigate(orderPath, { replace: true });
      } catch {
        setSubmitError('Não foi possível enviar seu pedido agora. Seus dados foram preservados.');
      }
    });
  };

  const handleInvalidSubmit: SubmitErrorHandler<CheckoutFormValues> = (invalidFields) => {
    let targetField: FieldPath<CheckoutFormValues> = 'notes';
    if (identityMode === 'VISITOR' && (invalidFields.customerName || invalidFields.customerPhone)) {
      targetField = invalidFields.customerName ? 'customerName' : 'customerPhone';
    } else if (
      invalidFields.modality ||
      invalidFields.deliveryZoneId ||
      invalidFields.deliveryPostalCode ||
      invalidFields.savedAddressReference ||
      invalidFields.address
    ) {
      targetField = invalidFields.deliveryZoneId
        ? 'deliveryZoneId'
        : invalidFields.deliveryPostalCode
          ? 'deliveryPostalCode'
          : invalidFields.address?.street
            ? 'address.street'
            : invalidFields.address?.number
              ? 'address.number'
              : invalidFields.address?.neighborhood
                ? 'address.neighborhood'
                : invalidFields.address?.complement
                  ? 'address.complement'
                  : invalidFields.address?.reference
                    ? 'address.reference'
                    : 'modality';
    } else if (
      invalidFields.paymentMethod ||
      invalidFields.cashWithoutChange ||
      invalidFields.changeFor ||
      invalidFields.payerEmail
    ) {
      targetField = invalidFields.payerEmail
        ? 'payerEmail'
        : invalidFields.changeFor
          ? 'changeFor'
          : 'paymentMethod';
    } else if (invalidFields.saveCustomerData || invalidFields.setAddressAsDefault) {
      targetField = invalidFields.setAddressAsDefault ? 'setAddressAsDefault' : 'saveCustomerData';
    } else if (invalidFields.notes) {
      targetField = 'notes';
    }
    setFocusRequest({ field: targetField });
  };

  /** Ao corrigir o troco, o aviso antigo some na hora (antes ficava até confirmar de novo). */
  function clearChangeForErrors() {
    clearErrors('changeFor');
    setSubmitError((current) => (current && /troco/iu.test(current) ? null : current));
  }

  function clearCustomerFields() {
    for (const field of [
      'customerName',
      'customerPhone',
      'deliveryPostalCode',
      'address.street',
      'address.number',
      'address.neighborhood',
      'address.complement',
      'address.reference',
    ] as const) {
      setValue(field, '', { shouldDirty: true });
    }
  }

  function orderForSomeoneElse() {
    clearCustomerFields();
    setValue('identityMode', 'VISITOR', { shouldDirty: true });
    clearVisitorMemory();
  }

  function removeCoupon() {
    setValue('couponCode', '', { shouldDirty: true });
    setCartCouponCode(null);
    setCouponReviewError(null);
  }

  function acceptChangedQuote() {
    setAcceptedChangedQuote(changedQuote);
    setChangedQuote(null);
    idempotencyRef.current = null;
  }

  function chooseLoyaltyReward(rewardId: string | null) {
    setSelectedLoyaltyRewardId(rewardId);
    setAcceptedChangedQuote(null);
    setChangedQuote(null);
    idempotencyRef.current = null;
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    // O pedido só sai pelo botão de confirmar; Enter num campo não envia nada.
    event.preventDefault();
  }

  function confirmOrder() {
    if (isPending || submitLockRef.current) return;
    // Dois toques seguidos não podem virar dois envios.
    submitLockRef.current = true;
    void handleSubmit(handleValidSubmit, handleInvalidSubmit)().finally(() => {
      submitLockRef.current = false;
    });
  }

  if (activeStoreId !== storeId) {
    return (
      <p className="text-text-muted py-12 text-center text-sm" role="status">
        Carregando sua sacola…
      </p>
    );
  }

  if (items.length === 0 && !orderSent) {
    return (
      <div className="border-tinta/10 bg-papel rounded-2xl border p-8 text-center">
        <ReceiptText className="text-text-muted mx-auto h-10 w-10" aria-hidden="true" />
        <h2 className="font-display text-tinta mt-4 text-xl font-bold">Sua sacola está vazia</h2>
        <p className="text-text-muted mt-2 text-sm">
          Escolha seus produtos antes de iniciar o checkout.
        </p>
        <Button asChild className="storefront-primary-action mt-6">
          <Link href={`/${storeSlug}`}>Voltar ao cardápio</Link>
        </Button>
      </div>
    );
  }

  const overlays = (
    <>
      {recognizedCustomer ? (
        <CustomerRecognitionDialog
          open={recognitionDialogOpen}
          customer={recognizedCustomer}
          selectedReference={selectedAddressReference}
          pendingAction={recognitionAction}
          error={recognitionError}
          returnFocusRef={recognitionTriggerRef}
          onOpenChange={handleRecognitionDialogOpenChange}
          onSelectAddress={setSelectedAddressReference}
          onConfirm={() => void confirmSavedAddress()}
          onUseNewAddress={() => void continueWithNewAddress()}
          onNotMe={() => void rejectRecognizedCustomer()}
          onForget={() => void forgetRecognizedCustomer()}
        />
      ) : null}
    </>
  );

  const loyaltyChooser = (
    <LoyaltyBenefitsChooser
      benefits={quote?.loyaltyBenefits ?? []}
      advancedEnabled={loyaltyAdvancedEnabled}
      selectedRewardId={selectedLoyaltyRewardId}
      couponActive={Boolean(couponCode.trim())}
      quoteLoading={quoteLoading}
      storeSlug={storeSlug}
      onSelect={chooseLoyaltyReward}
      onClear={() => chooseLoyaltyReward(null)}
      onReplaceCoupon={(rewardId) => {
        removeCoupon();
        chooseLoyaltyReward(rewardId);
      }}
    />
  );

  const quoteReady = Boolean(acceptedChangedQuote) || quoteIsCurrent;
  return (
    <form className="storefront-checkout-form" onSubmit={handleFormSubmit} noValidate>
      {onlinePixMethod ? <MercadoPagoDeviceScript publicKey={onlinePixMethod.publicKey} /> : null}
      <CheckoutOnePage
        form={form}
        storeSlug={storeSlug}
        storeCity={storeCity}
        storeState={storeState}
        items={items}
        options={fulfillmentOptions}
        paymentConfig={paymentConfig}
        quote={effectiveQuote}
        quoteReady={quoteReady}
        confirmedDeliveryFee={
          modality === 'DELIVERY' &&
          quoteReady &&
          effectiveQuote &&
          quoteResolvesDelivery(effectiveQuote)
            ? chargedDeliveryFee(effectiveQuote).fee
            : null
        }
        quoteError={quoteError?.message ?? null}
        onRetryQuote={() => void refetchQuote()}
        authenticatedCustomer={
          identityMode === 'AUTHENTICATED' ? (initialAuthenticatedCustomer ?? null) : null
        }
        onOrderForSomeoneElse={orderForSomeoneElse}
        savedCustomer={savedCustomer}
        recognizedCustomer={recognizedCustomer}
        recognizedByDevice={recognizedByDevice}
        recognitionSettled={recognitionSettled}
        recognitionPending={recognitionPending}
        recognitionBusy={recognitionAction !== null}
        recognitionNotice={recognitionNotice}
        recognitionTriggerRef={recognitionTriggerRef}
        savedAddress={confirmedSavedAddress}
        conflictingBagZone={savedAddressConflict ? (bagZone?.name ?? null) : null}
        onFindSavedAddress={() => {
          if (recognizedCustomer) setRecognitionDialogOpen(true);
          else void requestRecognition();
        }}
        onChooseSavedAddress={() => {
          // Com um endereço salvo em uso, a lista ainda vale; depois de "novo", relê.
          if (confirmedSavedAddress) setRecognitionDialogOpen(true);
          else if (recognizedByDevice) void reopenSavedAddresses();
          else void requestRecognition();
        }}
        onAcceptSavedAddress={() => setSavedAddressAccepted(true)}
        onUseNewAddress={() => void continueWithNewAddress()}
        onForgetCustomer={() => void forgetRecognizedCustomer()}
        schedulePicker={
          schedulingAvailable && scheduling ? (
            <ScheduledSlotPicker
              scheduling={scheduling}
              required={schedulingRequired}
              value={scheduledFor}
              onChange={setScheduledFor}
            />
          ) : null
        }
        scheduleIssue={
          effectiveQuote?.issues.find((issue) => issue.code === 'SCHEDULE_UNAVAILABLE')?.message ??
          null
        }
        scheduled={scheduledFor !== null}
        loyalty={loyaltyChooser}
        notices={
          <OfferEligibilityNotices notices={effectiveQuote?.offerNotices} storeSlug={storeSlug} />
        }
        couponIssue={couponCorrectionMessage}
        onRemoveCoupon={removeCoupon}
        changedQuote={changedQuote}
        onAcceptChangedQuote={acceptChangedQuote}
        onChangeForEdited={clearChangeForErrors}
        submitError={submitError}
        submitting={isPending || orderSent}
        sent={orderSent}
        onSubmit={confirmOrder}
      />
      {overlays}
    </form>
  );
}
