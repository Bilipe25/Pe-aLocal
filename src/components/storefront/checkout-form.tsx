'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertTriangle,
  Banknote,
  Bike,
  Check,
  CreditCard,
  Loader2,
  MapPin,
  QrCode,
  ReceiptText,
  Store,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import {
  type FormEvent,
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
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  checkoutFormSchema,
  formatPostalCode,
  type CheckoutFormValues,
} from '@/components/storefront/checkout-form-schema';
import {
  CartItemsSummary,
  CheckoutOrderPeek,
  FieldError,
  LoyaltyBenefitsChooser,
  QuoteChanges,
  QuoteSummary,
} from '@/components/storefront/checkout-parts';
import { CheckoutFulfillmentSummary } from '@/components/storefront/checkout-fulfillment-summary';
import { CheckoutOnePage } from '@/components/storefront/checkout-one-page';
import {
  chargedDeliveryFee,
  type CartFulfillmentOptions,
} from '@/features/storefront/cart-fulfillment';
import { createOrderAction } from '@/features/orders/actions';
import { useCheckoutQuote } from '@/hooks/use-checkout-quote';
import { formatPhoneInput } from '@/lib/brazil';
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
import { useStorefrontCartHref } from '@/components/storefront/storefront-look-context';
import { cartItemToCheckoutLine } from '@/lib/checkout/cart-intent';
import { storePaymentReportToken } from '@/lib/orders/payment-report-token-memory';
import { cn, formatCurrency } from '@/lib/utils';
import {
  changeForError,
  describeCashChange,
  formatEstimateRange,
  parseChangeForCents,
} from '@/lib/storefront/checkout-change';
import type { CheckoutQuoteInput } from '@/schemas/checkout';
import { selectCartCouponCode, subscribeToCartStorage, useCartStore } from '@/stores/cart-store';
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
import { ScheduledSlotPicker } from '@/components/storefront/scheduled-slot-picker';
import { readMercadoPagoDeviceSessionId } from '@/lib/mercado-pago/device-session';
import { formatScheduledSlotLabel } from '@/features/stores/scheduling';

export { describeQuoteChanges } from '@/components/storefront/checkout-parts';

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

type CheckoutStep = 'identification' | 'fulfillment' | 'payment' | 'review';
export type RecognizedCustomer = Extract<CustomerRecognitionResult, { recognized: true }>;
export type RecognitionAction = 'confirm' | 'new-address' | 'not-me' | 'forget';

