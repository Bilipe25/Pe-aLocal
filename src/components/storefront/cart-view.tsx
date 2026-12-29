'use client';

import {
  chargedDeliveryFee,
  isPendingFulfillmentIssue,
  type CartFulfillmentOptions,
} from '@/features/storefront/cart-fulfillment';
import { cartItemToCheckoutLine } from '@/lib/checkout/cart-intent';
import { readVisitorMemory, rememberVisitor } from '@/lib/checkout/visitor-memory';
import { fetchQuote } from '@/lib/checkout/fetch-quote';
import { rememberConfirmedPostalCode } from '@/lib/checkout/quote-handoff';
import { formatPostalCode } from '@/lib/checkout/postal-code';
import { postalCodeDigits } from '@/lib/checkout/saved-customer';
import {
  missingOptionsChoice,
  type MissingOptionsChoice,
} from '@/features/storefront/missing-options';
import { estimateCart } from '@/features/storefront/cart-estimate';
import { presentCartCombo } from '@/features/storefront/cart-offer-presentation';
import { RepeatOrderNotice } from '@/components/storefront/repeat-order-notice';
import { OfferEligibilityNotices } from '@/components/storefront/offer-eligibility-notices';

import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  TicketPercent,
  Trash2,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  type FormEvent,
  Suspense,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import { ProductImage } from '@/components/storefront/product-image';
import { StorePurchaseHeader } from '@/components/storefront/store-purchase-header';
import { CartCheckoutLink } from '@/components/storefront/cart-checkout-link';
import { useRouter } from 'next/navigation';
import { allowsPassiveProductDetailPrefetch } from '@/features/storefront/product-detail-prefetch';
import { loadCheckoutForm } from '@/components/storefront/checkout-form-preload';
import { CartFulfillmentSection, feeLabel } from '@/components/storefront/cart-fulfillment-section';
import { CartRecommendations } from '@/components/storefront/cart-recommendations';
import { useOptionalStorefrontClientState } from '@/components/storefront/storefront-client-state-provider';
import { StorefrontCartLoading } from '@/components/storefront/storefront-tab-loading';
import {
  ComboConfigurator,
  FlexibleComboConfigurator,
} from '@/components/storefront/storefront-offers';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useCartFulfillment } from '@/hooks/use-cart-fulfillment';
import { useCartQuote, type CartFulfillmentModality } from '@/hooks/use-cart-quote';
import { formatCurrency } from '@/lib/utils';
import { formatScheduledSlotLabel } from '@/features/stores/scheduling';
import { StorefrontSchedulingProvider } from '@/components/storefront/storefront-scheduling-context';
import {
  MAX_CART_ITEM_QUANTITY,
  selectCartRevision,
  subscribeToCartStorage,
  useCartStore,
} from '@/stores/cart-store';
import type { CartItem } from '@/stores/cart-store';
import type {
  CheckoutQuoteIssueDto,
  PublicStoreSchedulingDto,
  PublicStorefrontOfferDto,
} from '@/types/storefront';

type PublicComboOffer = Extract<PublicStorefrontOfferDto, { kind: 'COMBO' | 'FLEXIBLE_COMBO' }>;

const CartItemEditor = dynamic(
  () => import('@/components/storefront/cart-item-editor').then((module) => module.CartItemEditor),
  {
    ssr: false,
    loading: () => (
      <div className="storefront-cart-editor-loading" role="status">
        <Loader2 className="animate-spin" aria-hidden="true" />
        Carregando editor do item…
      </div>
    ),
  },
);

interface CartViewProps {
  storeId: string;
  storeSlug: string;
  storeName?: string;
  logoImageUrl?: string | null;
  logoImageAssetId?: string | null;
  acceptingOrders: boolean;
  unavailableReason: string;
  /** Loja fechada pelo horário, mas aceitando agendamento: horários livres para a prévia. */
  scheduling?: PublicStoreSchedulingDto | null;
  deliveryEnabled?: boolean;
  pickupEnabled?: boolean;
  /** Entrega, retirada e bairro escolhidos na sacola; ausente mantém a escolha no checkout. */
  fulfillmentOptions?: CartFulfillmentOptions | null;
  baseHref?: string;
  checkoutHref?: string;
  quoteEndpoint?: string;
  quoteModality?: CartFulfillmentModality;
  contextLabel?: string;
  comboOffers?: PublicComboOffer[] | Promise<PublicComboOffer[]>;
  /** Sacola em janela: quem abriu mostra o título e o X, e voltar ao cardápio é fechar. */
  onClose?: () => void;
}

/** Horários lotados que a sacola pula sozinha antes de avisar o cliente. */
const MAX_FULL_SLOTS_SKIPPED = 6;

function CartComboEditor({
  comboOffers,
  editingItem,
  storeOpen,
  onClose,
}: {
  comboOffers: PublicComboOffer[] | Promise<PublicComboOffer[]>;
  editingItem: CartItem;
  storeOpen: boolean;
  onClose: () => void;
}) {
  const offers = comboOffers instanceof Promise ? use(comboOffers) : comboOffers;
  const editingCombo = offers.find((offer) => offer.id === editingItem.comboId) ?? null;

  useEffect(() => {
    if (!editingCombo) onClose();
  }, [editingCombo, onClose]);

  if (editingCombo?.kind === 'COMBO') {
    return (
      <ComboConfigurator
        offer={editingCombo}
        storeOpen={storeOpen}
        cartItem={editingItem}
        onClose={onClose}
      />
    );
  }

  if (editingCombo?.kind === 'FLEXIBLE_COMBO') {
    return (
      <FlexibleComboConfigurator
        offer={editingCombo}
        storeOpen={storeOpen}
        cartItem={editingItem}
        onClose={onClose}
      />
    );
  }

  return null;
}

const CALCULATING_LABEL = 'Calculando…';

function amountLabel(amount: number | null) {
  return amount === null ? CALCULATING_LABEL : formatCurrency(amount);
}

export function buildCartCheckoutHref(storeSlug: string) {
  return `/${storeSlug}/checkout`;
}

