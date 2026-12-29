'use client';

import {
  AlertTriangle,
  Banknote,
  Bike,
  ChevronDown,
  CreditCard,
  Loader2,
  type LucideIcon,
  Package,
  Plus,
  QrCode,
  Store,
} from 'lucide-react';
import Link from 'next/link';
import { type ComponentProps, type ReactNode, type RefObject, useRef, useState } from 'react';
import { type UseFormReturn, useWatch } from 'react-hook-form';

import { CartFulfillmentSection, feeLabel } from '@/components/storefront/cart-fulfillment-section';
import { storefrontCartHref } from '@/features/storefront/cart-window';
import {
  formatPostalCode,
  missingCheckoutFields,
  missingFieldsMessage,
  type CheckoutFormValues,
} from '@/components/storefront/checkout-form-schema';
import {
  CartItemsSummary,
  FieldError,
  QuoteChanges,
  QuoteSummary,
} from '@/components/storefront/checkout-parts';
import { ProductImage } from '@/components/storefront/product-image';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  resolveCartFulfillment,
  type CartFulfillmentOptions,
} from '@/features/storefront/cart-fulfillment';
import { postalCodeDigits, type SavedCustomer } from '@/lib/checkout/saved-customer';
import { formatPhoneInput, validateBrazilianPhone } from '@/lib/brazil';
import { MERCADO_PAGO_SANDBOX_PIX_AMOUNT_CENTS } from '@/lib/mercado-pago/sandbox';
import {
  changeSuggestions,
  describeCashChange,
  formatEstimateRange,
  parseChangeForCents,
} from '@/lib/storefront/checkout-change';
import { formatCurrency } from '@/lib/utils';
import type { CartItem } from '@/stores/cart-store';
import type {
  CustomerRecognitionResult,
  MaskedCustomerAddressDto,
} from '@/types/customer-recognition';
import type { CheckoutQuoteDto, PublicCheckoutPaymentConfig } from '@/types/storefront';

type RecognizedCustomer = Extract<CustomerRecognitionResult, { recognized: true }>;

interface PaymentOption {
  value: CheckoutFormValues['paymentMethod'];
  label: string;
  description: string;
  Icon: LucideIcon;
  sandbox: boolean;
  online: boolean;
}

interface CheckoutOnePageProps {
  form: UseFormReturn<CheckoutFormValues>;
  storeSlug: string;
  storeCity: string;
  storeState: string;
  items: CartItem[];
  options: CartFulfillmentOptions;
  paymentConfig: PublicCheckoutPaymentConfig;
  /** Última cotação recebida; pode ainda ser da escolha anterior. */
  quote: CheckoutQuoteDto | null;
  /** A cotação já é da escolha que está na tela. */
  quoteReady: boolean;
  /** Taxa cobrada; `null` enquanto o servidor não confirmou a entrega. */
  confirmedDeliveryFee: number | null;
  quoteError: string | null;
  onRetryQuote: () => void;
  authenticatedCustomer: { name: string; phone: string } | null;
  onOrderForSomeoneElse: () => void;
  /** Dados guardados neste celular no último pedido. */
  savedCustomer?: SavedCustomer | null;
  recognizedCustomer: RecognizedCustomer | null;
  /** Os dados vieram deste aparelho, e não de nome e telefone digitados. */
  recognizedByDevice: boolean;
  recognitionSettled: boolean;
  recognitionPending: boolean;
  recognitionBusy: boolean;
  recognitionNotice: string | null;
  recognitionTriggerRef: RefObject<HTMLButtonElement | null>;
  savedAddress: MaskedCustomerAddressDto | null;
  /** Bairro escolhido na sacola, quando não é o do endereço salvo. */
  conflictingBagZone: string | null;
  onFindSavedAddress: () => void;
  onChooseSavedAddress: () => void;
  onAcceptSavedAddress: () => void;
  onUseNewAddress: () => void;
  onForgetCustomer: () => void;
  schedulePicker: ReactNode;
  scheduleIssue: string | null;
  scheduled: boolean;
  loyalty: ReactNode;
  notices: ReactNode;
  couponIssue: string | null;
  onRemoveCoupon: () => void;
  changedQuote: CheckoutQuoteDto | null;
  onAcceptChangedQuote: () => void;
  onChangeForEdited: () => void;
  submitError: string | null;
  submitting: boolean;
  /** O pedido já saiu e a próxima tela está abrindo. */
  sent?: boolean;
  onSubmit: () => void;
}

/** Problemas que têm um lugar próprio na tela; o resto vira um aviso geral. */
const PLACED_ISSUES = new Set([
  'COUPON_INVALID',
  'SCHEDULE_UNAVAILABLE',
  'OUTSIDE_DELIVERY_AREA',
  'DELIVERY_ZONE_REQUIRED',
  'SAVED_ADDRESS_UNAVAILABLE',
]);
const DELIVERY_ISSUES = new Set(['OUTSIDE_DELIVERY_AREA', 'SAVED_ADDRESS_UNAVAILABLE']);