export interface CheckoutFormProps {
  storeId: string;
  storeSlug: string;
  minOrderValue: number;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  paymentConfig: PublicCheckoutPaymentConfig;
  initialStep?: CheckoutStep;
  initialModality?: 'DELIVERY' | 'PICKUP';
  initialCouponCode?: string;
  deliveryZones?: PublicDeliveryZoneDto[];
  /** Como a loja cobra a entrega. Ausente = por região. */
  deliveryFeeMode?: PublicDeliveryFeeMode;
  /** Entrega, retirada e bairro já vêm da sacola: aqui só aparece o resumo da escolha. */
  cartFulfillment?: { pickupAddress: string | null; pickupMapHref: string | null } | null;
  /** Tudo em uma página, em vez de quatro etapas. Usa também `cartFulfillment`. */
  onePage?: CartFulfillmentOptions | null;
  /** Este aparelho tem dados salvos: espera o reconhecimento antes de mostrar os campos. */
  expectsDeviceRecognition?: boolean;
  storeName?: string;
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

const STEPS: Array<{ id: CheckoutStep; label: string; shortLabel: string }> = [
  { id: 'identification', label: 'Identificação', shortLabel: 'Você' },
  { id: 'fulfillment', label: 'Recebimento', shortLabel: 'Receber' },
  { id: 'payment', label: 'Pagamento', shortLabel: 'Pagar' },
  { id: 'review', label: 'Revisão', shortLabel: 'Revisar' },
];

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

function formatDeliveryFee(quote: CheckoutQuoteDto) {
  const { fee } = chargedDeliveryFee(quote);
  return fee === 0 ? 'Entrega grátis' : `Taxa de ${formatCurrency(fee)}`;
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
  cartFulfillment = null,
  onePage = null,
  expectsDeviceRecognition = false,
  storeName = '',
  storeCity = '',
  storeState = '',
  initialStep = 'identification',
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
  const cartHref = useStorefrontCartHref(storeSlug);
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
  const [step, setStepState] = useState<CheckoutStep>(initialStep);
  // O cliente tocou em "Trocar" (ou veio sem bairro): mostra de novo as opções.
  const [changingFulfillment, setChangingFulfillment] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [orderConfirmed, setOrderConfirmed] = useState<{
    orderNumber: number;
    token: string;
    onlinePaymentState: 'READY' | 'PENDING' | null;
    firstName: string | null;
  } | null>(null);
  const successNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  // Só na página única: os dados salvos neste aparelho entram sem abrir a janela.
  const [recognizedByDevice, setRecognizedByDevice] = useState(false);
  const [recognitionSettled, setRecognitionSettled] = useState(
    !onePage || !expectsDeviceRecognition || Boolean(initialAuthenticatedCustomer),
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
  const telemetryStepRef = useRef<CheckoutStep>(initialStep);
  const lastReportedStepRef = useRef<CheckoutStep | null>(null);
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
      // Visitante decide salvar os dados (LGPD); conta autenticada já guarda o endereço.
      saveCustomerData: Boolean(initialAuthenticatedCustomer),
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
  const {
    control,
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    clearErrors,
    trigger,
    getValues,
    formState: { errors },
    reset,
  } = form;

  const [
    identityMode,
    modality,
    deliveryZoneId,
    deliveryPostalCode,
    savedAddressReference,
    saveCustomerData,
    paymentMethod,
    cashWithoutChange,
    couponCode,
    changeForText,
  ] = useWatch({
    control,
    name: [
      'identityMode',
      'modality',
      'deliveryZoneId',
      'deliveryPostalCode',
      'savedAddressReference',
      'saveCustomerData',
      'paymentMethod',
      'cashWithoutChange',
      'couponCode',
      'changeFor',
    ],
  });
  const normalizedPostalCode = deliveryPostalCode.replace(/\D/g, '');
  const quotePostalCode = normalizedPostalCode.length === 8 ? normalizedPostalCode : '';
  // Na página única o total não some enquanto o cliente digita o CEP.
  const postalCodeBlocksQuote =
    !onePage && normalizedPostalCode.length > 0 && normalizedPostalCode.length !== 8;
  // Sem seletor de região (taxa fixa ou por km), o erro de cobertura vai para o CEP.
  const deliveryErrorField = deliveryFeeMode === 'ZONES' ? 'deliveryZoneId' : 'deliveryPostalCode';
  const onlinePixSelected = onlinePayment && paymentMethod === 'PIX';
  const quoteInput = useMemo<CheckoutQuoteInput | null>(() => {
    if (activeStoreId !== storeId || items.length === 0) return null;
    if (modality === 'DELIVERY' && !savedAddressReference) {
      if (deliveryFeeMode === 'ZONES' && !deliveryZoneId) return null;
      // Por km, sem CEP completo não há distância para calcular.
      if (deliveryFeeMode === 'DISTANCE' && !quotePostalCode) return null;
    }
    if (modality === 'DELIVERY' && postalCodeBlocksQuote) return null;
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
    postalCodeBlocksQuote,
    quotePostalCode,
    savedAddressReference,
    storeId,
  ]);
  const {
    quote,
    isCurrent: quoteIsCurrent,
    error: quoteError,
    isLoading: quoteLoading,
    lastUpdatedAt,
    refetch: refetchQuote,
  } = useCheckoutQuote({ storeSlug, input: quoteInput });
  const effectiveQuote = acceptedChangedQuote ?? quote;
  const couponQuoteIssue =
    effectiveQuote?.issues.find((issue) => issue.code === 'COUPON_INVALID') ?? null;
  const couponCorrectionMessage = couponReviewError ?? couponQuoteIssue?.message ?? null;
  const selectedDeliveryZone = deliveryZones.find((zone) => zone.id === deliveryZoneId);
  const showFulfillmentSummary =
    cartFulfillment !== null &&
    !changingFulfillment &&
    (modality === 'PICKUP' ||
      deliveryFeeMode !== 'ZONES' ||
      Boolean(selectedDeliveryZone) ||
      Boolean(confirmedSavedAddress && !confirmedSavedAddress.requiresDeliveryZoneSelection));
  const isOnePage = onePage !== null;
  const hasAuthenticatedCustomer = Boolean(initialAuthenticatedCustomer);
  const bagZone = deliveryZones.find((zone) => zone.id === bagZoneId) ?? null;
  // O bairro escolhido na sacola não é o do endereço salvo: o cliente decide antes de enviar.
  const savedAddressConflict = Boolean(
    onePage &&
    modality === 'DELIVERY' &&
    confirmedSavedAddress &&
    !savedAddressAccepted &&
    bagZone &&
    quote?.deliveryZoneId &&
    quote.deliveryZoneId !== bagZone.id,
  );
  const draftZoneId =
    deliveryZoneId ||
    (onePage && confirmedSavedAddress
      ? (!savedAddressConflict && quote?.deliveryZoneId) || bagZoneId
      : null);
  const reviewValues = step === 'review' ? getValues() : null;
  const reviewCashChange = describeCashChange(
    changeForText,
    effectiveQuote?.total ?? null,
    cashWithoutChange,
  );
  const reviewEstimate = formatEstimateRange(
    effectiveQuote?.estimatedMinMinutes,
    effectiveQuote?.estimatedMaxMinutes,
  );

  useEffect(() => {
    setStore(storeId, storeSlug);
    return subscribeToCartStorage(storeId, storeSlug);
  }, [setStore, storeId, storeSlug]);

  useEffect(() => {
    if (!focusRequest) return;
    const frame = requestAnimationFrame(() => {
      // Na página única, bairro e troco são botões, não campos do formulário.
      const target = isOnePage
        ? document.querySelector<HTMLElement>(
            focusRequest.field === 'deliveryZoneId'
              ? '[data-cart-place], #deliveryPostalCode'
              : focusRequest.field === 'changeFor'
                ? '#changeFor, [data-change-options] button'
                : `[name="${focusRequest.field}"]`,
          )
        : null;
      if (target) target.focus();
      else setFocus(focusRequest.field);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRequest, isOnePage, setFocus, step]);

  // O aviso de preço novo fica acima do botão fixo: leva o cliente até ele.
  useEffect(() => {
    if (!isOnePage || !changedQuote) return;
    document.querySelector<HTMLElement>('[data-quote-changed]')?.focus();
  }, [changedQuote, isOnePage]);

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
    if (step !== 'identification') return;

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
      if (!body?.recognized || (isOnePage && hasAuthenticatedCustomer)) {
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
      if (isOnePage) {
        setRecognizedByDevice(true);
        void applyDeviceRecognition(body);
        return;
      }
      setRecognitionDialogOpen(true);
    });

    return () => {
      active = false;
    };
  }, [
    automaticRecognitionBootstrap,
    automaticRecognitionManaged,
    hasAuthenticatedCustomer,
    isOnePage,
    recognitionEndpoint,
    step,
    storeId,
    storeSlug,
  ]);

  useEffect(() => {
    telemetryStepRef.current = step;
    if (activeStoreId !== storeId || items.length === 0) return;
    if (!telemetryStartedRef.current) {
      telemetryStartedRef.current = true;
      reportCheckoutEvent(storeSlug, { event: 'checkout_started', step });
    }
    if (lastReportedStepRef.current !== step) {
      lastReportedStepRef.current = step;
      reportCheckoutEvent(storeSlug, { event: 'checkout_step_viewed', step });
    }
  }, [activeStoreId, items.length, step, storeId, storeSlug]);

  useEffect(() => {
    const reportAbandonment = (reason: 'navigation' | 'page_hidden') => {
      if (completedRef.current || !telemetryStartedRef.current || telemetryAbandonedRef.current) {
        return;
      }
      telemetryAbandonedRef.current = true;
      reportCheckoutAbandonment(storeSlug, telemetryStepRef.current, reason);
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

  useEffect(() => {
    if (!orderConfirmed) return;
    successNavTimerRef.current = setTimeout(() => {
      navigate(`/${storeSlug}/order/${orderConfirmed.token}`);
    }, 1400);
    return () => {
      if (successNavTimerRef.current) clearTimeout(successNavTimerRef.current);
    };
  }, [navigate, orderConfirmed, storeSlug]);

  useEffect(() => {
    if (activeStoreId !== storeId || restoredRef.current) return;
    restoredRef.current = true;
    const draft = readCheckoutDraft(getSessionStorage(), storeId);
    if (!draft) {
      if (!initialCouponCode && cartCouponCode) {
        setValue('couponCode', cartCouponCode);
      }
      return;
    }
    reset((current) => ({
      ...current,
      // Com a escolha na sacola, ela vale mais que um endereço antigo do checkout.
      modality:
        initialModality && !cartFulfillment
          ? defaultModality
          : draft.modality === 'DELIVERY' && canDeliver
            ? 'DELIVERY'
            : draft.modality === 'PICKUP' && pickupEnabled
              ? 'PICKUP'
              : defaultModality,
      paymentMethod: availablePaymentMethods.includes(draft.paymentMethod)
        ? draft.paymentMethod
        : defaultPayment,
      deliveryZoneId:
        draft.deliveryZoneId && deliveryZones.some((zone) => zone.id === draft.deliveryZoneId)
          ? draft.deliveryZoneId
          : '',
      couponCode: initialCouponCode || cartCouponCode || '',
    }));
  }, [
    activeStoreId,
    availablePaymentMethods,
    canDeliver,
    cartCouponCode,
    cartFulfillment,
    defaultModality,
    defaultPayment,
    deliveryZones,
    initialCouponCode,
    initialModality,
    onlinePayment,
    pickupEnabled,
    reset,
    setValue,
    storeId,
  ]);

  useEffect(() => {
    if (!restoredRef.current || completedRef.current) return;
    const timer = window.setTimeout(() => {
      writeCheckoutDraft(getSessionStorage(), storeId, {
        step,
        modality,
        deliveryZoneId: draftZoneId || undefined,
        paymentMethod,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [draftZoneId, modality, paymentMethod, step, storeId]);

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

  function setStep(nextStep: CheckoutStep) {
    // Na página única não há etapas: o foco leva até o campo.
    if (onePage) return;
    setStepState(nextStep);
    setChangingFulfillment(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const query = new URLSearchParams({ step: nextStep, modality });
    const normalizedCoupon = couponCode.trim().toUpperCase();
    if (normalizedCoupon) query.set('coupon', normalizedCoupon);
    window.history.replaceState(
      window.history.state,
      '',
      `/${storeSlug}/checkout?${query.toString()}`,
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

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
            : onePage
              ? 'Não encontramos um endereço salvo com esse nome e WhatsApp. É só preencher abaixo.'
              : null,
        );
        setStep('fulfillment');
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
      setStep('fulfillment');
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
      } else if (onePage && !getValues('deliveryZoneId') && bagZoneId) {
        setValue('deliveryZoneId', bagZoneId, { shouldDirty: true });
      }
      clearErrors();
      setRecognitionDialogOpen(false);
      setStep('fulfillment');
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
    if (onePage && bagZoneId && !getValues('deliveryZoneId')) {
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
      setStep('fulfillment');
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
      setStep('identification');
    }
  }

  async function forgetRecognizedCustomer() {
    await rejectRecognizedCustomer('forget');
  }

  function handleRecognitionDialogOpenChange(open: boolean) {
    setRecognitionDialogOpen(open);
    // Fechou sem escolher: mantém o endereço novo, agora com a leitura refeita.
    if (!open && reopeningSavedAddressesRef.current) void continueWithNewAddress(false);
  }

  async function goForward() {
    if (step === 'identification' && recognizedCustomer) {
      if (identityMode === 'VISITOR') {
        setRecognitionDialogOpen(true);
      } else {
        setStep('fulfillment');
      }
      return;
    }
    const fieldsByStep: Record<Exclude<CheckoutStep, 'review'>, FieldPath<CheckoutFormValues>[]> = {
      identification: ['customerPhone', 'customerName'],
      fulfillment: ['modality'],
      payment: [
        'paymentMethod',
        'cashWithoutChange',
        'changeFor',
        ...(onlinePixSelected ? (['payerEmail'] as FieldPath<CheckoutFormValues>[]) : []),
      ],
    };
    if (step === 'review') return;
    const baseFields =
      step === 'fulfillment' && modality === 'DELIVERY'
        ? ([
            'modality',
            'deliveryZoneId',
            // CEP vazio é cobrado junto com o endereço, logo abaixo; aqui só o formato.
            ...(getValues('deliveryPostalCode') ? ['deliveryPostalCode'] : []),
            'savedAddressReference',
          ] as FieldPath<CheckoutFormValues>[])
        : fieldsByStep[step];
    const valid = await trigger(baseFields, { shouldFocus: true });
    if (!valid) return;
    if (step === 'payment' && paymentMethod === 'CASH' && !cashWithoutChange) {
      // O total já é conhecido aqui: avisa agora, não só ao confirmar o pedido.
      const message = changeForError(getValues('changeFor'), effectiveQuote?.total ?? null);
      if (message) {
        setError('changeFor', { message });
        setFocusRequest({ field: 'changeFor' });
        return;
      }
    }
    if (
      step === 'payment' &&
      onlinePixSelected &&
      onlineSandbox &&
      effectiveQuote?.total !== MERCADO_PAGO_SANDBOX_PIX_AMOUNT_CENTS
    ) {
      setError('paymentMethod', { message: MERCADO_PAGO_SANDBOX_PIX_AMOUNT_MESSAGE });
      setFocusRequest({ field: 'paymentMethod' });
      return;
    }
    if (step === 'identification') {
      await requestRecognition();
      return;
    }
    if (step === 'fulfillment' && modality === 'DELIVERY') {
      let latestQuote = quote;
      const isQuoteFresh = lastUpdatedAt && Date.now() - lastUpdatedAt < 5000;
      const hasCoverageIssue = quote?.issues.some(
        (issue) => issue.code === 'OUTSIDE_DELIVERY_AREA',
      );

      if (!isQuoteFresh || hasCoverageIssue || !quoteResolvesDelivery(quote)) {
        latestQuote = await refetchQuote();
      }

      if (!latestQuote) {
        setError(deliveryErrorField, {
          message:
            quoteError?.message ??
            'Não foi possível atualizar os valores da entrega agora. Aguarde um instante e tente novamente.',
        });
        return;
      }
      const coverageIssue = latestQuote.issues.find((issue) =>
        DELIVERY_BLOCKING_ISSUES.has(issue.code),
      );
      if (coverageIssue || !quoteResolvesDelivery(latestQuote)) {
        setError(deliveryErrorField, {
          message:
            coverageIssue?.message ??
            (deliveryFeeMode === 'ZONES'
              ? 'Não conseguimos confirmar a entrega para essa região. Escolha outra região ou fale com a loja.'
              : 'Não conseguimos confirmar a entrega para este CEP. Confira o CEP ou fale com a loja.'),
        });
        return;
      }
      clearErrors(['deliveryZoneId', 'deliveryPostalCode']);
      if (savedAddressReference) {
        const index = STEPS.findIndex((candidate) => candidate.id === step);
        setStep(STEPS[index + 1].id);
        return;
      }
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const addressValid = await trigger(
        [
          'address.street',
          'address.number',
          'address.neighborhood',
          'address.complement',
          'address.reference',
          'deliveryPostalCode',
          'addressLabel',
          'setAddressAsDefault',
        ],
        { shouldFocus: true },
      );
      if (!addressValid) return;
    }
    const index = STEPS.findIndex((candidate) => candidate.id === step);
    setStep(STEPS[index + 1].id);
  }

  const handleValidSubmit: SubmitHandler<CheckoutFormValues> = (validValues) => {
    setSubmitError(null);
    setChangedQuote(null);
    if (savedAddressConflict) {
      document.querySelector<HTMLElement>('[data-address-conflict] button')?.focus();
      return;
    }
    const coverageIssue = onePage
      ? effectiveQuote?.issues.find((issue) => DELIVERY_BLOCKING_ISSUES.has(issue.code))
      : undefined;
    if (coverageIssue && !validValues.savedAddressReference) {
      setError('deliveryPostalCode', { message: coverageIssue.message });
      setFocusRequest({ field: 'deliveryPostalCode' });
      return;
    }
    if (
      !effectiveQuote ||
      !effectiveQuote.canCheckout ||
      (onePage && !acceptedChangedQuote && !quoteIsCurrent)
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
      setStep('payment');
      setFocusRequest({ field: 'paymentMethod' });
      return;
    }
    if (validValues.paymentMethod === 'CASH' && !validValues.cashWithoutChange) {
      // O total pode ter mudado depois do passo de pagamento (cupom, fidelidade).
      const message = changeForError(validValues.changeFor, effectiveQuote.total);
      if (message) {
        setError('changeFor', { message });
        setStep('payment');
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
        const result = await createOrderAction(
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
            const field = onePage ? 'deliveryPostalCode' : 'deliveryZoneId';
            if (onePage && validValues.savedAddressReference) setSubmitError(result.error.message);
            else setError(field, { message: result.error.message });
            if (onePage) setFocusRequest({ field });
            setStep('fulfillment');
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
            setStep('payment');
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
            setStep('payment');
            setFocusRequest({ field: payerEmailIssue ? 'payerEmail' : 'paymentMethod' });
            return;
          }
          setSubmitError(result.error.message);
          return;
        }

        completedRef.current = true;
        recognitionSessionActiveRef.current = false;
        if (!result.data.onlinePayment) {
          reportCheckoutEvent(storeSlug, { event: 'checkout_completed', step: 'review' });
        } else if (result.data.onlinePaymentState === 'READY') {
          reportCheckoutConversionEvent(storeSlug, result.data.publicToken, 'checkout_completed');
          reportCheckoutConversionEvent(storeSlug, result.data.publicToken, 'pix_created');
        }
        idempotencyRef.current = null;
        clearCheckoutIdempotency(storage, storageKey);
        clearCheckoutDraft(storage, storeId);
        if (cartFulfillment) {
          writeLastFulfillment(storeId, {
            modality: validValues.modality,
            deliveryZoneId: validValues.deliveryZoneId || draftZoneId || null,
          });
        }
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
        setOrderConfirmed({
          orderNumber: result.data.orderNumber,
          token: result.data.publicToken,
          onlinePaymentState: result.data.onlinePaymentState,
          firstName: validValues.customerName.trim().split(/\s+/)[0]?.slice(0, 30) || null,
        });
      } catch {
        setSubmitError('Não foi possível enviar seu pedido agora. Seus dados foram preservados.');
      }
    });
  };

  const handleInvalidSubmit: SubmitErrorHandler<CheckoutFormValues> = (invalidFields) => {
    let targetStep: CheckoutStep = 'review';
    let targetField: FieldPath<CheckoutFormValues> = 'notes';
    if (identityMode === 'VISITOR' && (invalidFields.customerName || invalidFields.customerPhone)) {
      targetStep = 'identification';
      targetField = invalidFields.customerName ? 'customerName' : 'customerPhone';
    } else if (
      invalidFields.modality ||
      invalidFields.deliveryZoneId ||
      invalidFields.deliveryPostalCode ||
      invalidFields.savedAddressReference ||
      invalidFields.address
    ) {
      targetStep = 'fulfillment';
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
      targetStep = 'payment';
      targetField = invalidFields.payerEmail
        ? 'payerEmail'
        : invalidFields.changeFor
          ? 'changeFor'
          : 'paymentMethod';
    } else if (invalidFields.saveCustomerData || invalidFields.setAddressAsDefault) {
      targetStep = 'review';
      targetField = invalidFields.setAddressAsDefault ? 'setAddressAsDefault' : 'saveCustomerData';
    } else if (invalidFields.notes) {
      targetField = 'notes';
    }
    setFocusRequest({ field: targetField });
    setStep(targetStep);
  };

  /** Ao corrigir o troco, o aviso antigo some na hora (antes ficava até confirmar de novo). */
  function clearChangeForErrors() {
    clearErrors('changeFor');
    setSubmitError((current) => (current && /troco/iu.test(current) ? null : current));
  }

  function orderForSomeoneElse() {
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
    setValue('identityMode', 'VISITOR', { shouldDirty: true });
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
    event.preventDefault();

    // A confirmação do pedido exige um gesto explícito no CTA da revisão.
    // Em etapas anteriores, Enter continua avançando e validando normalmente.
    if (!onePage && step !== 'review') {
      void goForward();
    }
  }

  function confirmOrder() {
    if ((!onePage && step !== 'review') || isPending || submitLockRef.current) return;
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

  if (items.length === 0 && !orderConfirmed) {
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

  const currentStepIndex = STEPS.findIndex((candidate) => candidate.id === step);
  const awaitingFee =
    cartFulfillment !== null &&
    modality === 'DELIVERY' &&
    quoteInput !== null &&
    !effectiveQuote &&
    !quoteError;
  const deliveryHint = awaitingFee
    ? 'Confirmando a taxa de entrega…'
    : modality === 'DELIVERY'
      ? deliveryFeeMode === 'ZONES'
        ? 'A entrega entra no total quando você escolher a região.'
        : 'A entrega entra no total quando você informar o CEP.'
      : null;
  const totalSuffix = effectiveQuote ? ` \u00b7 ${formatCurrency(effectiveQuote.total)}` : '';
  const nextLabel =
    step === 'identification'
      ? `Continuar${totalSuffix}`
      : step === 'fulfillment'
        ? `Continuar para pagamento${totalSuffix}`
        : `Revisar pedido${totalSuffix}`;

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

      {orderConfirmed && (
        <div
          className="checkout-success-overlay"
          role="status"
          aria-live="assertive"
          aria-atomic="true"
        >
          <svg className="checkout-success-check" viewBox="0 0 36 36" aria-hidden="true">
            <circle className="check-circle" cx="18" cy="18" r="16" />
            <polyline className="check-mark" points="11,18 16,23 25,13" />
          </svg>
          <p className="checkout-success-title">
            {orderConfirmed.onlinePaymentState === 'READY'
              ? `Pix do pedido #${orderConfirmed.orderNumber} gerado!`
              : orderConfirmed.onlinePaymentState === 'PENDING'
                ? `Pedido #${orderConfirmed.orderNumber} criado. Gerando o Pix…`
                : orderConfirmed.firstName
                  ? `Valeu, ${orderConfirmed.firstName}! Pedido #${orderConfirmed.orderNumber} enviado.`
                  : `Pedido #${orderConfirmed.orderNumber} enviado!`}
          </p>
          {orderConfirmed.onlinePaymentState === null && (
            <p className="checkout-success-subtitle">
              {storeName ? `${storeName} já recebeu seu pedido.` : 'A loja já recebeu seu pedido.'}
            </p>
          )}
        </div>
      )}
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

  if (onePage) {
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
          options={onePage}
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
            effectiveQuote?.issues.find((issue) => issue.code === 'SCHEDULE_UNAVAILABLE')
              ?.message ?? null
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
          submitting={isPending}
          onSubmit={confirmOrder}
        />
        {overlays}
      </form>
    );
  }

  return (
    <form className="storefront-checkout-form" onSubmit={handleFormSubmit} noValidate>
      {onlinePixMethod ? <MercadoPagoDeviceScript publicKey={onlinePixMethod.publicKey} /> : null}
      <nav aria-label="Etapas do checkout" className="storefront-checkout-progress">
        <ol className="grid grid-cols-4 gap-2">
          {STEPS.map((candidate, index) => {
            const complete = index < currentStepIndex;
            const active = candidate.id === step;
            return (
              <li key={candidate.id} className="min-w-0">
                <button
                  type="button"
                  disabled={index > currentStepIndex}
                  onClick={() => index <= currentStepIndex && setStep(candidate.id)}
                  aria-current={active ? 'step' : undefined}
                  className="focus-visible:ring-pimenta group min-h-11 w-full rounded-lg text-left focus-visible:ring-2 focus-visible:outline-none disabled:cursor-default"
                >
                  <span
                    className={cn(
                      'flex h-1.5 rounded-full',
                      active || complete ? 'storefront-primary-bg' : 'bg-tinta/10',
                    )}
                  />
                  <span
                    className={cn(
                      'mt-2 flex items-center gap-1 truncate text-xs font-semibold sm:text-sm',
                      active
                        ? 'text-tinta'
                        : complete
                          ? 'storefront-action-text'
                          : 'text-text-muted',
                    )}
                  >
                    {complete && (
                      <Check className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                    )}
                    <span className="sm:hidden">{candidate.shortLabel}</span>
                    <span className="hidden sm:inline">{candidate.label}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-8">
        <div className="min-w-0">
          {(step === 'identification' || step === 'fulfillment') && (
            <CheckoutOrderPeek
              items={items}
              quote={effectiveQuote}
              hint={deliveryHint}
              awaitingFee={awaitingFee}
            />
          )}
          <OfferEligibilityNotices notices={effectiveQuote?.offerNotices} storeSlug={storeSlug} />
          {step === 'identification' && (
            <section aria-labelledby="identification-title" className="space-y-6">
              <header className="flex items-start gap-3">
                <div>
                  <h1
                    id="identification-title"
                    className="font-display text-tinta text-xl font-bold"
                  >
                    Vamos identificar você
                  </h1>
                  <p className="text-text-muted mt-1 text-sm">
                    A loja usa seu celular para avisar sobre o pedido. Se você já pediu aqui,
                    recuperamos seus endereços.
                  </p>
                </div>
              </header>

              {identityMode === 'AUTHENTICATED' && initialAuthenticatedCustomer ? (
                <div className="border-tinta/15 bg-papel rounded-2xl border p-4">
                  <p className="text-text-muted text-sm">Conta confirmada</p>
                  <p className="text-tinta mt-1 font-bold">{initialAuthenticatedCustomer.name}</p>
                  <p className="text-text-muted mt-0.5 text-sm">
                    {initialAuthenticatedCustomer.phone}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    className="mt-3"
                    onClick={orderForSomeoneElse}
                  >
                    Pedir para outra pessoa
                  </Button>
                </div>
              ) : recognizedCustomer ? (
                <div className="border-tinta/15 bg-papel rounded-2xl border p-4">
                  <p className="text-text-muted text-sm">Reconhecimento neste aparelho</p>
                  <p className="text-tinta mt-1 font-bold">{recognizedCustomer.maskedName}</p>
                  <p className="text-text-muted mt-0.5 text-sm">{recognizedCustomer.maskedPhone}</p>
                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    <Button
                      ref={recognitionTriggerRef}
                      type="button"
                      className="storefront-primary-action min-h-11"
                      onClick={() => setRecognitionDialogOpen(true)}
                    >
                      Continuar como {recognizedCustomer.maskedName}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="text-text-muted hover:text-tinta min-h-11"
                      disabled={recognitionAction !== null}
                      onClick={() => void forgetRecognizedCustomer()}
                    >
                      {recognitionAction === 'forget' ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : null}
                      Esquecer neste aparelho
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label htmlFor="customerPhone" className="text-tinta text-sm font-semibold">
                      Celular
                    </label>
                    <Input
                      id="customerPhone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      autoFocus
                      maxLength={15}
                      placeholder="(11) 99999-9999"
                      className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1 min-h-11"
                      aria-invalid={Boolean(errors.customerPhone)}
                      aria-describedby={errors.customerPhone ? 'customerPhone-error' : undefined}
                      {...register('customerPhone', {
                        onChange: (event) =>
                          setValue('customerPhone', formatPhoneInput(event.target.value), {
                            shouldDirty: true,
                          }),
                      })}
                    />
                    <FieldError id="customerPhone-error" message={errors.customerPhone?.message} />
                  </div>
                  <div>
                    <label htmlFor="customerName" className="text-tinta text-sm font-semibold">
                      Nome
                    </label>
                    <Input
                      id="customerName"
                      autoComplete="name"
                      className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1 min-h-11"
                      aria-invalid={Boolean(errors.customerName)}
                      aria-describedby={errors.customerName ? 'customerName-error' : undefined}
                      {...register('customerName')}
                    />
                    <FieldError id="customerName-error" message={errors.customerName?.message} />
                  </div>
                  <p className="sr-only" aria-live="polite">
                    {recognitionPending
                      ? 'Verificando dados salvos.'
                      : (recognitionNotice ?? recognitionError ?? '')}
                  </p>
                  {recognitionNotice ? (
                    <p className="border-info/20 bg-info-light text-tinta rounded-xl border p-3 text-sm">
                      {recognitionNotice}
                    </p>
                  ) : null}
                </div>
              )}
            </section>
          )}

          {step === 'fulfillment' && (
            <section aria-labelledby="fulfillment-title" className="space-y-6">
              <header className="flex items-start gap-3">
                <div>
                  <h1 id="fulfillment-title" className="font-display text-tinta text-xl font-bold">
                    {!showFulfillmentSummary
                      ? 'Como quer receber?'
                      : modality === 'PICKUP'
                        ? 'Retirada na loja'
                        : 'Entrega'}
                  </h1>
                  <p className="text-text-muted mt-1 text-sm">
                    {showFulfillmentSummary
                      ? modality === 'PICKUP'
                        ? 'Você busca na loja. Este pedido não será entregue.'
                        : confirmedSavedAddress
                          ? 'Confira para onde vai o pedido.'
                          : 'Falta só o endereço completo, com o CEP.'
                      : deliveryFeeMode === 'ZONES'
                        ? 'Para entrega, escolha uma das regiões atendidas pela loja.'
                        : 'Para entrega, informe o endereço com o CEP.'}
                  </p>
                </div>
              </header>

              {showFulfillmentSummary && cartFulfillment ? (
                <CheckoutFulfillmentSummary
                  title={
                    modality === 'PICKUP'
                      ? (cartFulfillment.pickupAddress ?? 'Retirada na loja')
                      : deliveryFeeMode !== 'ZONES'
                        ? 'No seu endereço'
                        : (!savedAddressReference && selectedDeliveryZone?.name) ||
                          quote?.deliveryZoneName ||
                          'No seu endereço'
                  }
                  details={
                    modality === 'PICKUP'
                      ? 'Sem taxa'
                      : quote && quoteResolvesDelivery(quote)
                        ? formatDeliveryFee(quote)
                        : deliveryFeeMode === 'DISTANCE'
                          ? 'A taxa sai pelo CEP'
                          : awaitingFee
                            ? 'Confirmando a taxa…'
                            : null
                  }
                  mapHref={modality === 'PICKUP' ? cartFulfillment.pickupMapHref : null}
                  onChange={
                    (canDeliver && pickupEnabled) ||
                    (deliveryFeeMode === 'ZONES' && deliveryZones.length > 1)
                      ? () => setChangingFulfillment(true)
                      : null
                  }
                />
              ) : (
                <div
                  className="grid grid-cols-2 gap-3"
                  role="group"
                  aria-label="Modalidade de recebimento"
                  aria-describedby={errors.modality ? 'modality-error' : undefined}
                >
                  {canDeliver && (
                    <button
                      type="button"
                      onClick={() => {
                        setChangingFulfillment(true);
                        setValue('modality', 'DELIVERY', { shouldDirty: true });
                        clearErrors('modality');
                      }}
                      aria-pressed={modality === 'DELIVERY'}
                      className={cn(
                        'focus-visible:ring-pimenta flex min-h-14 items-center gap-3 rounded-xl border px-4 text-left text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none',
                        modality === 'DELIVERY'
                          ? 'storefront-selection-control storefront-selection-row text-tinta'
                          : 'border-tinta/15 text-text-muted',
                      )}
                    >
                      <Bike className="h-5 w-5" aria-hidden="true" />
                      Entrega
                    </button>
                  )}
                  {pickupEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setChangingFulfillment(true);
                        setValue('modality', 'PICKUP', { shouldDirty: true });
                        clearErrors('modality');
                      }}
                      aria-pressed={modality === 'PICKUP'}
                      className={cn(
                        'focus-visible:ring-pimenta flex min-h-14 items-center gap-3 rounded-xl border px-4 text-left text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none',
                        modality === 'PICKUP'
                          ? 'storefront-selection-control storefront-selection-row text-tinta'
                          : 'border-tinta/15 text-text-muted',
                      )}
                    >
                      <Store className="h-5 w-5" aria-hidden="true" />
                      Retirada
                    </button>
                  )}
                </div>
              )}
              <FieldError id="modality-error" message={errors.modality?.message} />

              {schedulingAvailable && scheduling && (
                <ScheduledSlotPicker
                  scheduling={scheduling}
                  required={schedulingRequired}
                  value={scheduledFor}
                  onChange={setScheduledFor}
                />
              )}
              {quote?.issues.some((issue) => issue.code === 'SCHEDULE_UNAVAILABLE') && (
                <p className="text-error text-sm font-semibold" role="alert">
                  {quote.issues.find((issue) => issue.code === 'SCHEDULE_UNAVAILABLE')?.message}
                </p>
              )}

              {modality === 'DELIVERY' && (
                <div className="space-y-4">
                  {recognitionNotice ? (
                    <p className="border-info/20 bg-info-light text-tinta rounded-xl border p-3 text-sm">
                      {recognitionNotice}
                    </p>
                  ) : null}

                  {confirmedSavedAddress ? (
                    <div className="border-tinta/15 bg-papel rounded-xl border p-4">
                      <div className="flex items-start gap-3">
                        <MapPin
                          className="storefront-action-text mt-0.5 h-5 w-5 shrink-0"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-tinta text-sm font-bold">
                            {confirmedSavedAddress.label}
                          </p>
                          <p className="text-text-muted mt-1 text-sm text-pretty">
                            {confirmedSavedAddress.maskedAddress}
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        className="storefront-link mt-2 w-full"
                        onClick={() => void continueWithNewAddress()}
                      >
                        Usar outro endereço
                      </Button>
                    </div>
                  ) : null}

                  {showFulfillmentSummary && deliveryFeeMode === 'ZONES' ? (
                    <FieldError
                      id="deliveryZoneId-error"
                      message={errors.deliveryZoneId?.message}
                    />
                  ) : null}

                  {!showFulfillmentSummary &&
                    deliveryFeeMode === 'ZONES' &&
                    (!confirmedSavedAddress ||
                      confirmedSavedAddress.requiresDeliveryZoneSelection) && (
                      <div>
                        <label
                          htmlFor="deliveryZoneId"
                          className="text-tinta text-sm font-semibold"
                        >
                          Bairro ou região atendida
                        </label>
                        <select
                          id="deliveryZoneId"
                          className="border-tinta/15 bg-papel text-tinta focus-visible:ring-pimenta mt-1 min-h-11 w-full rounded-xl border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
                          aria-invalid={Boolean(errors.deliveryZoneId)}
                          aria-describedby={
                            errors.deliveryZoneId
                              ? 'deliveryZoneId-help deliveryZoneId-error'
                              : 'deliveryZoneId-help'
                          }
                          {...register('deliveryZoneId', {
                            onChange: () => {
                              setChangingFulfillment(true);
                              clearErrors('deliveryZoneId');
                            },
                          })}
                        >
                          <option value="">Selecione uma região</option>
                          {deliveryZones.map((zone) => (
                            <option key={zone.id} value={zone.id}>
                              {zone.name} · {formatCurrency(zone.fee)}
                            </option>
                          ))}
                        </select>
                        <p id="deliveryZoneId-help" className="text-text-muted mt-1 text-sm">
                          A taxa de entrega aparece ao lado de cada região.
                        </p>
                        <FieldError
                          id="deliveryZoneId-error"
                          message={errors.deliveryZoneId?.message}
                        />
                      </div>
                    )}

                  {quoteLoading &&
                  quoteInput &&
                  (!showFulfillmentSummary || deliveryFeeMode === 'DISTANCE') ? (
                    <p className="text-text-muted flex items-center gap-2 text-sm" role="status">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      {deliveryFeeMode === 'DISTANCE'
                        ? 'Calculando a distância…'
                        : 'Confirmando a região…'}
                    </p>
                  ) : null}
                  {quote?.issues.some((issue) => DELIVERY_BLOCKING_ISSUES.has(issue.code)) &&
                  (deliveryFeeMode !== 'ZONES' ||
                    quote.issues.some((issue) => issue.code === 'OUTSIDE_DELIVERY_AREA')) ? (
                    <div className="border-error/20 bg-error-light text-tinta rounded-xl border p-3 text-sm">
                      {
                        (
                          quote.issues.find((issue) => issue.code === 'OUTSIDE_DELIVERY_AREA') ??
                          quote.issues.find((issue) => DELIVERY_BLOCKING_ISSUES.has(issue.code))
                        )?.message
                      }
                    </div>
                  ) : null}
                  {quote &&
                  quoteResolvesDelivery(quote) &&
                  (!showFulfillmentSummary || deliveryFeeMode === 'DISTANCE') ? (
                    <div className="border-success/25 bg-success-light text-tinta rounded-xl border p-3 text-sm">
                      <p className="font-semibold">
                        Entrega disponível
                        {quote.deliveryFeeMode === 'DISTANCE'
                          ? ` · ${quote.deliveryZoneName} da loja`
                          : quote.deliveryFeeMode === 'FIXED'
                            ? ''
                            : ` · ${quote.deliveryZoneName}`}
                      </p>
                      <p className="mt-1">Taxa de entrega {formatCurrency(quote.deliveryFee)}</p>
                    </div>
                  ) : null}

                  {!confirmedSavedAddress && (deliveryZoneId || deliveryFeeMode !== 'ZONES') ? (
                    <fieldset className="space-y-4 border-0 p-0">
                      <legend className="text-tinta text-base font-bold">
                        Endereço de entrega
                      </legend>
                      <div>
                        <label
                          htmlFor="deliveryPostalCode"
                          className="text-tinta text-sm font-semibold"
                        >
                          CEP
                        </label>
                        <Input
                          id="deliveryPostalCode"
                          inputMode="numeric"
                          autoComplete="postal-code"
                          placeholder="00000-000"
                          maxLength={9}
                          className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1 min-h-11"
                          aria-invalid={Boolean(errors.deliveryPostalCode)}
                          aria-describedby={
                            errors.deliveryPostalCode ? 'deliveryPostalCode-error' : undefined
                          }
                          {...register('deliveryPostalCode', {
                            onChange: (event) =>
                              setValue('deliveryPostalCode', formatPostalCode(event.target.value), {
                                shouldDirty: true,
                                shouldValidate: true,
                              }),
                          })}
                        />
                        <FieldError
                          id="deliveryPostalCode-error"
                          message={errors.deliveryPostalCode?.message}
                        />
                      </div>
                      <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
                        <div>
                          <label htmlFor="street" className="text-tinta text-sm font-semibold">
                            Rua
                          </label>
                          <Input
                            id="street"
                            autoComplete="address-line1"
                            className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1"
                            aria-invalid={Boolean(errors.address?.street)}
                            aria-describedby={errors.address?.street ? 'street-error' : undefined}
                            {...register('address.street')}
                          />
                          <FieldError id="street-error" message={errors.address?.street?.message} />
                        </div>
                        <div>
                          <label htmlFor="number" className="text-tinta text-sm font-semibold">
                            Número
                          </label>
                          <Input
                            id="number"
                            autoComplete="off"
                            className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1"
                            aria-invalid={Boolean(errors.address?.number)}
                            aria-describedby={errors.address?.number ? 'number-error' : undefined}
                            {...register('address.number')}
                          />
                          <FieldError id="number-error" message={errors.address?.number?.message} />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="neighborhood" className="text-tinta text-sm font-semibold">
                          Bairro
                          {deliveryFeeMode === 'ZONES' ? (
                            <span className="text-text-muted font-normal"> (opcional)</span>
                          ) : null}
                        </label>
                        <Input
                          id="neighborhood"
                          autoComplete="address-level3"
                          placeholder={selectedDeliveryZone?.name ?? undefined}
                          className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1"
                          aria-invalid={Boolean(errors.address?.neighborhood)}
                          aria-describedby={
                            errors.address?.neighborhood ? 'neighborhood-error' : undefined
                          }
                          {...register('address.neighborhood')}
                        />
                        <FieldError
                          id="neighborhood-error"
                          message={errors.address?.neighborhood?.message}
                        />
                      </div>
                      <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-3">
                        <div>
                          <label htmlFor="city" className="text-tinta text-sm font-semibold">
                            Cidade
                          </label>
                          <Input
                            id="city"
                            value={storeCity}
                            readOnly
                            aria-readonly="true"
                            className="border-tinta/15 bg-tinta/5 text-tinta mt-1"
                          />
                        </div>
                        <div>
                          <label htmlFor="state" className="text-tinta text-sm font-semibold">
                            UF
                          </label>
                          <Input
                            id="state"
                            value={storeState}
                            readOnly
                            aria-readonly="true"
                            className="border-tinta/15 bg-tinta/5 text-tinta mt-1 uppercase"
                          />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="complement" className="text-tinta text-sm font-semibold">
                          Complemento{' '}
                          <span className="text-text-muted font-normal">(opcional)</span>
                        </label>
                        <Input
                          id="complement"
                          autoComplete="address-line2"
                          className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1"
                          aria-invalid={Boolean(errors.address?.complement)}
                          aria-describedby={
                            errors.address?.complement ? 'complement-error' : undefined
                          }
                          {...register('address.complement')}
                        />
                        <FieldError
                          id="complement-error"
                          message={errors.address?.complement?.message}
                        />
                      </div>
                      <div>
                        <label htmlFor="reference" className="text-tinta text-sm font-semibold">
                          Referência <span className="text-text-muted font-normal">(opcional)</span>
                        </label>
                        <Input
                          id="reference"
                          className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1"
                          aria-invalid={Boolean(errors.address?.reference)}
                          aria-describedby={
                            errors.address?.reference ? 'reference-error' : undefined
                          }
                          {...register('address.reference')}
                        />
                        <FieldError
                          id="reference-error"
                          message={errors.address?.reference?.message}
                        />
                      </div>
                    </fieldset>
                  ) : null}
                </div>
              )}
            </section>
          )}

          {step === 'payment' && (
            <section aria-labelledby="payment-title" className="space-y-6">
              <header className="flex items-start gap-3">
                <div>
                  <h1 id="payment-title" className="font-display text-tinta text-xl font-bold">
                    Como prefere pagar?
                  </h1>
                  <p className="text-text-muted mt-1 text-sm">
                    {onlinePayment
                      ? 'Escolha o Pix automático ou pague no recebimento.'
                      : 'O pagamento é combinado diretamente com o estabelecimento.'}
                  </p>
                </div>
              </header>

              <div
                className="space-y-3"
                role="radiogroup"
                aria-label="Forma de pagamento"
                aria-invalid={Boolean(errors.paymentMethod)}
                aria-describedby={errors.paymentMethod ? 'paymentMethod-error' : undefined}
              >
                {paymentConfig.methods.flatMap((configuredMethod) => {
                  if (configuredMethod.method === 'CARD_IN_PERSON') return [];
                  const method =
                    configuredMethod.method === 'PIX'
                      ? {
                          value: 'PIX' as const,
                          label:
                            configuredMethod.processing === 'ONLINE' ? 'Pix automático' : 'Pix',
                          description:
                            configuredMethod.processing === 'ONLINE'
                              ? 'Confirmação automática pelo Mercado Pago'
                              : 'Use a chave exibida após confirmar',
                          Icon: QrCode,
                          iconClass: 'text-tinta bg-tinta/5',
                        }
                      : configuredMethod.method === 'CASH'
                        ? {
                            value: 'CASH' as const,
                            label: 'Dinheiro',
                            description: 'Informe se precisa de troco',
                            Icon: Banknote,
                            iconClass: 'text-tinta bg-tinta/5',
                          }
                        : {
                            value: 'CARD_ON_DELIVERY' as const,
                            label: 'Cartão no recebimento',
                            description: 'Pague na maquininha ao receber',
                            Icon: CreditCard,
                            iconClass: 'text-tinta bg-tinta/5',
                          };
                  return [
                    <label key={method.value} className="group relative block cursor-pointer">
                      <input
                        type="radio"
                        value={method.value}
                        className="peer sr-only"
                        aria-label={method.label}
                        aria-describedby={`payment-${method.value}-description`}
                        {...register('paymentMethod')}
                      />
                      <span
                        className={cn(
                          'border-tinta/15 bg-papel flex min-h-16 items-center gap-3 rounded-xl border p-3 transition-colors',
                          'peer-focus-visible:ring-pimenta peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2',
                          paymentMethod === method.value &&
                            'storefront-selection-control storefront-selection-row',
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-10 w-10 items-center justify-center rounded-xl',
                            method.iconClass,
                          )}
                        >
                          <method.Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="text-tinta block text-sm font-bold">{method.label}</span>
                          <span
                            id={`payment-${method.value}-description`}
                            className="text-text-muted mt-1 block text-sm"
                          >
                            {method.description}
                          </span>
                        </span>
                        {paymentMethod === method.value && (
                          <Check className="storefront-action-text h-5 w-5" aria-hidden="true" />
                        )}
                      </span>
                    </label>,
                  ];
                })}
              </div>
              <FieldError id="paymentMethod-error" message={errors.paymentMethod?.message} />

              {onlinePixSelected && (
                <div className="border-tinta/10 rounded-xl border p-4">
                  <label htmlFor="payerEmail" className="text-tinta text-sm font-semibold">
                    {onlineSandbox ? 'E-mail do teste Pix' : 'E-mail do comprador'}
                  </label>
                  <Input
                    id="payerEmail"
                    type="email"
                    autoComplete="email"
                    placeholder="voce@exemplo.com"
                    readOnly={onlineSandbox}
                    className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1"
                    aria-invalid={Boolean(errors.payerEmail)}
                    aria-describedby={errors.payerEmail ? 'payerEmail-error' : 'payerEmail-help'}
                    {...register('payerEmail')}
                  />
                  <p id="payerEmail-help" className="text-text-muted mt-2 text-xs">
                    {onlineSandbox
                      ? 'Endereço predefinido pelo Mercado Pago para simular a aprovação.'
                      : 'Usado apenas para gerar esta cobrança. A confirmação é automática.'}
                  </p>
                  <FieldError id="payerEmail-error" message={errors.payerEmail?.message} />
                  {onlineSandbox && (
                    <div
                      className="border-warning/40 bg-warning-light text-tinta mt-4 rounded-xl border p-3"
                      role="note"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle
                          className="text-warning mt-0.5 h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 text-sm">
                          <p className="font-semibold">Teste Pix do Mercado Pago</p>
                          <p className="mt-1">
                            O sandbox só gera o Pix quando o total do pedido é exatamente{' '}
                            <strong>R$ 50,00</strong>.
                          </p>
                          {!effectiveQuote ? (
                            <p className="mt-2">Atualizando o total do pedido…</p>
                          ) : effectiveQuote.total !== MERCADO_PAGO_SANDBOX_PIX_AMOUNT_CENTS ? (
                            <p className="mt-2">
                              Este pedido está em{' '}
                              <strong>{formatCurrency(effectiveQuote.total)}</strong>. Ajuste a
                              sacola ou escolha dinheiro ou cartão no recebimento.
                            </p>
                          ) : (
                            <p className="mt-2">
                              Total atual: <strong>{formatCurrency(effectiveQuote.total)}</strong>.
                              O pedido está pronto para o teste Pix.
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {paymentMethod === 'CASH' && (
                <fieldset className="space-y-3 border-0 p-0">
                  <legend className="text-tinta text-sm font-semibold">Precisa de troco?</legend>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Troco">
                    {(
                      [
                        { withoutChange: false, label: 'Sim, preciso' },
                        { withoutChange: true, label: 'Não preciso de troco' },
                      ] as const
                    ).map((choice) => {
                      const active = cashWithoutChange === choice.withoutChange;
                      return (
                        <button
                          key={choice.label}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setValue('cashWithoutChange', choice.withoutChange, {
                              shouldDirty: true,
                            });
                            clearChangeForErrors();
                          }}
                          className={cn(
                            'focus-visible:ring-pimenta min-h-11 rounded-xl border px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none',
                            active
                              ? 'storefront-selection-control storefront-selection-row text-tinta'
                              : 'border-tinta/15 text-text-muted',
                          )}
                        >
                          {choice.label}
                        </button>
                      );
                    })}
                  </div>
                  {!cashWithoutChange && (
                    <div>
                      <label htmlFor="changeFor" className="text-tinta text-sm font-semibold">
                        Troco para
                      </label>
                      <Input
                        id="changeFor"
                        inputMode="decimal"
                        placeholder="Ex.: 50,00"
                        className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1"
                        aria-invalid={Boolean(errors.changeFor)}
                        aria-describedby={errors.changeFor ? 'changeFor-error' : undefined}
                        {...register('changeFor', { onChange: clearChangeForErrors })}
                      />
                      <FieldError id="changeFor-error" message={errors.changeFor?.message} />
                    </div>
                  )}
                </fieldset>
              )}
              {effectiveQuote && (
                <div className="lg:hidden">
                  <QuoteSummary quote={effectiveQuote} />
                </div>
              )}
            </section>
          )}

          {step === 'review' && (
            <section aria-labelledby="review-title" className="space-y-6">
              <header className="flex items-start gap-3">
                <div>
                  <h1 id="review-title" className="font-display text-tinta text-xl font-bold">
                    Revise antes de confirmar
                  </h1>
                  <p className="text-text-muted mt-1 text-sm">
                    Se estiver tudo certo, é só enviar para a loja.
                  </p>
                </div>
              </header>

              {loyaltyChooser}

              {changedQuote && (
                <div
                  className="border-warning/40 bg-warning-light text-tinta rounded-2xl border p-4"
                  role="alert"
                >
                  <div className="flex gap-3">
                    <AlertTriangle className="text-warning h-5 w-5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-bold">O pedido mudou antes da confirmação</p>
                      <p className="mt-1 text-sm">
                        Revise todas as alterações. O pedido ainda não foi criado.
                      </p>
                    </div>
                  </div>
                  <QuoteChanges previous={quote} next={changedQuote} />
                  <Button
                    type="button"
                    className="storefront-primary-action mt-4 w-full"
                    onClick={acceptChangedQuote}
                    disabled={!changedQuote.canCheckout}
                  >
                    Aceitar os novos valores e revisar
                  </Button>
                </div>
              )}

              {couponCorrectionMessage && (
                <div
                  className="border-error/20 bg-error-light text-tinta rounded-xl border p-4 text-sm"
                  role="alert"
                >
                  <p className="font-semibold">Não foi possível usar o cupom.</p>
                  <p className="text-text-muted mt-1">{couponCorrectionMessage}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={removeCoupon}
                    >
                      Continuar sem o cupom
                    </Button>
                    <Button asChild variant="ghost" className="min-h-11">
                      <Link href={cartHref}>Trocar na sacola</Link>
                    </Button>
                  </div>
                </div>
              )}

              <div className="border-tinta/10 bg-papel divide-tinta/10 divide-y rounded-2xl border">
                <div className="flex items-start justify-between gap-4 p-4">
                  <div>
                    <p className="text-text-muted text-sm">Cliente</p>
                    <p className="text-tinta mt-1 font-semibold">
                      {identityMode === 'RECOGNIZED'
                        ? recognizedCustomer?.maskedName
                        : identityMode === 'AUTHENTICATED'
                          ? initialAuthenticatedCustomer?.name
                          : reviewValues?.customerName}
                    </p>
                    <p className="text-text-muted text-sm">
                      {identityMode === 'RECOGNIZED'
                        ? recognizedCustomer?.maskedPhone
                        : identityMode === 'AUTHENTICATED'
                          ? initialAuthenticatedCustomer?.phone
                          : reviewValues?.customerPhone}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep('identification')}
                    aria-label="Editar dados do cliente"
                    className="storefront-link focus-visible:ring-pimenta min-h-11 px-2 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
                  >
                    Editar
                  </button>
                </div>
                <div className="flex items-start justify-between gap-4 p-4">
                  <div>
                    <p className="text-text-muted text-sm">Recebimento</p>
                    <p className="text-tinta mt-1 font-semibold">
                      {modality === 'DELIVERY' ? 'Entrega' : 'Retirada no local'}
                    </p>
                    {scheduledFor && scheduling && (
                      <p className="text-tinta mt-1 text-sm font-semibold">
                        Agendado:{' '}
                        {formatScheduledSlotLabel(
                          effectiveQuote?.scheduledFor ?? scheduledFor,
                          effectiveQuote?.scheduledUntil ??
                            scheduling.slots.find((slot) => slot.startsAt === scheduledFor)
                              ?.endsAt ??
                            null,
                          scheduling.timeZone,
                        )}
                      </p>
                    )}
                    {!scheduledFor && reviewEstimate && (
                      <p className="text-tinta mt-1 text-sm" data-testid="review-estimate">
                        Previsão: {reviewEstimate} depois que a loja confirmar
                      </p>
                    )}
                    {modality === 'DELIVERY' && (
                      <p className="text-text-muted mt-1 text-sm">
                        {confirmedSavedAddress
                          ? confirmedSavedAddress.maskedAddress
                          : `${reviewValues?.address.street ?? ''}, ${reviewValues?.address.number ?? ''} · ${selectedDeliveryZone?.name ?? effectiveQuote?.deliveryZoneName ?? 'Região selecionada'}`}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep('fulfillment')}
                    aria-label="Editar forma de recebimento"
                    className="storefront-link focus-visible:ring-pimenta min-h-11 px-2 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
                  >
                    Editar
                  </button>
                </div>
                <div className="flex items-start justify-between gap-4 p-4">
                  <div>
                    <p className="text-text-muted text-sm">Pagamento</p>
                    <p className="text-tinta mt-1 font-semibold">
                      {paymentMethod === 'PIX'
                        ? onlinePixSelected
                          ? 'Pix automático'
                          : 'Pix'
                        : paymentMethod === 'CASH'
                          ? 'Dinheiro'
                          : 'Cartão no recebimento'}
                    </p>
                    {paymentMethod === 'CASH' && reviewCashChange && (
                      <p className="text-text-muted mt-1 text-sm" data-testid="review-cash-change">
                        {reviewCashChange}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep('payment')}
                    aria-label="Editar forma de pagamento"
                    className="storefront-link focus-visible:ring-pimenta min-h-11 px-2 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
                  >
                    Editar
                  </button>
                </div>
              </div>

              <div className="border-tinta/15 bg-papel rounded-xl border p-4">
                <label className="text-tinta flex min-h-11 cursor-pointer items-start gap-3 text-sm font-semibold">
                  <input
                    type="checkbox"
                    className="accent-pimenta mt-0.5 h-5 w-5 shrink-0"
                    aria-describedby="save-customer-data-help"
                    {...register('saveCustomerData', {
                      onChange: (event) => {
                        if (!event.target.checked) {
                          setValue('setAddressAsDefault', false, { shouldDirty: true });
                        }
                      },
                    })}
                  />
                  <span>Salvar meus dados para a próxima compra</span>
                </label>
                <p
                  id="save-customer-data-help"
                  className="text-text-muted mt-2 text-sm text-pretty"
                >
                  Na próxima compra nesta loja, seu nome, celular e endereço já vêm preenchidos.
                  Você pode pedir para esquecer a qualquer momento.
                </p>
                {saveCustomerData && modality === 'DELIVERY' && !confirmedSavedAddress ? (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="addressLabel" className="text-tinta text-sm font-semibold">
                        Salvar como
                      </label>
                      <select
                        id="addressLabel"
                        className="border-tinta/15 bg-papel text-tinta focus-visible:ring-pimenta mt-1 min-h-11 w-full rounded-xl border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
                        {...register('addressLabel')}
                      >
                        <option value="HOME">Casa</option>
                        <option value="WORK">Trabalho</option>
                        <option value="OTHER">Outro</option>
                      </select>
                    </div>
                    <label className="text-tinta flex min-h-11 cursor-pointer items-center gap-3 self-end text-sm font-semibold">
                      <input
                        type="checkbox"
                        className="accent-pimenta h-5 w-5"
                        {...register('setAddressAsDefault')}
                      />
                      Tornar principal
                    </label>
                  </div>
                ) : null}
                <FieldError
                  id="saveCustomerData-error"
                  message={errors.saveCustomerData?.message ?? errors.setAddressAsDefault?.message}
                />
              </div>

              <div>
                <label htmlFor="notes" className="text-tinta text-sm font-semibold">
                  Observação para a loja{' '}
                  <span className="text-text-muted font-normal">(opcional)</span>
                </label>
                <Textarea
                  id="notes"
                  rows={3}
                  placeholder="Algo importante sobre o pedido?"
                  className="border-tinta/15 bg-papel focus-visible:ring-pimenta mt-1"
                  aria-invalid={Boolean(errors.notes)}
                  aria-describedby={errors.notes ? 'notes-error' : undefined}
                  {...register('notes')}
                />
                <FieldError id="notes-error" message={errors.notes?.message} />
              </div>

              <div className="lg:hidden">
                {effectiveQuote ? (
                  <QuoteSummary quote={effectiveQuote} />
                ) : (
                  <div className="border-tinta/10 bg-papel rounded-2xl border p-6 text-center">
                    <Loader2 className="text-text-muted mx-auto h-5 w-5 animate-spin" />
                    <p className="text-text-muted mt-2 text-sm">Atualizando valores…</p>
                  </div>
                )}
              </div>
            </section>
          )}

          {(submitError || quoteError) && (
            <div
              className="border-error/20 bg-error-light text-tinta mt-6 rounded-xl border p-4 text-sm"
              role="alert"
              tabIndex={-1}
            >
              {submitError ?? quoteError?.message}
            </div>
          )}
        </div>

        <aside className="hidden lg:sticky lg:top-24 lg:block">
          {effectiveQuote ? (
            <QuoteSummary quote={effectiveQuote} />
          ) : (
            <div className="storefront-checkout-summary rounded-2xl p-4">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="font-display text-tinta text-base font-bold">Seu pedido</h2>
                {quoteLoading ? (
                  <Loader2 className="text-text-muted h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
              </div>
              <CartItemsSummary items={items} quote={null} hint={deliveryHint} />
            </div>
          )}
        </aside>
      </div>

      <div className="storefront-checkout-action-bar purchase-step-action fixed inset-x-0 bottom-0 z-40 border-t px-4 pt-3 backdrop-blur lg:static lg:mt-8 lg:border-0 lg:bg-transparent lg:px-0 lg:pt-0">
        {/* No computador o botão fica sob o formulário, não sob a coluna do resumo. */}
        <div className="mx-auto max-w-5xl lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
          {step !== 'review' ? (
            <Button
              ref={step === 'identification' ? recognitionTriggerRef : undefined}
              type="button"
              onClick={() => void goForward()}
              disabled={recognitionPending}
              className="storefront-primary-action w-full overflow-hidden px-3 text-sm text-ellipsis sm:px-4"
            >
              {step === 'identification' && recognitionPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Verificando…
                </>
              ) : (
                nextLabel
              )}
            </Button>
          ) : (
            <Button
              type="button"
              onClick={confirmOrder}
              disabled={
                isPending || quoteLoading || !effectiveQuote?.canCheckout || Boolean(changedQuote)
              }
              className="storefront-primary-action w-full overflow-hidden px-3 text-sm text-ellipsis sm:px-4"
            >
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {onlinePixSelected ? 'Gerando Pix…' : 'Enviando…'}
                </>
              ) : (
                `Enviar pedido · ${formatCurrency(effectiveQuote?.total ?? 0)}`
              )}
            </Button>
          )}
        </div>
      </div>

      {overlays}
    </form>
  );
}