/** Até as ofertas chegarem, vale a dúvida: a sacola espera a resposta do servidor. */
function useOffersDependOnModality(source: boolean | Promise<boolean> | undefined) {
  const [depends, setDepends] = useState(true);
  useEffect(() => {
    let active = true;
    void Promise.resolve(source ?? true).then(
      (value) => active && setDepends(value),
      () => active && setDepends(true),
    );
    return () => {
      active = false;
    };
  }, [source]);
  return depends;
}

export function CartView({
  storeId,
  storeSlug,
  storeName = 'Loja',
  logoImageUrl = null,
  logoImageAssetId = null,
  acceptingOrders,
  unavailableReason,
  scheduling = null,
  deliveryEnabled = false,
  pickupEnabled = true,
  fulfillmentOptions = null,
  baseHref = `/${storeSlug}`,
  checkoutHref: checkoutHrefOverride,
  quoteEndpoint,
  quoteModality: quoteModalityOverride,
  contextLabel,
  comboOffers = [],
  onClose,
}: CartViewProps) {
  const items = useCartStore((state) => state.items);
  const activeStoreId = useCartStore((state) => state.storeId);
  const setStore = useCartStore((state) => state.setStore);
  const updateQuantity = useCartStore((state) => state.updateQuantity);
  const updateItem = useCartStore((state) => state.updateItem);
  const removeItem = useCartStore((state) => state.removeItem);
  const clearCart = useCartStore((state) => state.clearCart);
  const getSnapshot = useCartStore((state) => state.getSnapshot);
  const restoreSnapshot = useCartStore((state) => state.restoreSnapshot);
  const couponCode = useCartStore((state) => state.couponCode);
  const setCouponCode = useCartStore((state) => state.setCouponCode);
  const enrichItemMedia = useCartStore((state) => state.enrichItemMedia);
  const revision = useCartStore(selectCartRevision);
  const getTotal = useCartStore((state) => state.getTotal);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [cartAnnouncement, setCartAnnouncement] = useState('');
  // null = automático: abre sozinho quando o cupom salvo tem erro, mas o cliente pode fechar.
  const [couponExpanded, setCouponExpanded] = useState<boolean | null>(null);
  const [couponDraft, setCouponDraft] = useState(couponCode ?? '');
  const [couponInputError, setCouponInputError] = useState<string | null>(null);
  const shellState = useOptionalStorefrontClientState();
  const shellManagesStore = shellState?.storeId === storeId && shellState.storeSlug === storeSlug;
  const [localCartHydrated, setLocalCartHydrated] = useState(false);
  const cartHydrated = shellManagesStore ? (shellState?.hydrated ?? false) : localCartHydrated;
  const editingTriggerRef = useRef<HTMLButtonElement | null>(null);
  const couponResolutionRef = useRef<string | null>(null);
  const couponPanelId = useId();
  const couponErrorId = useId();
  const [zoneSheetOpen, setZoneSheetOpen] = useState(false);
  const chosenFulfillment = useCartFulfillment(storeId, fulfillmentOptions);
  const offersDependOnModality = useOffersDependOnModality(
    fulfillmentOptions?.offersDependOnModality,
  );
  const localTotal = getTotal();
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

  useLayoutEffect(() => {
    if (shellManagesStore) return;

    setStore(storeId, storeSlug);
    const unsubscribe = subscribeToCartStorage(storeId, storeSlug);
    let active = true;
    queueMicrotask(() => {
      if (active) setLocalCartHydrated(true);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [setStore, shellManagesStore, storeId, storeSlug]);

  const quoteModality: CartFulfillmentModality =
    quoteModalityOverride ??
    chosenFulfillment?.modality ??
    (pickupEnabled ? 'PICKUP' : deliveryEnabled ? 'DELIVERY' : 'PICKUP');
  const [skippedSlots, setSkippedSlots] = useState(0);
  const previewSlot =
    !acceptingOrders && scheduling?.available ? (scheduling.slots[skippedSlots] ?? null) : null;
  const quoteState = useCartQuote({
    storeSlug,
    items,
    revision,
    modality: quoteModality,
    couponCode,
    enabled: cartHydrated,
    quoteEndpoint,
    scheduledFor: previewSlot?.startsAt ?? null,
    deliveryZoneId: chosenFulfillment?.quoteZoneId ?? null,
    deliveryPostalCode: chosenFulfillment?.address?.postalCode ?? null,
  });
  useEffect(() => {
    if (quoteState.status !== 'success' || !quoteState.quote) return;
    enrichItemMedia(
      quoteState.quote.lines.map((line) => ({
        id: line.lineId,
        imageUrl: line.imageUrl,
        imageAssetId: line.imageAssetId,
        imageAlt: line.productName,
      })),
    );
  }, [enrichItemMedia, quoteState.quote, quoteState.status]);
  // Na janela os horários saem do cardápio, que não sabe quais já lotaram: se o
  // servidor recusar o primeiro, a prévia passa para o seguinte.
  const slotIsFull =
    onClose !== undefined &&
    previewSlot !== null &&
    skippedSlots < MAX_FULL_SLOTS_SKIPPED &&
    Boolean(scheduling?.slots[skippedSlots + 1]) &&
    quoteState.status === 'success' &&
    Boolean(quoteState.quote?.issues.some((issue) => issue.code === 'SCHEDULE_UNAVAILABLE'));
  useEffect(() => {
    if (!slotIsFull) return;
    let active = true;
    queueMicrotask(() => {
      if (active) setSkippedSlots((current) => current + 1);
    });
    return () => {
      active = false;
    };
  }, [slotIsFull]);
  const updating = quoteState.status === 'waiting' || quoteState.status === 'loading';
  // Enquanto o servidor confirma, a última resposta continua na tela com
  // os valores estimados na hora. No atual, a sacola volta aos preços guardados.
  const estimating = updating;
  const quote = estimating ? quoteState.lastQuote : quoteState.quote;
  const feeByDistance =
    chosenFulfillment?.modality === 'DELIVERY' &&
    chosenFulfillment.options.deliveryFeeMode === 'DISTANCE' &&
    chosenFulfillment.address !== null;
  // O CEP guardado não serviu para a distância: o cliente informa outro no finalizar.
  const addressRefused =
    feeByDistance &&
    Boolean(
      quote?.issues.some(
        ({ code }) => code === 'OUTSIDE_DELIVERY_AREA' || code === 'DELIVERY_ZONE_REQUIRED',
      ),
    );
  const fulfillment =
    chosenFulfillment && addressRefused
      ? { ...chosenFulfillment, feeDependsOnAddress: true }
      : chosenFulfillment;
  // A taxa da última resposta só serve se era para esta mesma entrega.
  const quotedThisDelivery =
    quote !== null &&
    quoteState.lastQuoteMatchesModality &&
    quote.deliveryZoneId === (fulfillment?.quoteZoneId ?? null);
  const estimate = estimating
    ? estimateCart({
        items,
        quote,
        quotedItems: quoteState.quotedItems,
        couponCode,
        // Ofertas não dependem do bairro: trocar de região só troca a taxa.
        deliveryFee: fulfillment && !quotedThisDelivery ? fulfillment.knownFee : undefined,
        // A taxa por distância só o servidor sabe: sem ela, o total espera.
        sameModality:
          !(feeByDistance && !quotedThisDelivery) &&
          (quoteState.lastQuoteMatchesModality ||
            (fulfillment !== null && !offersDependOnModality)),
      })
    : null;
  const quoteLines = useMemo(
    () => new Map(quote?.lines.map((line) => [line.lineId, line]) ?? []),
    [quote],
  );
  const lineIssues = useMemo(() => {
    const grouped = new Map<string, CheckoutQuoteIssueDto[]>();
    for (const issue of quote?.issues ?? []) {
      if (!issue.lineId) continue;
      grouped.set(issue.lineId, [...(grouped.get(issue.lineId) ?? []), issue]);
    }
    return grouped;
  }, [quote]);
  // Sem bairro ou sem CEP ainda não é erro: a sacola só pede o que falta.
  const issues =
    quote?.issues.filter(
      (issue) => !fulfillment || !isPendingFulfillmentIssue(issue.code, fulfillment),
    ) ?? [];
  const quoteAllowsCheckout =
    quote !== null && (fulfillment ? issues.length === 0 : quote.canCheckout);
  const globalIssues = issues.filter(
    (issue) =>
      !issue.lineId && issue.code !== 'MIN_ORDER_NOT_REACHED' && issue.code !== 'COUPON_INVALID',
  );
  const couponIssue = quote?.issues.find((issue) => issue.code === 'COUPON_INVALID') ?? null;
  const appliedCoupon =
    couponCode && quote?.coupon?.code.toUpperCase() === couponCode.toUpperCase()
      ? quote.coupon
      : null;
  const couponPending = Boolean(couponCode) && updating && !appliedCoupon;
  const couponPanelOpen = couponExpanded ?? Boolean(couponCode && couponIssue);
  const subtotal = quote?.subtotal ?? localTotal;
  const automaticDiscountWithDelivery =
    quote?.automaticDiscount ??
    quote?.adjustments
      ?.filter((adjustment) => adjustment.type !== 'COUPON')
      .reduce((sum, adjustment) => sum + adjustment.amount, 0) ??
    0;
  // Frete grátis chega como desconto; na sacola nova ele aparece na linha da entrega.
  const delivery = fulfillment && quote ? chargedDeliveryFee(quote) : null;
  const automaticDiscount = automaticDiscountWithDelivery - (delivery?.waived ?? 0);
  const couponDiscount = quote?.couponDiscount ?? appliedCoupon?.discount ?? 0;
  const discount = quote?.discount ?? 0;
  const total = quote?.total ?? subtotal;
  const shownSubtotal = estimate ? estimate.subtotal : subtotal;
  const shownTotal = estimate
    ? estimate.total
    : fulfillment?.needsZone && quote && !quote.deliveryZoneId
      ? total + fulfillment.knownFee
      : total;
  // Sem bairro, a cotação usa uma região provisória: o mínimo dela ainda não vale.
  const minOrderValue =
    fulfillment?.needsZone && fulfillmentOptions
      ? fulfillmentOptions.minOrderValue
      : (quote?.minOrderValue ?? 0);
  const missingForMinimum = !quote
    ? 0
    : estimate && estimate.subtotal !== null
      ? Math.max(0, minOrderValue - estimate.subtotal)
      : fulfillment?.needsZone
        ? Math.max(0, minOrderValue - quote.subtotal)
        : quote.missingForMinimum;
  const orderingEnabled = acceptingOrders || Boolean(previewSlot);
  const canCheckout = orderingEnabled && quoteState.status === 'success' && quoteAllowsCheckout;
  // Só trava enquanto confirma se o motivo não muda com a quantidade.
  const checkoutBlocked =
    !orderingEnabled ||
    missingForMinimum > 0 ||
    (quoteState.status === 'success' && !canCheckout) ||
    (estimating && quote !== null && !quoteAllowsCheckout && quote.missingForMinimum === 0);
  const checkoutHref = checkoutHrefOverride ?? buildCartCheckoutHref(storeSlug);
  const router = useRouter();
  const prepareCheckout =
    cartHydrated &&
    activeStoreId === storeId &&
    items.length > 0 &&
    orderingEnabled &&
    quoteModality !== 'DINE_IN' &&
    !checkoutHrefOverride;
  useEffect(() => {
    if (!prepareCheckout || !allowsPassiveProductDetailPrefetch()) return;
    const timer = setTimeout(() => {
      void loadCheckoutForm().catch(() => undefined);
      router.prefetch?.(checkoutHref);
    }, 80);
    return () => clearTimeout(timer);
  }, [prepareCheckout, checkoutHref, router]);
  const editingItem = items.find((item) => item.id === editingItemId) ?? null;
  const zoneUnavailable = globalIssues.some((issue) => issue.code === 'OUTSIDE_DELIVERY_AREA');
  const summaryCaption = fulfillment
    ? fulfillment.needsZone
      ? 'A taxa exata aparece quando você escolher o bairro.'
      : fulfillment.feeDependsOnAddress
        ? 'A taxa exata aparece quando você informar o CEP.'
        : null
    : !deliveryEnabled
      ? 'Retirada no local, sem taxa de entrega.'
      : pickupEnabled
        ? 'Você escolhe entre entrega e retirada no próximo passo.'
        : 'A taxa de entrega aparece no próximo passo.';

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setCouponDraft(couponCode ?? '');
      setCouponInputError(null);
      if (!couponCode) {
        couponResolutionRef.current = null;
      }
    });
    return () => {
      active = false;
    };
  }, [couponCode]);

  useEffect(() => {
    if (!couponCode || quoteState.status !== 'success') return;

    let announcement: string | null = null;
    if (appliedCoupon) {
      const resolution = `applied:${appliedCoupon.code}`;
      if (couponResolutionRef.current !== resolution) {
        couponResolutionRef.current = resolution;
        announcement = `Cupom ${appliedCoupon.code} aplicado.`;
      }
    } else if (couponIssue) {
      const resolution = `invalid:${couponCode}`;
      if (couponResolutionRef.current !== resolution) {
        couponResolutionRef.current = resolution;
        announcement = 'Não foi possível aplicar o cupom.';
      }
    }

    if (!announcement) return;
    const message = announcement;
    let active = true;
    queueMicrotask(() => {
      if (active) setCartAnnouncement(message);
    });
    return () => {
      active = false;
    };
  }, [appliedCoupon, couponCode, couponIssue, quoteState.status]);

  function closeItemEditor() {
    setEditingItemId(null);
    requestAnimationFrame(() => editingTriggerRef.current?.focus());
  }

  function restoreSafely(snapshot: ReturnType<typeof getSnapshot>, expectedRevision: number) {
    if (restoreSnapshot(snapshot, expectedRevision)) return true;
    toast.info('A sacola mudou depois desta ação', {
      description: 'Para proteger as alterações mais recentes, não foi possível desfazer.',
    });
    return false;
  }

  async function handleClearCart() {
    if (activeStoreId !== storeId) return false;

    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    setCartAnnouncement('Sacola esvaziada.');
    clearCart();
    toast.success('Sacola esvaziada');
    return true;
  }

  function handleContinueWithout(itemId: string, missing: MissingOptionsChoice | null) {
    if (activeStoreId !== storeId || !missing?.itemWithout) return;
    const result = updateItem(itemId, missing.itemWithout);
    if (result.status === 'quantity-limit') {
      toast.error(`A sacola aceita até ${MAX_CART_ITEM_QUANTITY} unidades do mesmo item.`);
      return;
    }
    if (result.status === 'updated') {
      setCartAnnouncement(
        `${missing.itemWithout.productName} continua na sacola sem ${missing.names.join(', ')}.`,
      );
    }
  }

  function handleRemoveItem(itemId: string, productName: string) {
    if (activeStoreId !== storeId) return;
    const snapshot = getSnapshot();
    const undoRevision = removeItem(itemId);
    setCartAnnouncement(`${productName} removido da sacola.`);
    toast(`${productName} removido`, {
      description: 'O item saiu da sua sacola.',
      action: {
        label: 'Desfazer',
        onClick: () => {
          if (restoreSafely(snapshot, undoRevision)) {
            setCartAnnouncement(`${productName} restaurado na sacola.`);
          }
        },
      },
      duration: 6000,
    });
  }

  function handleApplyCoupon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (couponPending) return;

    const normalizedCoupon = couponDraft.trim().toUpperCase();
    if (!normalizedCoupon) {
      // Campo apagado com um cupom salvo: o cliente quer tirar o cupom.
      if (couponCode) {
        handleRemoveCoupon();
        return;
      }
      setCouponInputError('Informe o código do cupom.');
      return;
    }
    if (normalizedCoupon.length > 32) {
      setCouponInputError('O cupom deve ter no máximo 32 caracteres.');
      return;
    }
    if (!/^[A-Z0-9_-]+$/.test(normalizedCoupon)) {
      setCouponInputError('O cupom contém caracteres inválidos.');
      return;
    }

    setCouponDraft(normalizedCoupon);
    setCouponInputError(null);
    couponResolutionRef.current = null;
    setCartAnnouncement(`Validando cupom ${normalizedCoupon}.`);
    if (couponCode === normalizedCoupon) {
      quoteState.retry();
      return;
    }
    setCouponCode(normalizedCoupon);
  }

  function handleRemoveCoupon() {
    if (couponPending) return;
    const removedCoupon = appliedCoupon?.code ?? couponCode;
    setCouponCode(null);
    setCouponDraft('');
    setCouponInputError(null);
    setCouponExpanded(null);
    setCartAnnouncement(removedCoupon ? `Cupom ${removedCoupon} removido.` : 'Cupom removido.');
  }

  if (!cartHydrated || activeStoreId !== storeId) {
    return <StorefrontCartLoading />;
  }

  const availabilityMessage =
    !acceptingOrders && previewSlot && scheduling ? (
      <p className="storefront-cart-summary-message" role="status">
        A loja está fechada agora. Agende o pedido: o primeiro horário livre é{' '}
        {formatScheduledSlotLabel(
          previewSlot.startsAt,
          previewSlot.endsAt,
          scheduling.timeZone,
        ).toLowerCase()}
        .
      </p>
    ) : (
      !acceptingOrders && (
        <p className="storefront-cart-summary-message" role="status">
          {unavailableReason}
        </p>
      )
    );
  const atTable = quoteModality === 'DINE_IN';
  const checkoutHint = atTable
    ? 'Nome e pagamento a seguir'
    : fulfillment
      ? fulfillment.modality === 'PICKUP'
        ? 'Retirada na loja'
        : fulfillment.zone && !fulfillment.address?.street
          ? 'Entrega no seu bairro'
          : fulfillment.feeDependsOnAddress
            ? 'Entrega · a taxa sai pelo CEP'
            : 'Entrega no seu endereço'
      : deliveryEnabled && pickupEnabled
        ? 'Entrega ou retirada a seguir'
        : deliveryEnabled
          ? 'Endereço a seguir'
          : 'Retirada na loja';

  const fulfillmentRow = fulfillment && (
    <div>
      <dt>
        {fulfillment.modality === 'PICKUP'
          ? 'Retirada na loja'
          : fulfillment.zone
            ? `Entrega · ${fulfillment.zone.name}`
            : fulfillment.needsZone
              ? 'Entrega · falta o bairro'
              : fulfillment.feeDependsOnAddress
                ? 'Entrega · falta o CEP'
                : 'Entrega'}
      </dt>
      <dd>
        {fulfillment.modality === 'PICKUP'
          ? 'Sem taxa'
          : zoneUnavailable && !estimating
            ? 'Indisponível'
            : fulfillment.feeDependsOnAddress
              ? 'No próximo passo'
              : fulfillment.needsZone && fulfillment.knownFee > 0 && !delivery?.waived
                ? `a partir de ${formatCurrency(fulfillment.knownFee)}`
                : estimating && shownTotal === null
                  ? CALCULATING_LABEL
                  : feeLabel(
                      delivery && (!estimating || quotedThisDelivery)
                        ? delivery.fee
                        : fulfillment.knownFee,
                    )}
      </dd>
    </div>
  );

  const recommendations = <CartRecommendations storeSlug={storeSlug} storeOpen={acceptingOrders} />;

  // A janela já é a região principal; `main` ali dentro seria o segundo da página.
  const Root = onClose ? 'div' : 'main';

  if (items.length === 0) {
    return (
      <Root className="storefront-cart-empty">
        <span className="sr-only" role="status" aria-live="polite">
          {cartAnnouncement}
        </span>
        <div className="storefront-cart-empty-icon">
          <ShoppingBag aria-hidden="true" />
        </div>
        {onClose ? <h2>Nenhum item por aqui ainda</h2> : <h1>Nenhum item por aqui ainda</h1>}
        <p>Dê uma olhada no cardápio — tem coisa boa esperando você.</p>
        {onClose ? (
          <Button type="button" className="storefront-primary-action" onClick={onClose}>
            Explorar cardápio
          </Button>
        ) : (
          <Button asChild className="storefront-primary-action">
            <Link href={baseHref}>
              <ArrowLeft aria-hidden="true" />
              Explorar cardápio
            </Link>
          </Button>
        )}
      </Root>
    );
  }

  return (
    <Root
      className={`storefront-cart-page ${onClose ? '' : 'storefront-content-arrival'}`}
      aria-busy={quoteState.status === 'loading'}
    >
      <span className="sr-only" role="status" aria-live="polite">
        {cartAnnouncement}
      </span>
      {!onClose && (
        <StorePurchaseHeader
          backHref={baseHref}
          backLabel="Voltar ao cardápio"
          backRestoresScroll
          title="Sua sacola"
          storeName={`${itemCount} ${itemCount === 1 ? 'item' : 'itens'} · ${storeName}`}
          logoImageUrl={logoImageUrl}
          logoImageAssetId={logoImageAssetId}
        />
      )}
      {contextLabel ? (
        <div className="storefront-cart-heading">
          <strong className="storefront-table-context">{contextLabel}</strong>
        </div>
      ) : null}

      <div className="storefront-cart-layout">
        <div className="storefront-cart-content">
          {fulfillment && (
            <CartFulfillmentSection
              fulfillment={fulfillment}
              lookupPostalCode={async (postalCode, signal) => {
                const result = await fetchQuote(
                  '/api/storefront/' +
                    encodeURIComponent(storeSlug) +
                    '/checkout/quote?context=cart',
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    signal,
                    cache: 'no-store',
                    body: JSON.stringify({
                      modality: 'DELIVERY',
                      deliveryPostalCode: postalCode,
                      items: items.map(cartItemToCheckoutLine),
                      scheduledFor: previewSlot?.startsAt,
                    }),
                  },
                );
                if (!result.ok) throw new Error();
                const data: {
                  deliveryZoneId?: string;
                  issues?: { code: string; message: string }[];
                } = await result.json();
                const zone = fulfillment.options.deliveryZones.find(
                  (z) => z.id === data.deliveryZoneId,
                );
                if (!zone)
                  return (
                    data.issues?.find((issue) => issue.code === 'OUTSIDE_DELIVERY_AREA')?.message ??
                    'Escolha seu bairro na lista.'
                  );
                if (!signal.aborted) {
                  rememberConfirmedPostalCode(storeSlug, zone.id, postalCode);
                  const typed = readVisitorMemory(storeId);
                  rememberVisitor(storeId, {
                    ...typed,
                    // Outro CEP é outro endereço: a rua digitada antes não vale para ele.
                    address:
                      postalCodeDigits(typed?.deliveryPostalCode) === postalCode
                        ? typed?.address
                        : undefined,
                    deliveryZoneId: zone.id,
                    deliveryPostalCode: formatPostalCode(postalCode),
                  });
                }
                return zone;
              }}
              confirmedFee={
                delivery && !estimating && !fulfillment.needsZone && !zoneUnavailable
                  ? delivery.fee
                  : null
              }
              freeDelivery={Boolean(delivery?.waived)}
              zoneUnavailable={zoneUnavailable && !estimating}
              sheetOpen={zoneSheetOpen}
              onSheetOpenChange={setZoneSheetOpen}
              onAnnounce={setCartAnnouncement}
            />
          )}
          <section className="storefront-cart-items" aria-labelledby="cart-items-title">
            <div className="storefront-cart-section-heading">
              <h2 id="cart-items-title">Seu pedido</h2>
              <div className="storefront-cart-heading-actions">
                <ConfirmDialog
                  portalToStorefrontTheme
                  trigger={
                    <button type="button" className="storefront-cart-clear">
                      Esvaziar<span className="sr-only"> sacola</span>
                    </button>
                  }
                  title="Esvaziar a sacola?"
                  description="Todos os itens e suas personalizações serão removidos. Esta ação não pode ser desfeita."
                  confirmLabel="Esvaziar sacola"
                  pendingLabel="Esvaziando…"
                  onConfirm={handleClearCart}
                  destructive
                />
              </div>
            </div>
            <RepeatOrderNotice storeId={storeId} />
            <div className="storefront-cart-lines">
              {items.map((item, index) => {
                const quotedLine = quoteLines.get(item.id);
                const comboPresentation =
                  item.kind === 'COMBO'
                    ? presentCartCombo(
                        item,
                        estimate
                          ? undefined
                          : quote?.offerGroups?.find((group) => group.lineId === item.id),
                        quote?.lines ?? [],
                      )
                    : null;
                const itemOfferAdjustment = quote?.adjustments?.find(
                  (adjustment) =>
                    ['PRODUCT_PROMOTION', 'QUANTITY_PROMOTION', 'BOGO'].includes(adjustment.type) &&
                    adjustment.lineId === item.id,
                );
                const itemIssues = lineIssues.get(item.id) ?? [];
                const issues = [...new Set(itemIssues.map((issue) => issue.message))];
                const missing = missingOptionsChoice(item, itemIssues);
                const displayName =
                  comboPresentation?.name ?? quotedLine?.productName ?? item.productName;
                const displayOptions =
                  comboPresentation?.components ??
                  (estimate ? undefined : quotedLine?.options) ??
                  item.selectedOptions;
                const lineEstimate = estimate?.lines.get(item.id);
                const displayUnitPrice = lineEstimate
                  ? lineEstimate.unitPrice
                  : quotedLine
                    ? quotedLine.unitPrice -
                      (itemOfferAdjustment?.amount ?? 0) / quotedLine.quantity
                    : (comboPresentation?.unitPrice ?? item.unitPrice);
                const displayTotal = lineEstimate
                  ? lineEstimate.total
                  : quotedLine
                    ? quotedLine.itemTotal - (itemOfferAdjustment?.amount ?? 0)
                    : (comboPresentation?.total ?? item.unitPrice * item.quantity);
                const priceChanged = Boolean(
                  quoteState.status === 'success' && displayUnitPrice !== item.unitPrice,
                );

                return (
                  <CartLineItem
                    key={item.id}
                    itemId={item.id}
                    displayName={displayName}
                    displayOptions={displayOptions}
                    individualComponents={item.kind === 'COMBO'}
                    displayUnitPrice={displayUnitPrice}
                    displayTotal={displayTotal}
                    quantity={item.quantity}
                    notes={item.notes}
                    imageUrl={item.imageUrl ?? quotedLine?.imageUrl ?? null}
                    imageAssetId={item.imageAssetId ?? quotedLine?.imageAssetId ?? null}
                    priority={index < 2}
                    loading={index < 2 ? 'eager' : 'lazy'}
                    priceChanged={priceChanged}
                    issues={issues}
                    missing={missing}
                    onContinueWithout={() => handleContinueWithout(item.id, missing)}
                    showEdit={
                      item.kind === 'COMBO' ||
                      item.selectedOptions.length > 0 ||
                      Boolean(item.notes)
                    }
                    onRemove={() => handleRemoveItem(item.id, displayName)}
                    onEdit={(trigger) => {
                      editingTriggerRef.current = trigger;
                      setEditingItemId(item.id);
                    }}
                    onQuantityChange={(qty) => updateQuantity(item.id, qty)}
                  />
                );
              })}
            </div>
            {onClose ? (
              <button type="button" onClick={onClose} className="storefront-cart-add-more">
                <Plus aria-hidden="true" />
                Adicionar mais itens
              </button>
            ) : (
              <Link href={baseHref} scroll={false} className="storefront-cart-add-more">
                <Plus aria-hidden="true" />
                Adicionar mais itens
              </Link>
            )}
          </section>

          {quoteState.status !== 'error' && recommendations}
          <section className="storefront-cart-coupon" aria-labelledby={`${couponPanelId}-title`}>
            {appliedCoupon ? (
              <div className="storefront-cart-coupon-applied" role="status">
                <span className="storefront-cart-coupon-icon is-success" aria-hidden="true">
                  <CheckCircle2 />
                </span>
                <div>
                  <strong id={`${couponPanelId}-title`}>Cupom {appliedCoupon.code} aplicado</strong>
                  <span>
                    {estimate
                      ? 'Recalculando o desconto…'
                      : `Você economizou ${formatCurrency(discount)}`}
                  </span>
                </div>
                <button type="button" onClick={handleRemoveCoupon} disabled={couponPending}>
                  Remover
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="storefront-cart-coupon-trigger"
                  aria-expanded={couponPanelOpen}
                  aria-controls={couponPanelId}
                  onClick={() => {
                    setCouponExpanded(!couponPanelOpen);
                    setCouponInputError(null);
                  }}
                >
                  <span className="storefront-cart-coupon-icon" aria-hidden="true">
                    <TicketPercent />
                  </span>
                  <span>
                    <strong id={`${couponPanelId}-title`}>Tenho um cupom</strong>
                  </span>
                  <ChevronDown
                    className={couponPanelOpen ? 'is-expanded' : undefined}
                    aria-hidden="true"
                  />
                </button>
                <div
                  id={couponPanelId}
                  className="storefront-cart-coupon-panel"
                  hidden={!couponPanelOpen}
                >
                  <form onSubmit={handleApplyCoupon} noValidate>
                    <label htmlFor={`${couponPanelId}-input`} className="sr-only">
                      Código do cupom
                    </label>
                    <input
                      id={`${couponPanelId}-input`}
                      value={couponDraft}
                      onChange={(event) => {
                        setCouponDraft(event.target.value.toUpperCase());
                        setCouponInputError(null);
                      }}
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={32}
                      placeholder="Digite o código"
                      aria-invalid={Boolean(couponInputError || couponIssue)}
                      aria-describedby={couponInputError || couponIssue ? couponErrorId : undefined}
                      disabled={couponPending}
                    />
                    <button type="submit" disabled={couponPending}>
                      {couponPending ? (
                        <>
                          <Loader2 className="animate-spin" aria-hidden="true" />
                          <span>Aplicando…</span>
                        </>
                      ) : (
                        'Aplicar'
                      )}
                    </button>
                  </form>
                  <div className="storefront-cart-coupon-message" aria-live="polite">
                    {couponPending ? (
                      <span className="is-loading">Validando o cupom…</span>
                    ) : couponInputError || couponIssue ? (
                      <>
                        <span id={couponErrorId} className="is-error" role="alert">
                          {couponInputError ?? couponIssue?.message}
                        </span>
                        {couponCode && couponIssue && !couponInputError ? (
                          <button
                            type="button"
                            className="storefront-cart-coupon-remove"
                            onClick={handleRemoveCoupon}
                          >
                            Remover cupom
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <span>O desconto será confirmado nos valores da sacola.</span>
                    )}
                  </div>
                </div>
              </>
            )}
          </section>

          <OfferEligibilityNotices notices={quote?.offerNotices} storeSlug={storeSlug} />

          {quoteState.status === 'error' && (
            <div className="storefront-cart-notice is-error" role="alert">
              <span>{quoteState.error}</span>
            </div>
          )}
          {globalIssues.map((issue) => (
            <div
              key={`${issue.code}-${issue.message}`}
              className="storefront-cart-notice"
              role="alert"
            >
              {issue.message}
            </div>
          ))}
          {quote && missingForMinimum > 0 && (
            <div className="storefront-cart-minimum" role="status">
              <div>
                <strong>Faltam {formatCurrency(missingForMinimum)} para o pedido mínimo</strong>
                <span>
                  Pedido mínimo
                  {fulfillment?.modality === 'DELIVERY' &&
                  fulfillment.zone &&
                  minOrderValue > fulfillment.options.minOrderValue
                    ? ` em ${fulfillment.zone.name}`
                    : ''}
                  : {formatCurrency(minOrderValue)}
                </span>
              </div>
              <progress
                value={minOrderValue - missingForMinimum}
                max={minOrderValue}
                aria-label="Progresso para atingir o pedido mínimo"
              />
            </div>
          )}
        </div>

        <aside
          className="storefront-cart-summary"
          aria-labelledby="cart-summary-title"
          data-cart-summary
          tabIndex={-1}
        >
          <h2 id="cart-summary-title">Resumo</h2>
          <dl>
            <div>
              <dt>Subtotal</dt>
              <dd>{amountLabel(shownSubtotal)}</dd>
            </div>
            {automaticDiscount > 0 && (
              <div className="is-discount">
                <dt>Economia automática</dt>
                <dd>{estimate ? CALCULATING_LABEL : `− ${formatCurrency(automaticDiscount)}`}</dd>
              </div>
            )}
            {appliedCoupon && couponDiscount > 0 && (
              <div className="is-discount">
                <dt>Cupom {appliedCoupon.code}</dt>
                <dd>{estimate ? CALCULATING_LABEL : `− ${formatCurrency(couponDiscount)}`}</dd>
              </div>
            )}
            {fulfillmentRow}
            <div className="is-total">
              <dt>
                {fulfillment
                  ? fulfillment.needsZone
                    ? 'Total a partir de'
                    : fulfillment.feeDependsOnAddress || (zoneUnavailable && !estimating)
                      ? 'Total sem a entrega'
                      : 'Total'
                  : 'Total'}
              </dt>
              <dd aria-live={fulfillment ? 'polite' : undefined}>{amountLabel(shownTotal)}</dd>
            </div>
          </dl>

          <div className="storefront-cart-bar">
            {availabilityMessage}
            {quoteState.status === 'error' ? (
              <Button
                type="button"
                className="storefront-primary-action storefront-cart-recalculate"
                data-cart-summary-action
                onClick={quoteState.retry}
              >
                <RefreshCw aria-hidden="true" />
                Tentar novamente
              </Button>
            ) : zoneUnavailable && !estimating ? (
              <Button
                type="button"
                className="storefront-primary-action"
                data-cart-summary-action
                onClick={() => setZoneSheetOpen(true)}
              >
                Escolher outro bairro
              </Button>
            ) : checkoutBlocked ? (
              <Button
                type="button"
                className="storefront-primary-action"
                data-cart-summary-action
                disabled
              >
                {!orderingEnabled
                  ? 'Indisponível agora'
                  : missingForMinimum > 0
                    ? `Faltam ${formatCurrency(missingForMinimum)}`
                    : couponIssue
                      ? 'Revise o cupom'
                      : 'Revise a sacola'}
              </Button>
            ) : fulfillment?.needsZone ? (
              <Button
                type="button"
                className="storefront-primary-action storefront-cart-continue"
                data-cart-summary-action
                onClick={() => setZoneSheetOpen(true)}
              >
                <span className="storefront-cart-continue-copy">
                  <strong>Escolher o bairro</strong>
                  <span>Use o CEP ou escolha na lista</span>
                </span>
                <ChevronRight aria-hidden="true" />
              </Button>
            ) : (
              <CartCheckoutLink
                href={checkoutHref}
                label={acceptingOrders ? 'Continuar' : 'Agendar pedido'}
                hint={checkoutHint}
                amount={shownTotal === null ? null : formatCurrency(shownTotal)}
                updating={updating}
                onContinue={fulfillment?.handOff}
                prepare={atTable ? undefined : loadCheckoutForm}
              />
            )}
          </div>
          {(atTable || summaryCaption) && (
            <p className="storefront-cart-summary-caption">
              {atTable ? 'A equipe leva o pedido até a sua mesa.' : summaryCaption}
            </p>
          )}
        </aside>
      </div>
      {editingItem && editingItem.kind !== 'COMBO' && (
        <StorefrontSchedulingProvider canSchedule={Boolean(previewSlot)}>
          <CartItemEditor
            key={editingItem.id}
            storeSlug={storeSlug}
            item={editingItem}
            storeOpen={acceptingOrders}
            onClose={closeItemEditor}
          />
        </StorefrontSchedulingProvider>
      )}
      {editingItem?.kind === 'COMBO' && (
        <Suspense
          fallback={
            <div className="storefront-cart-editor-loading" role="status">
              Carregando opções do combo…
            </div>
          }
        >
          <CartComboEditor
            key={editingItem.id}
            comboOffers={comboOffers}
            editingItem={editingItem}
            storeOpen={acceptingOrders}
            onClose={closeItemEditor}
          />
        </Suspense>
      )}
    </Root>
  );
}