function joinDetails(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' · ');
}

function deliveryFeeText(fee: number) {
  return fee === 0 ? 'entrega grátis' : `taxa ${feeLabel(fee)}`;
}

function TextField({
  id,
  label,
  optional = false,
  help,
  error,
  ...input
}: ComponentProps<typeof Input> & {
  id: string;
  label: string;
  optional?: boolean;
  help?: string;
  error?: string;
}) {
  const describedBy = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="storefront-finish-field">
      <label htmlFor={id}>
        {label}
        {optional && <small> (opcional)</small>}
      </label>
      <Input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy || undefined}
        {...input}
      />
      {help && <p id={`${id}-help`}>{help}</p>}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function Notice({
  tone,
  children,
  ...props
}: ComponentProps<'div'> & { tone: 'info' | 'warning' | 'error' }) {
  return (
    <div {...props} className="storefront-finish-notice" data-tone={tone}>
      {children}
    </div>
  );
}

/** Dados, entrega, pagamento e envio na mesma tela. As regras ficam no `CheckoutForm`. */
export function CheckoutOnePage({
  form,
  storeSlug,
  storeCity,
  storeState,
  items,
  options,
  paymentConfig,
  quote,
  quoteReady,
  confirmedDeliveryFee,
  quoteError,
  onRetryQuote,
  authenticatedCustomer,
  onOrderForSomeoneElse,
  savedCustomer = null,
  recognizedCustomer,
  recognizedByDevice,
  recognitionSettled,
  recognitionPending,
  recognitionBusy,
  recognitionNotice,
  recognitionTriggerRef,
  savedAddress,
  conflictingBagZone,
  onFindSavedAddress,
  onChooseSavedAddress,
  onAcceptSavedAddress,
  onUseNewAddress,
  onForgetCustomer,
  schedulePicker,
  scheduleIssue,
  scheduled,
  loyalty,
  notices,
  couponIssue,
  onRemoveCoupon,
  changedQuote,
  onAcceptChangedQuote,
  onChangeForEdited,
  submitError,
  submitting,
  sent = false,
  onSubmit,
}: CheckoutOnePageProps) {
  const {
    control,
    register,
    setValue,
    clearErrors,
    formState: { errors, submitCount },
  } = form;
  // Todos os campos têm valor inicial: o retorno é sempre completo.
  const values = useWatch({ control }) as CheckoutFormValues;
  const cartHref = storefrontCartHref(storeSlug);
  const { modality, paymentMethod } = values;
  const [changingPlace, setChangingPlace] = useState(false);
  const [zoneSheetOpen, setZoneSheetOpen] = useState(false);
  const [otherChangeOpen, setOtherChangeOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const changePlaceRef = useRef<HTMLButtonElement>(null);

  const delivery = modality === 'DELIVERY';
  const byZone = options.deliveryFeeMode === 'ZONES';
  const usingSavedAddress = delivery && savedAddress !== null;
  const zoneFromAddress = usingSavedAddress && !savedAddress.requiresDeliveryZoneSelection;
  const currentQuote = quoteReady ? quote : null;
  const total = currentQuote?.total ?? null;

  const resolved = resolveCartFulfillment(options, {
    modality,
    deliveryZoneId: values.deliveryZoneId || null,
  });
  const needsZone = resolved.needsZone && !zoneFromAddress;

  const deliveryIssue =
    (delivery && currentQuote?.issues.find((issue) => DELIVERY_ISSUES.has(issue.code))) || null;
  // Iguais aos guardados, os dados viram uma linha para conferir em vez de campos.
  const [editingPerson, setEditingPerson] = useState(false);
  const [editingAddress, setEditingAddress] = useState(false);
  const personReady =
    savedCustomer !== null &&
    !editingPerson &&
    values.identityMode === 'VISITOR' &&
    values.customerName === savedCustomer.name &&
    values.customerPhone === savedCustomer.phone &&
    !errors.customerName &&
    !errors.customerPhone;
  const addressReady =
    delivery &&
    !usingSavedAddress &&
    !editingAddress &&
    Boolean(savedCustomer?.address) &&
    values.address.street === savedCustomer?.address?.street &&
    values.address.number === savedCustomer?.address?.number &&
    postalCodeDigits(values.deliveryPostalCode) === savedCustomer?.address?.postalCode &&
    (byZone || values.address.neighborhood.trim().length > 1) &&
    !deliveryIssue &&
    !errors.deliveryPostalCode &&
    !errors.address;
  const canChangePlace =
    addressReady ||
    (options.deliveryEnabled && options.pickupEnabled) ||
    (byZone && options.deliveryZones.length > 1) ||
    usingSavedAddress;
  const showPlaceOptions = changingPlace || needsZone;

  const otherIssues = currentQuote?.issues.filter((issue) => !PLACED_ISSUES.has(issue.code)) ?? [];
  const estimate =
    !scheduled && options.estimatedTime
      ? (formatEstimateRange(
          currentQuote?.estimatedMinMinutes,
          currentQuote?.estimatedMaxMinutes,
        ) ?? options.estimatedTime)
      : null;
  const shownFee =
    confirmedDeliveryFee ?? (resolved.zone && !usingSavedAddress ? resolved.zone.fee : null);
  const deliveryDetails = joinDetails(
    usingSavedAddress && zoneFromAddress ? currentQuote?.deliveryZoneName : resolved.zone?.name,
    estimate,
    shownFee !== null
      ? deliveryFeeText(shownFee)
      : resolved.feeDependsOnAddress
        ? 'taxa calculada pelo CEP'
        : null,
  );

  function chooseModality(next: 'DELIVERY' | 'PICKUP') {
    setValue('modality', next, { shouldDirty: true });
    clearErrors(['modality', 'deliveryZoneId', 'deliveryPostalCode', 'address']);
  }

  const knownCustomer =
    values.identityMode === 'AUTHENTICATED' && authenticatedCustomer
      ? authenticatedCustomer
      : values.identityMode === 'RECOGNIZED' && recognizedCustomer
        ? { name: recognizedCustomer.maskedName, phone: recognizedCustomer.maskedPhone }
        : null;
  const savedHere = savedCustomer !== null || (recognizedByDevice && knownCustomer !== null);
  const phoneEnding = knownCustomer?.phone.match(/\d{2}$/)?.[0];
  const canFindSavedAddress =
    delivery &&
    !knownCustomer &&
    recognitionSettled &&
    (recognizedCustomer !== null ||
      (values.customerName.trim().length > 1 && validateBrazilianPhone(values.customerPhone)));

  const suggestions: number[] = total === null ? [] : changeSuggestions(total);
  const changeForCents = parseChangeForCents(values.changeFor);
  const otherChange =
    !values.cashWithoutChange &&
    (otherChangeOpen || Boolean(values.changeFor && !suggestions.includes(changeForCents ?? -1)));

  function chooseChange(choice: 'none' | 'other' | number) {
    setOtherChangeOpen(choice === 'other');
    setValue('cashWithoutChange', choice === 'none', { shouldDirty: true });
    setValue(
      'changeFor',
      typeof choice === 'number' ? (choice / 100).toFixed(2).replace('.', ',') : '',
      { shouldDirty: true },
    );
    onChangeForEdited();
  }

  const missing = recognitionSettled ? missingCheckoutFields(values) : [];
  const calculating = !quoteReady && !quoteError;
  const canRetry = missing.length === 0 && Boolean(quoteError) && !quoteReady;
  const waiting = !recognitionSettled || (missing.length === 0 && calculating);
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const itemsTotal =
    quote?.subtotal ?? items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const summaryTotal =
    total !== null
      ? formatCurrency(total)
      : quoteError || missing.length > 0
        ? formatCurrency(itemsTotal)
        : 'Calculando…';
  const feePending = delivery && confirmedDeliveryFee === null;

  const blockedBy = deliveryIssue
    ? usingSavedAddress
      ? 'Informe outro endereço para enviar.'
      : 'Confira o CEP da entrega.'
    : scheduleIssue
      ? 'Escolha outro horário para enviar.'
      : couponIssue
        ? 'Resolva o cupom para enviar.'
        : otherIssues.length > 0
          ? 'Veja o aviso do pedido para enviar.'
          : null;

  // Aberto pela pessoa, continua aberto mesmo se ela apagar o que escreveu.
  const [addressExtraOpen, setAddressExtraOpen] = useState(false);
  const failedAttempt = submitCount > 0 && missing.length > 0;
  // Só o prazo mudou: não dizer que o valor é outro.
  const newDeadline =
    changedQuote !== null &&
    changedQuote.total === quote?.total &&
    changedQuote.estimatedMaxMinutes !== quote.estimatedMaxMinutes;
  const changedPart = newDeadline ? 'prazo' : 'valor';
  const status =
    errors.changeFor?.message && values.changeFor && paymentMethod === 'CASH'
      ? { text: errors.changeFor.message, error: true }
      : submitError
        ? { text: submitError, error: true }
        : changedQuote
          ? { text: `O pedido mudou. Aceite o novo ${changedPart} para enviar.`, error: true }
          : failedAttempt
            ? { text: `Falta: ${missing.join(', ')}.`, error: true }
            : !recognitionSettled
              ? { text: 'Buscando seus dados neste celular…', error: false }
              : missing.length > 0
                ? { text: missingFieldsMessage(missing)!, error: false }
                : quoteError && !quoteReady
                  ? { text: quoteError, error: true }
                  : conflictingBagZone
                    ? { text: 'Confirme o endereço da entrega.', error: true }
                    : blockedBy
                      ? { text: blockedBy, error: true }
                      : !delivery
                        ? {
                            text: 'Você busca na loja. Este pedido não será entregue.',
                            error: false,
                          }
                        : usingSavedAddress
                          ? { text: `Entrega em ${savedAddress.maskedAddress}`, error: false }
                          : {
                              text: `Entrega em ${values.address.street.trim()}, ${values.address.number.trim()}`,
                              error: false,
                            };

  const paymentOptions = paymentConfig.methods.flatMap((configured): PaymentOption[] => {
    if (configured.method === 'CARD_IN_PERSON') return [];
    if (configured.method === 'PIX') {
      const online = configured.processing === 'ONLINE';
      return [
        {
          value: 'PIX',
          label: 'Pix',
          description: online
            ? 'Pague no app do banco. Confirma na hora.'
            : 'O código aparece depois do envio.',
          Icon: QrCode,
          sandbox: online && configured.environment === 'SANDBOX',
          online,
        },
      ];
    }
    const place = delivery ? 'na entrega' : 'na retirada';
    return [
      configured.method === 'CASH'
        ? {
            value: 'CASH',
            label: `Dinheiro ${place}`,
            description: delivery ? 'Pague quando receber.' : 'Pague no balcão.',
            Icon: Banknote,
            sandbox: false,
            online: false,
          }
        : {
            value: 'CARD_ON_DELIVERY',
            label: `Cartão ${place}`,
            description: 'Débito ou crédito na maquininha.',
            Icon: CreditCard,
            sandbox: false,
            online: false,
          },
    ];
  });

  return (
    <div className="storefront-finish">
      <div className="storefront-finish-main">
        {notices}

        {/* Quem pede */}
        {!recognitionSettled ? (
          <section className="storefront-finish-card" aria-label="Seus dados" aria-busy="true">
            <div className="storefront-finish-person">
              <i aria-hidden="true" />
              <p role="status">Buscando seus dados neste celular…</p>
            </div>
          </section>
        ) : knownCustomer ? (
          <section className="storefront-finish-card" aria-label="Seus dados">
            <div className="storefront-finish-person">
              <i aria-hidden="true">{knownCustomer.name.trim().charAt(0).toUpperCase()}</i>
              <div>
                <strong>{knownCustomer.name}</strong>
                {phoneEnding && <span>WhatsApp terminado em {phoneEnding}</span>}
              </div>
              <button
                type="button"
                disabled={recognitionBusy}
                onClick={authenticatedCustomer ? onOrderForSomeoneElse : onForgetCustomer}
              >
                {authenticatedCustomer ? 'Pedir para outra pessoa' : 'Não é você?'}
              </button>
            </div>
          </section>
        ) : personReady ? (
          <section className="storefront-finish-card" aria-label="Seus dados">
            <div className="storefront-finish-person">
              <i aria-hidden="true">{values.customerName.trim().charAt(0).toUpperCase()}</i>
              <div>
                <strong>{values.customerName}</strong>
                <span>{values.customerPhone}</span>
              </div>
              <button type="button" onClick={() => setEditingPerson(true)}>
                Alterar<span className="sr-only"> nome ou WhatsApp</span>
              </button>
            </div>
          </section>
        ) : (
          <section className="storefront-finish-card" aria-labelledby="finish-person-title">
            <h2 id="finish-person-title">Seus dados</h2>
            <TextField
              id="customerName"
              label="Nome"
              autoComplete="name"
              placeholder="Como a loja chama você"
              error={errors.customerName?.message}
              {...register('customerName')}
            />
            <TextField
              id="customerPhone"
              label="WhatsApp"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={15}
              placeholder="(00) 00000-0000"
              help="A loja usa para avisar sobre o pedido."
              error={errors.customerPhone?.message}
              {...register('customerPhone', {
                onChange: (event) =>
                  setValue('customerPhone', formatPhoneInput(event.target.value), {
                    shouldDirty: true,
                    shouldValidate: Boolean(errors.customerPhone),
                  }),
              })}
            />
          </section>
        )}

        {/* Para onde vai */}
        <section
          className="storefront-finish-card"
          aria-label={delivery ? 'Entrega' : 'Retirada na loja'}
        >
          <div className="storefront-finish-place">
            <i aria-hidden="true">{delivery ? <Bike /> : <Store />}</i>
            <div>
              <h2>
                {!delivery
                  ? 'Você vai retirar na loja'
                  : usingSavedAddress
                    ? savedAddress.label === 'Outro endereço'
                      ? 'Entrega no endereço salvo'
                      : `Entrega em ${savedAddress.label}`
                    : addressReady
                      ? `${values.address.street}, ${values.address.number}`
                      : 'Endereço da entrega'}
              </h2>
              {!delivery ? (
                <>
                  {options.pickupAddress && <p>{options.pickupAddress}</p>}
                  <p>
                    {scheduled
                      ? 'Busque no horário agendado.'
                      : 'Avisamos aqui quando ficar pronto.'}
                  </p>
                  {options.pickupMapHref && (
                    <a href={options.pickupMapHref} target="_blank" rel="noopener noreferrer">
                      Ver mapa<span className="sr-only"> (abre em outra página)</span>
                    </a>
                  )}
                </>
              ) : (
                <>
                  {usingSavedAddress && <p>{savedAddress.maskedAddress}</p>}
                  {addressReady && values.address.complement && <p>{values.address.complement}</p>}
                  {deliveryDetails && !needsZone && <p>{deliveryDetails}</p>}
                </>
              )}
            </div>
            {canChangePlace && !needsZone && (
              <button
                ref={changePlaceRef}
                type="button"
                aria-expanded={showPlaceOptions}
                onClick={() => setChangingPlace((open) => !open)}
              >
                {showPlaceOptions ? 'Pronto' : 'Trocar'}
                <span className="sr-only"> entrega ou retirada</span>
              </button>
            )}
          </div>

          {showPlaceOptions && (
            <div className="storefront-finish-place-options">
              <CartFulfillmentSection
                fulfillment={{
                  ...resolved,
                  options,
                  setModality: chooseModality,
                  setZone: (deliveryZoneId) => {
                    setValue('deliveryZoneId', deliveryZoneId, { shouldDirty: true });
                    chooseModality('DELIVERY');
                  },
                  address: null,
                  handOff: () => undefined,
                }}
                confirmedFee={usingSavedAddress ? null : confirmedDeliveryFee}
                freeDelivery={false}
                zoneUnavailable={false}
                hidePlace={zoneFromAddress}
                sheetOpen={zoneSheetOpen}
                onSheetOpenChange={setZoneSheetOpen}
                onAnnounce={setAnnouncement}
              />
              {addressReady && (
                <div className="storefront-finish-links">
                  <button
                    type="button"
                    onClick={() => {
                      setChangingPlace(false);
                      setEditingAddress(true);
                    }}
                  >
                    Alterar o endereço
                  </button>
                </div>
              )}
              {usingSavedAddress && (
                <div className="storefront-finish-links">
                  {(recognizedCustomer?.maskedAddresses.length ?? 0) > 1 && (
                    <button type="button" disabled={recognitionBusy} onClick={onChooseSavedAddress}>
                      Escolher outro endereço salvo
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={recognitionBusy}
                    onClick={() => {
                      setChangingPlace(false);
                      onUseNewAddress();
                    }}
                  >
                    Usar um endereço novo
                  </button>
                </div>
              )}
            </div>
          )}
          <FieldError id="deliveryZoneId-error" message={errors.deliveryZoneId?.message} />
          <FieldError id="modality-error" message={errors.modality?.message} />

          {usingSavedAddress && conflictingBagZone && (
            <Notice tone="warning" role="alert" data-address-conflict>
              <p>
                <strong>Este endereço não fica no bairro da sacola.</strong> Ele é atendido por{' '}
                {currentQuote?.deliveryZoneName}
                {confirmedDeliveryFee !== null && `, ${deliveryFeeText(confirmedDeliveryFee)}`}. Na
                sacola você escolheu {conflictingBagZone}.
              </p>
              <div className="storefront-finish-links">
                <button type="button" onClick={onAcceptSavedAddress}>
                  Usar o endereço salvo
                </button>
                <button type="button" disabled={recognitionBusy} onClick={onUseNewAddress}>
                  Informar outro
                </button>
              </div>
            </Notice>
          )}
          {usingSavedAddress && deliveryIssue && (
            <Notice tone="error" role="alert">
              <p>{deliveryIssue.message}</p>
              <div className="storefront-finish-links">
                <button type="button" disabled={recognitionBusy} onClick={onUseNewAddress}>
                  Informar outro endereço
                </button>
              </div>
            </Notice>
          )}

          {recognitionNotice && (
            <Notice tone="info" role="status">
              <p>{recognitionNotice}</p>
            </Notice>
          )}

          {delivery && !savedAddress && !addressReady && recognitionSettled && (
            <div className="storefront-finish-address">
              {canFindSavedAddress ? (
                <button
                  ref={recognitionTriggerRef}
                  type="button"
                  className="storefront-finish-link"
                  disabled={recognitionPending || recognitionBusy}
                  onClick={onFindSavedAddress}
                >
                  {recognitionPending ? 'Procurando…' : 'Já pediu aqui? Usar endereço salvo'}
                </button>
              ) : (
                values.identityMode === 'RECOGNIZED' &&
                (recognizedCustomer?.maskedAddresses.length ?? 0) > 0 && (
                  <button
                    ref={recognitionTriggerRef}
                    type="button"
                    className="storefront-finish-link"
                    disabled={recognitionPending || recognitionBusy}
                    onClick={onChooseSavedAddress}
                  >
                    Usar um endereço salvo
                  </button>
                )
              )}
              <div className="storefront-finish-row">
                <TextField
                  id="deliveryPostalCode"
                  label="CEP"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  placeholder="00000-000"
                  maxLength={9}
                  error={errors.deliveryPostalCode?.message ?? deliveryIssue?.message}
                  {...register('deliveryPostalCode', {
                    onChange: (event) => {
                      setValue('deliveryPostalCode', formatPostalCode(event.target.value), {
                        shouldDirty: true,
                      });
                      clearErrors('deliveryPostalCode');
                    },
                  })}
                />
                <TextField
                  id="neighborhood"
                  label="Bairro"
                  optional={byZone}
                  autoComplete="address-level3"
                  placeholder={resolved.zone?.name.split(' (')[0]}
                  error={errors.address?.neighborhood?.message}
                  {...register('address.neighborhood')}
                />
              </div>
              <div className="storefront-finish-row is-street">
                <TextField
                  id="street"
                  label="Rua"
                  autoComplete="address-line1"
                  error={errors.address?.street?.message}
                  {...register('address.street')}
                />
                <TextField
                  id="number"
                  label="Número"
                  autoComplete="off"
                  error={errors.address?.number?.message}
                  {...register('address.number')}
                />
              </div>
              <details
                className="storefront-address-extra"
                onToggle={(event) => setAddressExtraOpen(event.currentTarget.open)}
                open={
                  Boolean(
                    addressExtraOpen ||
                    values.address.complement ||
                    values.address.reference ||
                    errors.address?.complement ||
                    errors.address?.reference,
                  ) || undefined
                }
              >
                <summary>Complemento e referência (opcional)</summary>
                <TextField
                  id="complement"
                  label="Complemento"
                  optional
                  autoComplete="address-line2"
                  placeholder="Apto, bloco"
                  error={errors.address?.complement?.message}
                  {...register('address.complement')}
                />
                <TextField
                  id="reference"
                  label="Referência"
                  optional
                  placeholder="Perto de onde fica"
                  error={errors.address?.reference?.message}
                  {...register('address.reference')}
                />
              </details>
              {storeCity && (
                <p className="storefront-finish-hint">
                  Esta loja entrega em {storeCity}
                  {storeState && ` – ${storeState}`}.
                </p>
              )}
            </div>
          )}
        </section>

        {(schedulePicker || scheduleIssue) && (
          <section className="storefront-finish-card" aria-label="Horário">
            {schedulePicker}
            {scheduleIssue && (
              <Notice tone="error" role="alert">
                <p>{scheduleIssue}</p>
              </Notice>
            )}
          </section>
        )}

        {/* Como paga */}
        <section className="storefront-finish-card" aria-labelledby="finish-payment-title">
          <h2 id="finish-payment-title">Pagamento</h2>
          <div
            className="storefront-finish-payments"
            role="radiogroup"
            aria-labelledby="finish-payment-title"
            aria-describedby={errors.paymentMethod ? 'paymentMethod-error' : undefined}
          >
            {paymentOptions.map((option) => {
              const selected = paymentMethod === option.value;
              return (
                <div key={option.value} data-selected={selected}>
                  <label>
                    <input
                      type="radio"
                      value={option.value}
                      className="sr-only"
                      aria-label={option.label}
                      aria-describedby={`payment-${option.value}-description`}
                      {...register('paymentMethod')}
                    />
                    <option.Icon aria-hidden="true" />
                    <span>
                      <strong>{option.label}</strong>
                      <span id={`payment-${option.value}-description`}>{option.description}</span>
                    </span>
                    <i aria-hidden="true" />
                  </label>

                  {selected && option.online && (
                    <div className="storefront-finish-payment-more">
                      <TextField
                        id="payerEmail"
                        label={option.sandbox ? 'E-mail do teste Pix' : 'E-mail'}
                        type="email"
                        autoComplete="email"
                        placeholder="voce@exemplo.com"
                        readOnly={option.sandbox}
                        help={
                          option.sandbox
                            ? 'Endereço predefinido pelo Mercado Pago para simular a aprovação.'
                            : 'Usado só para gerar esta cobrança.'
                        }
                        error={errors.payerEmail?.message}
                        {...register('payerEmail')}
                      />
                      {option.sandbox && (
                        <Notice tone="warning" role="note">
                          <p>
                            <strong>Teste Pix do Mercado Pago.</strong> Só funciona com total de R$
                            50,00.
                            {total !== null &&
                              total !== MERCADO_PAGO_SANDBOX_PIX_AMOUNT_CENTS &&
                              ` Este pedido está em ${formatCurrency(total)}.`}
                          </p>
                        </Notice>
                      )}
                    </div>
                  )}

                  {selected && option.value === 'CASH' && (
                    <fieldset className="storefront-finish-payment-more">
                      <legend>Troco para quanto?</legend>
                      <div className="storefront-finish-change" data-change-options>
                        <button
                          type="button"
                          aria-pressed={values.cashWithoutChange}
                          onClick={() => chooseChange('none')}
                        >
                          Não preciso
                        </button>
                        {suggestions.map((amount) => (
                          <button
                            key={amount}
                            type="button"
                            aria-pressed={
                              !values.cashWithoutChange && !otherChange && changeForCents === amount
                            }
                            onClick={() => chooseChange(amount)}
                          >
                            R$ {amount / 100}
                          </button>
                        ))}
                        <button
                          type="button"
                          aria-pressed={otherChange}
                          onClick={() => chooseChange('other')}
                        >
                          Outro valor
                        </button>
                      </div>
                      {otherChange && (
                        <TextField
                          id="changeFor"
                          label="Troco para"
                          inputMode="decimal"
                          placeholder="Ex.: 50,00"
                          error={errors.changeFor?.message}
                          {...register('changeFor', { onChange: onChangeForEdited })}
                        />
                      )}
                      {!otherChange && (
                        <FieldError id="changeFor-error" message={errors.changeFor?.message} />
                      )}
                      {changeForCents !== null && total !== null && !errors.changeFor && (
                        <p className="storefront-finish-hint" role="status">
                          {describeCashChange(values.changeFor, total, values.cashWithoutChange)}
                        </p>
                      )}
                    </fieldset>
                  )}
                </div>
              );
            })}
          </div>
          <FieldError id="paymentMethod-error" message={errors.paymentMethod?.message} />
        </section>

        {loyalty}

        {notesOpen || values.notes || errors.notes ? (
          <section className="storefront-finish-card">
            <div className="storefront-finish-field">
              <label htmlFor="notes">
                Observação para a loja<small> (opcional)</small>
              </label>
              <Textarea
                id="notes"
                rows={3}
                autoFocus={notesOpen}
                placeholder="Algo importante sobre o pedido?"
                aria-invalid={Boolean(errors.notes)}
                aria-describedby={errors.notes ? 'notes-error' : undefined}
                {...register('notes')}
              />
              <FieldError id="notes-error" message={errors.notes?.message} />
            </div>
          </section>
        ) : (
          <button
            type="button"
            className="storefront-finish-add"
            onClick={() => setNotesOpen(true)}
          >
            <Plus aria-hidden="true" />
            Observação para a loja (opcional)
          </button>
        )}
      </div>

      <aside className="storefront-finish-side" aria-label="Resumo e envio">
        {couponIssue && (
          <Notice tone="error" role="alert">
            <p>
              <strong>Não foi possível usar o cupom.</strong> {couponIssue}
            </p>
            <div className="storefront-finish-links">
              <button type="button" onClick={onRemoveCoupon}>
                Continuar sem o cupom
              </button>
              <Link href={cartHref}>Trocar na sacola</Link>
            </div>
          </Notice>
        )}
        {otherIssues.length > 0 && (
          <Notice tone="error" role="alert">
            {otherIssues.map((issue) => (
              <p key={`${issue.code}:${issue.lineId ?? ''}`}>{issue.message}</p>
            ))}
            <div className="storefront-finish-links">
              <Link href={cartHref}>Voltar para a sacola</Link>
            </div>
          </Notice>
        )}
        {changedQuote && (
          <Notice tone="warning" role="alert" tabIndex={-1} data-quote-changed>
            <p>
              <AlertTriangle aria-hidden="true" />
              <strong>O pedido mudou antes do envio.</strong> Confira: ele ainda não foi feito.
            </p>
            <QuoteChanges previous={quote} next={changedQuote} />
            {changedQuote.issues.some((issue) => issue.code === 'OPTION_UNAVAILABLE') ? (
              <div className="storefront-finish-links">
                <Link href={cartHref}>Resolver na sacola</Link>
              </div>
            ) : (
              <button
                type="button"
                className="storefront-primary-action"
                disabled={!changedQuote.canCheckout}
                onClick={onAcceptChangedQuote}
              >
                Aceitar {newDeadline ? 'novo prazo' : formatCurrency(changedQuote.total)}
              </button>
            )}
          </Notice>
        )}

        <section className="storefront-finish-card storefront-finish-items" data-open={itemsOpen}>
          <button
            type="button"
            aria-expanded={itemsOpen}
            aria-controls="finish-items"
            onClick={() => setItemsOpen((open) => !open)}
          >
            <span className="storefront-finish-thumbs" aria-hidden="true">
              {items.slice(0, 3).map((item) => {
                // Sacolas antigas não guardaram a foto: ela vem com a cotação.
                const line = quote?.lines.find((candidate) => candidate.lineId === item.id);
                return (
                  <span key={item.id}>
                    <ProductImage
                      name={item.productName}
                      imageUrl={item.imageUrl ?? line?.imageUrl ?? null}
                      imageAssetId={item.imageAssetId ?? line?.imageAssetId ?? null}
                      sizes="40px"
                      width={96}
                      fallback={<Package />}
                    />
                  </span>
                );
              })}
            </span>
            <span>
              <strong>
                {itemCount} {itemCount === 1 ? 'item' : 'itens'}
              </strong>
              <span>
                {!delivery
                  ? 'sem taxa'
                  : feePending && summaryTotal !== 'Calculando…'
                    ? 'sem a entrega'
                    : 'com entrega'}
              </span>
            </span>
            <b data-calculating={summaryTotal === 'Calculando…'}>{summaryTotal}</b>
            <ChevronDown aria-hidden="true" />
            <span className="sr-only">{itemsOpen ? 'Fechar resumo' : 'Ver resumo do pedido'}</span>
          </button>
          <div id="finish-items">
            {currentQuote ? (
              <QuoteSummary quote={currentQuote} />
            ) : (
              <CartItemsSummary
                items={items}
                quote={null}
                hint={
                  feePending && missing.length > 0
                    ? 'A entrega entra no total quando o endereço estiver completo.'
                    : null
                }
              />
            )}
          </div>
        </section>

        <section className="storefront-finish-card storefront-finish-remember">
          {savedHere ? (
            <div className="storefront-finish-person">
              <div>
                <strong>Seus dados estão salvos neste celular</strong>
                <span>Só nesta loja.</span>
              </div>
              <button type="button" disabled={recognitionBusy} onClick={onForgetCustomer}>
                Esquecer
                <span className="sr-only"> meus dados neste celular</span>
              </button>
            </div>
          ) : null}
          {!savedHere || (delivery && !savedAddress && !addressReady) ? (
            <label className="storefront-finish-switch">
              <span>
                <strong>
                  {(knownCustomer || savedCustomer) && delivery
                    ? 'Salvar este endereço'
                    : 'Lembrar meus dados neste celular'}
                </strong>
                <span id="save-customer-data-help">
                  Para não digitar de novo nesta loja. Dá para apagar quando quiser.
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-describedby="save-customer-data-help"
                {...register('saveCustomerData', {
                  onChange: (event) => {
                    if (!event.target.checked) {
                      setValue('setAddressAsDefault', false, { shouldDirty: true });
                    }
                  },
                })}
              />
            </label>
          ) : null}
          {values.saveCustomerData && delivery && !savedAddress && !addressReady && (
            <div className="storefront-finish-row">
              <div className="storefront-finish-field">
                <label htmlFor="addressLabel">Salvar como</label>
                <select id="addressLabel" {...register('addressLabel')}>
                  <option value="HOME">Casa</option>
                  <option value="WORK">Trabalho</option>
                  <option value="OTHER">Outro</option>
                </select>
              </div>
              <label className="storefront-finish-check">
                <input type="checkbox" {...register('setAddressAsDefault')} />
                Tornar principal
              </label>
            </div>
          )}
          <FieldError
            id="saveCustomerData-error"
            message={errors.saveCustomerData?.message ?? errors.setAddressAsDefault?.message}
          />
        </section>

        <div className="storefront-finish-bar">
          <button
            type="button"
            className="storefront-primary-action"
            disabled={submitting || waiting || Boolean(changedQuote)}
            aria-describedby="finish-status"
            onClick={canRetry ? onRetryQuote : onSubmit}
          >
            {submitting ? (
              <>
                <Loader2 className="animate-spin" aria-hidden="true" />
                {sent
                  ? paymentMethod === 'PIX'
                    ? 'Abrindo o Pix…'
                    : 'Pedido enviado'
                  : paymentOptions.some((option) => option.online && option.value === paymentMethod)
                    ? 'Gerando Pix…'
                    : 'Enviando…'}
              </>
            ) : changedQuote ? (
              `Confira o novo ${changedPart}`
            ) : waiting ? (
              'Calculando…'
            ) : canRetry ? (
              'Tentar de novo'
            ) : (
              <>
                <span>Enviar pedido</span>
                {total !== null && !feePending && <b>{formatCurrency(total)}</b>}
              </>
            )}
          </button>
          <p
            id="finish-status"
            data-error={status.error}
            role={submitError ? 'alert' : undefined}
            aria-live={submitError ? undefined : 'polite'}
          >
            {status.text}
          </p>
        </div>
      </aside>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