function CartLineItem({
  itemId,
  displayName,
  displayOptions,
  individualComponents,
  displayUnitPrice,
  displayTotal,
  quantity,
  notes,
  imageUrl,
  imageAssetId,
  priority,
  loading,
  priceChanged,
  issues,
  missing,
  onContinueWithout,
  showEdit,
  onRemove,
  onEdit,
  onQuantityChange,
}: {
  itemId: string;
  displayName: string;
  displayOptions: { name: string }[];
  individualComponents: boolean;
  displayUnitPrice: number;
  displayTotal: number | null;
  quantity: number;
  notes: string | null | undefined;
  imageUrl: string | null;
  imageAssetId: string | null;
  priority: boolean;
  loading: 'eager' | 'lazy';
  priceChanged: boolean;
  issues: string[];
  /** Adicionais que acabaram: o cliente segue sem eles ou troca o item. */
  missing: MissingOptionsChoice | null;
  onContinueWithout: () => void;
  /** Mostra "Editar"; sem ele, tocar na linha continua abrindo o item. */
  showEdit: boolean;
  onRemove: () => void;
  onEdit?: (trigger: HTMLButtonElement) => void;
  onQuantityChange: (qty: number) => void;
}) {
  return (
    <article className={`storefront-cart-line ${issues.length > 0 ? 'has-issue' : ''}`}>
      <div className="storefront-cart-line-media">
        <ProductImage
          name={displayName}
          imageUrl={imageUrl}
          imageAssetId={imageAssetId}
          sizes="56px"
          width={112}
          priority={priority}
          loading={loading}
        />
      </div>

      <div className="storefront-cart-line-body">
        <div
          className="storefront-cart-line-row"
          {...(onEdit && showEdit
            ? {
                // O botão "Editar" atende teclado e leitor de tela.
                onClick: (event: React.MouseEvent<HTMLDivElement>) => {
                  const button = event.currentTarget.parentElement?.querySelector('button.is-edit');
                  if (button instanceof HTMLButtonElement) onEdit(button);
                },
              }
            : onEdit
              ? {
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': `Editar ${displayName}`,
                  onClick: (event: React.MouseEvent<HTMLDivElement>) =>
                    onEdit(event.currentTarget as unknown as HTMLButtonElement),
                  onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onEdit(event.currentTarget as unknown as HTMLButtonElement);
                    }
                  },
                }
              : {})}
        >
          <div className="storefront-cart-line-info">
            <h3>{displayName}</h3>
            {displayOptions.length > 0 &&
              (individualComponents ? (
                <ul aria-label="Itens do combo">
                  {displayOptions.map((option, index) => (
                    <li key={index}>{option.name}</li>
                  ))}
                </ul>
              ) : (
                <p>{displayOptions.map((option) => option.name).join(' · ')}</p>
              ))}
            {notes && <p className="is-note">“{notes}”</p>}
            {priceChanged && <em>Preço atualizado</em>}
          </div>
          <div className="storefront-cart-line-end">
            <strong>{amountLabel(displayTotal)}</strong>
            {quantity > 1 && (
              <span className="storefront-cart-line-unit">
                {Number.isInteger(displayUnitPrice)
                  ? `${formatCurrency(displayUnitPrice)} cada`
                  : 'com desconto'}
              </span>
            )}
          </div>
        </div>

        <div className="storefront-cart-line-controls">
          <div className="storefront-cart-quantity">
            <button
              type="button"
              className={['is-decrease', quantity <= 1 && 'is-remove'].filter(Boolean).join(' ')}
              aria-label={
                quantity <= 1
                  ? `Remover ${displayName} da sacola`
                  : `Diminuir quantidade de ${displayName}`
              }
              onClick={() => (quantity <= 1 ? onRemove() : onQuantityChange(quantity - 1))}
            >
              {quantity <= 1 ? <Trash2 aria-hidden="true" /> : <Minus aria-hidden="true" />}
            </button>
            <output aria-live="polite" aria-label={`Quantidade de ${displayName}`}>
              {quantity}
            </output>
            <button
              type="button"
              className="is-increase"
              aria-label={`Aumentar quantidade de ${displayName}`}
              aria-describedby={
                quantity >= MAX_CART_ITEM_QUANTITY ? `cart-quantity-limit-${itemId}` : undefined
              }
              onClick={() => onQuantityChange(quantity + 1)}
              disabled={quantity >= MAX_CART_ITEM_QUANTITY}
            >
              <Plus aria-hidden="true" />
            </button>
          </div>
          {showEdit && onEdit && (
            <button
              type="button"
              className="is-edit"
              aria-label={`Editar ${displayName}`}
              onClick={(event) => onEdit(event.currentTarget)}
            >
              Editar
            </button>
          )}
        </div>
      </div>

      {quantity >= MAX_CART_ITEM_QUANTITY && (
        <p
          id={`cart-quantity-limit-${itemId}`}
          className="storefront-cart-line-issue"
          role="status"
        >
          Limite de {MAX_CART_ITEM_QUANTITY} unidades.
        </p>
      )}
      {issues.map((issue) => (
        <p key={issue} className="storefront-cart-line-issue" role="alert">
          {issue}
        </p>
      ))}
      {missing && (
        <div className="storefront-cart-line-missing">
          {missing.itemWithout && (
            <button type="button" className="is-continue" onClick={onContinueWithout}>
              Seguir sem {new Intl.ListFormat('pt-BR').format(missing.names)} ·{' '}
              {formatCurrency(missing.itemWithout.unitPrice * quantity)}
            </button>
          )}
          {missing.canSwap && onEdit ? (
            <button type="button" onClick={(event) => onEdit(event.currentTarget)}>
              Trocar item
            </button>
          ) : (
            <button type="button" onClick={onRemove}>
              Tirar da sacola
            </button>
          )}
        </div>
      )}
    </article>
  );
}
