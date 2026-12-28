'use client';

import {
  AlertCircle,
  ArrowRight,
  BadgePercent,
  Check,
  ChevronRight,
  Copy,
  History,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  PackageOpen,
  Plus,
  ShoppingBag,
  Trash2,
  Truck,
  Utensils,
  WifiOff,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';

import { selectedOptionIdsCharge } from '@/domain/catalog/option-pricing';
import { applySelectedPizzaSize } from '@/domain/catalog/pizza-sizes';
import {
  CustomerStaffNotes,
  type CustomerStaffProfile,
} from '@/components/shared/customer-staff-notes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { usePosChrome } from '@/components/dashboard/pos-chrome';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useOrderRealtime } from '@/hooks/use-order-realtime';
import { formatPhoneInput, normalizePhone, validateBrazilianPhone } from '@/lib/brazil';
import { buildStaticPixPayload } from '@/lib/pix/br-code';
import { formatCurrency } from '@/lib/utils';
import type {
  PosDraftIntentInput,
  PosManualDiscountInput,
  PosOrderInput,
  PosQuoteInput,
} from '@/schemas/pos';
import type { CheckoutQuoteDto } from '@/types/storefront';
import { cn } from '@/lib/utils';

import {
  createPosOrderAction as rawCreatePosOrderAction,
  discardPosDraftAction as rawDiscardPosDraftAction,
  findPosLoyaltyCustomerAction as rawFindPosLoyaltyCustomerAction,
  getPosOperationalOverviewAction as rawGetPosOperationalOverviewAction,
  listOpenPosDraftsAction as rawListOpenPosDraftsAction,
  lookupPosCustomerAction as rawLookupPosCustomerAction,
  quotePosOrderAction as rawQuotePosOrderAction,
  repeatPosOrderAction as rawRepeatPosOrderAction,
  resumePosDraftAction as rawResumePosDraftAction,
  savePosDraftAction as rawSavePosDraftAction,
} from '../actions';
import { PosLoyaltyCard, type PosLoyaltyCustomer } from './pos-loyalty-card';
import {
  PosPixQr,
  type PosAutoPrint,
  type PosPrintableOrder,
  posPrintSheets,
  type PosPrintTarget,
} from './pos-print';
import { PosDraftsSheet, PosRecentOrdersSheet } from './pos-order-sheets';
import { DISCOUNT_REASON_LABEL, PosSettingsDialog } from './pos-settings-dialog';
import { PosShortcutsDialog } from './pos-shortcuts-dialog';
import { OfferDialog } from './offer-dialog';
import { PosSuccess, type PosSentOrder } from './pos-success';
import { PosMenu } from './pos-menu';
import { PosProductPicker } from './pos-product-picker';
import { PosChoiceDialog } from './pos-choice-dialog';
import { PosSubmissionStatus } from './pos-submission-status';
import { ProductDialog } from './product-dialog';
import { runOrderQuery } from '@/features/orders/query-client';
import { readPaperWidth, rememberPaperWidth, type PaperWidth } from '@/features/printing/paper';
import { printThermal } from '@/features/printing/thermal-print';
import { CashMovementSheet } from '@/features/store-day/components/cash-movement-sheet';
import { addCartLine, describeCartLine, replaceCartLine, type PosCartLine } from '../pos-cart';
import {
  claimPosTab,
  listPosCarts,
  listPosSubmissions,
  onPosSignedOut,
  openPosTabs,
  purgePosDevice,
  removePosCart,
  savePosCart,
  type PosCartCopy,
  type PosSubmission,
} from '../pos-device-store';
import { usePosSubmission } from '../use-pos-submission';
import {
  countLabel,
  isIncompletePostalCode,
  isInvalidPosMoney,
  isPosNetworkError,
  parsePosMoneyToCents,
  posBlockingMessages,
  withNetworkGuard,
} from '../pos-client-utils';
import type { Offer, PosDraftSummary, Product, Workspace } from '../pos-types';

// Toda chamada ao servidor passa pela guarda: sem internet vira erro visível,
// nunca um "carregando" eterno.
const createPosOrderAction = withNetworkGuard(rawCreatePosOrderAction);
const discardPosDraftAction = withNetworkGuard(rawDiscardPosDraftAction);
const findPosLoyaltyCustomerAction = withNetworkGuard(rawFindPosLoyaltyCustomerAction);
const getPosOperationalOverviewAction = withNetworkGuard(rawGetPosOperationalOverviewAction);
const listOpenPosDraftsAction = withNetworkGuard(rawListOpenPosDraftsAction);
const lookupPosCustomerAction = withNetworkGuard(rawLookupPosCustomerAction);
const quotePosOrderAction = withNetworkGuard(rawQuotePosOrderAction);
const repeatPosOrderAction = withNetworkGuard(rawRepeatPosOrderAction);
const resumePosDraftAction = withNetworkGuard(rawResumePosDraftAction);
const savePosDraftAction = withNetworkGuard(rawSavePosDraftAction);

const PAID_NOW_STORAGE_KEY = 'pedidolocal:pos-paid-now';

const PAYMENT_METHOD_LABEL = {
  PIX: 'Pix',
  CASH: 'Dinheiro',
  CARD_ON_DELIVERY: 'Cartão na entrega',
  CARD_IN_PERSON: 'Cartão',
} as const;

const AUTO_PRINT_STORAGE_KEY = 'pedidolocal:pos-autoprint';

type CartLine = PosCartLine;
type PosReplacement =
  { kind: 'draft'; draftId: string } | { kind: 'order'; orderId: string; keepCustomer: boolean };
interface CustomerLookup {
  id: string;
  name: string;
  phone: string;
  completedOrders: number;
  totalSpent: number;
  lastOrderAt: Date | string | null;
  classification: 'NEW' | 'RECURRING' | 'LAPSED' | null;
  mostOrderedProductName: string | null;
  mostOrderedCount: number;
  profile?: CustomerStaffProfile;
  v2Enabled: boolean;
  usualOrder: { orderId: string; occurrences: number; summary: string } | null;
  addresses: Array<{
    id: string;
    label: 'HOME' | 'WORK' | 'OTHER';
    street: string;
    number: string;
    complement: string | null;
    neighborhood: string;
    city: string;
    state: string;
    zipCode: string | null;
    reference: string | null;
    deliveryZoneId: string | null;
  }>;
}

interface PosQuoteData {
  quote: CheckoutQuoteDto;
  availabilityWarning: string | null;
}

const EMPTY_ADDRESS = {
  customerAddressId: undefined as string | undefined,
  deliveryZoneId: '',
  postalCode: '',
  street: '',
  number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
  reference: '',
  label: 'OTHER' as 'HOME' | 'WORK' | 'OTHER',
};

function stripCartMetadata(lines: CartLine[]): PosQuoteInput['items'] {
  return lines.map(({ label, displayPrice, ...line }) => {
    void label;
    void displayPrice;
    return line;
  });
}

const parseCurrencyToCents = parsePosMoneyToCents;

const formatClock = (at: number) =>
  new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function parsePercentageToBasisPoints(value: string) {
  const amount = Number(value.trim().replace(',', '.'));
  return Number.isFinite(amount) && amount > 0 && amount <= 100
    ? Math.round(amount * 100)
    : undefined;
}

export function PosWorkspace({
  initialData,
  initialTableId,
}: {
  initialData: Workspace;
  /** Mesa escolhida no Salão, para lançar um pedido direto nela. */
  initialTableId?: string;
}) {
  const modalityEnabled = (value: 'PICKUP' | 'DELIVERY' | 'DINE_IN') =>
    value === 'PICKUP'
      ? Boolean(initialData.settings?.pickupEnabled)
      : value === 'DELIVERY'
        ? Boolean(initialData.settings?.deliveryEnabled)
        : initialData.capabilities.canUseDiningRoom;
  // Abre na primeira modalidade que a loja realmente usa.
  const firstModality =
    (['PICKUP', 'DINE_IN', 'DELIVERY'] as const).find(modalityEnabled) ?? 'PICKUP';
  const presetTableId =
    initialData.capabilities.canUseDiningRoom &&
    initialData.tables.some((table) => table.id === initialTableId)
      ? initialTableId
      : undefined;
  const [modality, setModality] = useState<'PICKUP' | 'DELIVERY' | 'DINE_IN'>(
    presetTableId ? 'DINE_IN' : firstModality,
  );
  const [cart, setCart] = useState<CartLine[]>([]);
  const [productDialog, setProductDialog] = useState<Product | null>(null);
  const [editingLine, setEditingLine] = useState<CartLine | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [pixCopied, setPixCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const cartHeadingRef = useRef<HTMLHeadingElement>(null);
  const cartUnits = cart.reduce((sum, line) => sum + line.quantity, 0);
  const [offerDialog, setOfferDialog] = useState<Offer | null>(null);
  const [customerId, setCustomerId] = useState<string | undefined>();
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerLookup, setCustomerLookup] = useState<CustomerLookup | null>(null);
  const [customerResults, setCustomerResults] = useState<CustomerLookup[]>([]);
  const [lookupState, setLookupState] = useState<'idle' | 'loading' | 'not-found' | 'error'>(
    'idle',
  );
  const [lookupError, setLookupError] = useState<string | null>(null);
  // Dono do telefone digitado e o prêmio escolhido, quando a loja usa prêmio no balcão.
  const [loyaltyLookup, setLoyaltyLookup] = useState<{
    phone: string;
    customer: PosLoyaltyCustomer | null;
  } | null>(null);
  const [loyaltyRewardId, setLoyaltyRewardId] = useState<string | undefined>();
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [tableId, setTableId] = useState<string | undefined>(presetTableId);
  // O cupom só vale (e só recalcula) quando o operador confirma: sair do campo,
  // Enter ou "Aplicar". Código pela metade não mostra erro vermelho.
  const [couponCode, setCouponCode] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const lookupRequestRef = useRef(0);
  const [orderNotes, setOrderNotes] = useState('');
  const [saveCustomerData, setSaveCustomerData] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<
    'PIX' | 'CASH' | 'CARD_ON_DELIVERY' | 'CARD_IN_PERSON' | ''
  >('');
  // Forma marcada pela tela no começo do pedido. Depois de marcada, não troca sozinha.
  const [startingMethod, setStartingMethod] = useState<typeof paymentMethod>('');
  // null = segue o padrão do terminal (balcão começa em "Pago agora").
  const [paidNow, setPaidNow] = useState<boolean | null>(null);
  const [paidNowDefault, setPaidNowDefault] = useState(true);
  const [changeFor, setChangeFor] = useState('');
  const [manualDiscountMode, setManualDiscountMode] = useState<'FIXED' | 'PERCENTAGE'>('FIXED');
  const [manualDiscountValue, setManualDiscountValue] = useState('');
  const [manualDiscountReason, setManualDiscountReason] = useState<
    'COURTESY' | 'SERVICE_RECOVERY' | 'NEGOTIATED' | 'OTHER'
  >('COURTESY');
  const [manualDiscountNote, setManualDiscountNote] = useState('');
  const [showManualDiscount, setShowManualDiscount] = useState(false);
  const [drafts, setDrafts] = useState<PosDraftSummary[]>([]);
  const [activeDraft, setActiveDraft] = useState<{ id: string; version: number } | null>(null);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [cashOpen, setCashOpen] = useState(false);
  const [recentsOpen, setRecentsOpen] = useState(false);
  const [operationState, setOperationState] = useState<'idle' | 'loading'>('idle');
  const [operationError, setOperationError] = useState<string | null>(null);
  const chrome = usePosChrome();
  const [selectedTerminalId, setSelectedTerminalId] = useState('');
  const [operations, setOperations] = useState(initialData.operations);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quote, setQuote] = useState<PosQuoteData>();
  const [quotedIntentKey, setQuotedIntentKey] = useState<string | null>(null);
  const [quoteState, setQuoteState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteRevision, setQuoteRevision] = useState(0);
  const [submitState, setSubmitState] = useState<'idle' | 'loading'>('idle');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<PosSentOrder | null>(null);
  const [paper, setPaper] = useState<PaperWidth>('80');
  const [autoPrint, setAutoPrint] = useState<PosAutoPrint>('none');
  const autoPrintedRef = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const draftVersionUnknownRef = useRef(false);
  const pendingHoldDraftIdRef = useRef<string | null>(null);
  const [online, setOnline] = useState(true);
  const deviceScope = useMemo(
    () => ({ storeId: initialData.store.id, userId: initialData.userId }),
    [initialData.store.id, initialData.userId],
  );
  // Nome desta aba. Vazio até a tela saber se há um pedido para trazer de volta.
  const [tabId, setTabId] = useState('');
  // Pedido que ficou numa aba já fechada.
  const [leftover, setLeftover] = useState<PosCartCopy | null>(null);
  // Retomar ou Repetir com um pedido já montado: espera a escolha da pessoa.
  const [replacing, setReplacing] = useState<PosReplacement | null>(null);
  const submission = usePosSubmission({
    scope: deviceScope,
    send: createPosOrderAction,
    onSent: handleOrderSent,
    onReleased: handleOrderReleased,
  });
  const locked = !tabId || submission.phase !== 'idle' || submitState === 'loading';

  // Cada aparelho (terminal) lembra a última escolha de recebimento no balcão.
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      try {
        const remembered = window.localStorage.getItem(PAID_NOW_STORAGE_KEY);
        if (remembered === '0') setPaidNowDefault(false);
      } catch {
        // Sem armazenamento: fica o padrão "Pago agora".
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  function choosePaidNow(value: boolean) {
    setPaidNow(value);
    if (modality === 'DELIVERY') return;
    setPaidNowDefault(value);
    try {
      window.localStorage.setItem(PAID_NOW_STORAGE_KEY, value ? '1' : '0');
    } catch {
      // Sem armazenamento: vale só para este pedido.
    }
  }

  useEffect(() => {
    const update = () => setOnline(window.navigator.onLine);
    const reconnect = () => {
      update();
      // Volta da internet: refaz a cotação que pode ter falhado.
      setQuoteRevision((value) => value + 1);
    };
    const initial = window.setTimeout(update, 0);
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', update);
    return () => {
      window.clearTimeout(initial);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const remembered = window.localStorage.getItem('pedidolocal:pos-terminal');
      const activeTerminals = operations.terminals.filter((terminal) => terminal.isActive);
      const selected = activeTerminals.some((terminal) => terminal.id === remembered)
        ? remembered!
        : (activeTerminals[0]?.id ?? '');
      setSelectedTerminalId(selected);
      void refreshDrafts();
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [operations.terminals]);

  const availablePaymentMethods = useMemo(() => {
    const settings = initialData.settings;
    if (!settings) return [] as Array<{ value: Exclude<typeof paymentMethod, ''>; label: string }>;
    const methods: Array<{ value: Exclude<typeof paymentMethod, ''>; label: string }> = [];
    if (settings.acceptsCash)
      methods.push({
        value: 'CASH',
        label: modality === 'DELIVERY' ? 'Dinheiro na entrega' : 'Dinheiro',
      });
    if (modality === 'DELIVERY' && settings.acceptsCardOnDelivery) {
      methods.push({ value: 'CARD_ON_DELIVERY', label: 'Cartão na entrega' });
    }
    if (modality !== 'DELIVERY' && settings.acceptsCardInPerson) {
      methods.push({ value: 'CARD_IN_PERSON', label: 'Cartão' });
    }
    if (settings.acceptsPix && settings.pixKey && settings.pixKeyType) {
      methods.push({ value: 'PIX', label: 'Pix' });
    }
    return methods;
  }, [initialData.settings, modality]);
  const methodAvailable = (value: string) =>
    availablePaymentMethods.some((method) => method.value === value);
  const firstMethod = availablePaymentMethods[0]?.value ?? '';
  if (
    !paymentMethod &&
    startingMethod !== firstMethod &&
    (!startingMethod || (cart.length === 0 && !methodAvailable(startingMethod)))
  ) {
    setStartingMethod(firstMethod);
  }
  const chosenPaymentMethod = paymentMethod || startingMethod;
  // Forma desligada no meio da venda (ou que não vale para este tipo de pedido):
  // desmarca e avisa, sem escolher outra pela pessoa.
  const activePaymentMethod = methodAvailable(chosenPaymentMethod) ? chosenPaymentMethod : '';
  const unavailableMethodLabel =
    chosenPaymentMethod && !activePaymentMethod ? PAYMENT_METHOD_LABEL[chosenPaymentMethod] : null;
  const activePaidNow =
    initialData.capabilities.canConfirmPayment &&
    (modality !== 'DELIVERY' || activePaymentMethod === 'PIX') &&
    (paidNow ?? (modality !== 'DELIVERY' && paidNowDefault));
  const manualDiscount = useMemo<PosManualDiscountInput | undefined>(() => {
    if (!showManualDiscount || !initialData.capabilities.canApplyManualDiscount) return undefined;
    const value =
      manualDiscountMode === 'FIXED'
        ? parseCurrencyToCents(manualDiscountValue)
        : parsePercentageToBasisPoints(manualDiscountValue);
    if (!value || (manualDiscountReason === 'OTHER' && manualDiscountNote.trim().length < 3)) {
      return undefined;
    }
    return {
      mode: manualDiscountMode,
      value,
      reasonCode: manualDiscountReason,
      reasonNote: manualDiscountReason === 'OTHER' ? manualDiscountNote.trim() : undefined,
    };
  }, [
    initialData.capabilities.canApplyManualDiscount,
    manualDiscountMode,
    manualDiscountNote,
    manualDiscountReason,
    manualDiscountValue,
    showManualDiscount,
  ]);
  const phoneComplete = validateBrazilianPhone(customerPhone);
  const phoneIncomplete = customerPhone.trim() !== '' && !phoneComplete;
  const loyaltyPhone =
    initialData.capabilities.canUseLoyaltyReward && modality !== 'DINE_IN' && phoneComplete
      ? normalizePhone(customerPhone)
      : null;
  const loyaltyCustomer =
    loyaltyPhone && loyaltyLookup?.phone === loyaltyPhone ? loyaltyLookup.customer : null;
  const orderCustomerId = customerId ?? loyaltyCustomer?.customerId;
  const orderRewardId = loyaltyPhone ? loyaltyRewardId : undefined;
  useEffect(() => {
    if (!loyaltyPhone) return;
    let cancelled = false;
    void findPosLoyaltyCustomerAction(loyaltyPhone).then((result) => {
      // Sem resposta, o pedido segue normal, só sem oferecer o prêmio.
      if (cancelled || !result.success) return;
      setLoyaltyLookup({ phone: loyaltyPhone, customer: result.data });
      const name = result.data?.name;
      if (name) setCustomerName((current) => (current.trim() ? current : name));
    });
    return () => {
      cancelled = true;
    };
  }, [loyaltyPhone]);
  const quoteIntent = useMemo<PosQuoteInput>(
    () => ({
      modality,
      diningTableId: modality === 'DINE_IN' ? tableId : undefined,
      customerId: orderCustomerId,
      customerName,
      customerPhone,
      deliveryAddress: modality === 'DELIVERY' ? address : undefined,
      items: stripCartMetadata(cart),
      couponCode: couponCode.trim() || undefined,
      manualDiscount,
      loyaltyRewardId: orderRewardId,
      notes: orderNotes,
    }),
    [
      address,
      cart,
      couponCode,
      customerName,
      customerPhone,
      modality,
      manualDiscount,
      orderCustomerId,
      orderNotes,
      orderRewardId,
      tableId,
    ],
  );
  const cartIsEmpty = cart.length === 0;

  const cartIsEmptyRef = useRef(true);
  useEffect(() => {
    cartIsEmptyRef.current = cartIsEmpty;
  }, [cartIsEmpty]);

  // Abertura do PDV: primeiro resolve um envio sem resposta, depois traz de
  // volta o pedido desta aba ou oferece o que ficou numa aba fechada.
  useEffect(() => {
    let cancelled = false;
    let release: () => void = () => undefined;
    void claimPosTab().then(async (tab) => {
      if (cancelled) return tab.release();
      release = tab.release;
      purgePosDevice();
      const own = listPosCarts(deviceScope).find((copy) => copy.tabId === tab.tabId);
      if (own) {
        cartIsEmptyRef.current = false;
        restoreCopy(own);
      }
      setTabId(tab.tabId);
      await openWaiting(tab.tabId, true);
    });
    const stopListening = onPosSignedOut(() => {
      resetForNextOrder();
      window.setTimeout(() => window.location.reload(), 1_500);
    });
    return () => {
      cancelled = true;
      release();
      stopListening();
    };
    // Só na abertura do PDV.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Envio sem resposta desta aba ou de uma aba fechada; sem nenhum, o pedido que ficou aberto. */
  async function openWaiting(ownTabId: string, offerLeftover: boolean) {
    const isOpen = await openPosTabs();
    const pending = listPosSubmissions(deviceScope).find(
      (entry) =>
        entry.tabId === ownTabId ||
        (cartIsEmptyRef.current &&
          (isOpen ? !isOpen(entry.tabId) : Date.now() - entry.lastAt > 120_000)),
    );
    if (pending) return submission.resume(pending);
    if (!offerLeftover || !cartIsEmptyRef.current || !isOpen) return;
    setLeftover(
      listPosCarts(deviceScope).find((copy) => copy.tabId !== ownTabId && !isOpen(copy.tabId)) ??
        null,
    );
  }

  function takeLeftover(copy: PosCartCopy) {
    setLeftover(null);
    const current = listPosCarts(deviceScope).find((entry) => entry.tabId === copy.tabId);
    if (!current) {
      setOperationError('Este pedido já foi aberto em outra aba.');
      return;
    }
    removePosCart(deviceScope, copy.tabId);
    restoreCopy(current);
  }

  /** Traz o pedido de volta com os preços de agora e diz o que mudou. */
  function restoreCopy(copy: PosCartCopy) {
    const restored = restoreDraftIntent(copy.intent);
    setAddress({ ...EMPTY_ADDRESS, ...copy.address, postalCode: copy.address.postalCode ?? '' });
    setTableId(copy.tableId);
    setActiveDraft(copy.activeDraft);
    const changes = copy.lines.flatMap((line) => {
      const now = restored.find((entry) => entry.lineId === line.lineId);
      if (!now) return [`${line.label} saiu do cardápio e foi tirado do pedido.`];
      const product =
        now.kind === 'COMBO'
          ? null
          : initialData.products.find((candidate) => candidate.id === now.productId);
      if (product && (product.isSoldOut || !product.isAvailable)) {
        return [`${line.label} acabou hoje.`];
      }
      return now.displayPrice !== line.price
        ? [
            `${line.label} mudou de preço: era ${formatCurrency(line.price)}, agora ${formatCurrency(now.displayPrice)}.`,
          ]
        : [];
    });
    if (changes.length > 0) setOperationError([...new Set(changes)].join(' '));
  }

  function buildCopy(draft: typeof activeDraft): PosCartCopy {
    return {
      tabId,
      savedAt: Date.now(),
      intent: {
        ...quoteIntent,
        paymentMethod: chosenPaymentMethod || undefined,
        paidNow: activePaidNow,
        changeFor: activePaymentMethod === 'CASH' ? parseCurrencyToCents(changeFor) : undefined,
        saveCustomerData,
      },
      address,
      tableId,
      activeDraft: draft,
      lines: cart.map((line) => ({
        lineId: line.lineId,
        label: line.label,
        price: line.displayPrice,
      })),
    };
  }

  // O pedido em montagem fica guardado no aparelho: recarregar, fechar a aba ou
  // ficar sem internet não perde o que já foi lançado.
  useEffect(() => {
    if (!tabId || success) return;
    if (cart.length === 0) removePosCart(deviceScope, tabId);
    else savePosCart(deviceScope, buildCopy(activeDraft));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeDraft,
    activePaidNow,
    address,
    cart,
    changeFor,
    chosenPaymentMethod,
    deviceScope,
    quoteIntent,
    saveCustomerData,
    success,
    tabId,
    tableId,
  ]);
  const deliveryFeeMode = initialData.settings?.deliveryFeeMode ?? 'ZONES';
  const postalCodeIncomplete =
    modality === 'DELIVERY' && isIncompletePostalCode(address.postalCode);
  // Nome, observação e telefone pela metade não mudam o preço: ficam fora da
  // chave da cotação, para o total não piscar a cada letra digitada.
  const pricingKey = useMemo(
    () =>
      JSON.stringify({
        ...quoteIntent,
        customerName: undefined,
        notes: undefined,
        customerPhone: phoneComplete ? customerPhone : '',
      }),
    [customerPhone, phoneComplete, quoteIntent],
  );
  const latestQuoteIntentRef = useRef(quoteIntent);
  useEffect(() => {
    latestQuoteIntentRef.current = quoteIntent;
  }, [quoteIntent]);
  const canRequestQuote =
    cart.length > 0 &&
    !initialData.availability.blocksPos &&
    (modality !== 'DINE_IN' || Boolean(tableId)) &&
    (modality !== 'DELIVERY' ||
      Boolean(
        customerName.trim() &&
        phoneComplete &&
        !postalCodeIncomplete &&
        (deliveryFeeMode !== 'ZONES' || address.deliveryZoneId) &&
        (deliveryFeeMode !== 'DISTANCE' || address.postalCode.trim()) &&
        address.street &&
        address.number &&
        address.neighborhood &&
        address.city &&
        address.state,
      ));

  useEffect(() => {
    const controller = new AbortController();
    // O último total continua na tela (esmaecido) enquanto recalcula.
    const markTimeout = window.setTimeout(() => {
      setQuoteError(null);
      setQuoteState(canRequestQuote ? 'loading' : 'idle');
      if (cartIsEmpty) {
        setQuote(undefined);
        setQuotedIntentKey(null);
      }
    }, 0);
    if (!canRequestQuote) {
      return () => {
        controller.abort();
        window.clearTimeout(markTimeout);
      };
    }
    const quoteTimeout = window.setTimeout(async () => {
      const latest = latestQuoteIntentRef.current;
      const result = await quotePosOrderAction({
        ...latest,
        customerPhone: validateBrazilianPhone(latest.customerPhone) ? latest.customerPhone : '',
      });
      if (controller.signal.aborted) return;
      if (result.success) {
        setQuote(result.data);
        setQuotedIntentKey(pricingKey);
        setQuoteState('ready');
      } else {
        setQuoteState('error');
        setQuoteError(result.error.message);
      }
    }, 320);
    return () => {
      controller.abort();
      window.clearTimeout(markTimeout);
      window.clearTimeout(quoteTimeout);
    };
  }, [canRequestQuote, cartIsEmpty, pricingKey, quoteRevision]);

  const router = useRouter();
  // Um adicional acabou ou voltou: atualiza os produtos e refaz a conta do pedido.
  const refreshCatalog = useCallback(() => {
    router.refresh();
    setQuoteRevision((current) => current + 1);
  }, [router]);
  const realtime = useOrderRealtime(initialData.store.id, {
    onNewOrder: () => undefined,
    onOrderUpdated: () => undefined,
    onPaymentUpdated: () => undefined,
    onCatalogStockUpdated: refreshCatalog,
    onReconcileRequired: refreshCatalog,
  });
  useEffect(() => {
    if (realtime === 'connected') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [realtime, router]);

  function addProduct(product: Product) {
    if (!product.isAvailable || product.isSoldOut) return;
    if (product.optionGroups.length > 0) {
      setEditingLine(null);
      setProductDialog(product);
      return;
    }
    setCart((current) =>
      addCartLine(current, {
        kind: 'PRODUCT',
        lineId: crypto.randomUUID(),
        productId: product.id,
        quantity: 1,
        notes: '',
        optionIds: [],
        label: product.name,
        displayPrice: product.basePrice,
      }),
    );
  }

  async function copyPixPayload() {
    if (!pixPayload) return;
    try {
      await navigator.clipboard.writeText(pixPayload);
      setPixCopied(true);
      window.setTimeout(() => setPixCopied(false), 2_000);
    } catch {
      setOperationError('Não foi possível copiar. Mostre o QR Code ao cliente.');
    }
  }

  function applyCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (code !== couponCode) setCouponCode(code);
  }

  function clearOrder() {
    resetForNextOrder();
    setConfirmClear(false);
    searchRef.current?.focus();
  }

  // Gaveta do pedido (tablet/celular): foco no título ao abrir, Esc fecha.
  useEffect(() => {
    if (!cartOpen) return;
    cartHeadingRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('[role="dialog"]')) {
        setCartOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cartOpen]);

  function editLine(line: CartLine) {
    if (line.kind === 'COMBO') return;
    const product = initialData.products.find((candidate) => candidate.id === line.productId);
    if (!product) return;
    setEditingLine(line);
    setProductDialog(product);
  }

  function resetForNextOrder() {
    setCart([]);
    setCustomerId(undefined);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerLookup(null);
    setLoyaltyLookup(null);
    setLoyaltyRewardId(undefined);
    setAddress(EMPTY_ADDRESS);
    setTableId(undefined);
    setCouponCode('');
    setCouponInput('');
    setCustomerSearch('');
    setOrderNotes('');
    setSaveCustomerData(false);
    setPaidNow(null);
    setStartingMethod('');
    setChangeFor('');
    setManualDiscountValue('');
    setManualDiscountNote('');
    setShowManualDiscount(false);
    setActiveDraft(null);
    setSuccess(null);
    setSubmitError(null);
    draftVersionUnknownRef.current = false;
    pendingHoldDraftIdRef.current = null;
    setCartOpen(false);
    setConfirmClear(false);
  }

  async function refreshDrafts() {
    const result = await listOpenPosDraftsAction();
    if (result.success) setDrafts(result.data as PosDraftSummary[]);
  }

  function restoreDraftIntent(intent: PosDraftIntentInput) {
    setModality(intent.modality);
    setTableId(intent.diningTableId);
    setCustomerId(intent.customerId);
    setCustomerName(intent.customerName);
    setCustomerPhone(intent.customerPhone);
    setLoyaltyRewardId(intent.loyaltyRewardId);
    setAddress(
      intent.deliveryAddress
        ? {
            ...EMPTY_ADDRESS,
            ...intent.deliveryAddress,
            customerAddressId: intent.deliveryAddress.customerAddressId,
            postalCode: intent.deliveryAddress.postalCode ?? '',
          }
        : EMPTY_ADDRESS,
    );
    setCouponCode(intent.couponCode ?? '');
    setCouponInput(intent.couponCode ?? '');
    setOrderNotes(intent.notes);
    setSaveCustomerData(intent.saveCustomerData);
    setPaymentMethod(intent.paymentMethod ?? '');
    setPaidNow(intent.paidNow);
    setChangeFor(intent.changeFor ? String(intent.changeFor / 100).replace('.', ',') : '');
    if (intent.manualDiscount) {
      setShowManualDiscount(true);
      setManualDiscountMode(intent.manualDiscount.mode);
      setManualDiscountValue(
        intent.manualDiscount.mode === 'FIXED'
          ? String(intent.manualDiscount.value / 100).replace('.', ',')
          : String(intent.manualDiscount.value / 100).replace('.', ','),
      );
      setManualDiscountReason(intent.manualDiscount.reasonCode);
      setManualDiscountNote(intent.manualDiscount.reasonNote ?? '');
    }
    const restored = intent.items.flatMap<CartLine>((line) => {
      if (line.kind === 'COMBO') {
        const offer = initialData.offers.find((candidate) => candidate.id === line.comboId);
        return offer && (offer.kind === 'COMBO' || offer.kind === 'FLEXIBLE_COMBO')
          ? [{ ...line, label: offer.name, displayPrice: offer.offerPrice }]
          : [];
      }
      const product = initialData.products.find((candidate) => candidate.id === line.productId);
      if (!product) return [];
      const optionsPrice = selectedOptionIdsCharge(
        applySelectedPizzaSize(product.optionGroups, line.optionIds),
        line.optionIds,
      );
      return [{ ...line, label: product.name, displayPrice: product.basePrice + optionsPrice }];
    });
    setCart(restored);
    return restored;
  }

  /** Guarda o pedido aberto. Devolve `false` se não conseguiu. */
  async function holdOrder({ showList = true } = {}): Promise<boolean> {
    if (cart.length === 0 || operationState === 'loading') return false;
    setOperationState('loading');
    setOperationError(null);
    let draft = activeDraft;
    if (draft && draftVersionUnknownRef.current) {
      // O último salvamento caiu sem resposta: busca a versão atual antes.
      const current = await resumePosDraftAction(draft.id);
      if (!current.success) {
        setOperationState('idle');
        setOperationError(current.error.message);
        return false;
      }
      draftVersionUnknownRef.current = false;
      draft = { id: current.data.id, version: current.data.version };
      setActiveDraft(draft);
    }
    // Repetir depois de uma queda usa o mesmo id: não cria um segundo rascunho.
    const draftId = draft?.id ?? pendingHoldDraftIdRef.current ?? crypto.randomUUID();
    const intent: PosDraftIntentInput = {
      ...quoteIntent,
      paymentMethod: chosenPaymentMethod || undefined,
      paidNow: activePaidNow,
      changeFor: activePaymentMethod === 'CASH' ? parseCurrencyToCents(changeFor) : undefined,
      saveCustomerData,
    };
    const result = await savePosDraftAction({
      draftId,
      expectedVersion: draft?.version,
      terminalId: selectedTerminalId || undefined,
      intent,
    });
    setOperationState('idle');
    if (!result.success) {
      if (isPosNetworkError(result)) {
        if (draft) draftVersionUnknownRef.current = true;
        else pendingHoldDraftIdRef.current = draftId;
      }
      setOperationError(result.error.message);
      return false;
    }
    pendingHoldDraftIdRef.current = null;
    resetForNextOrder();
    await refreshDrafts();
    if (showList) setDraftsOpen(true);
    return true;
  }

  /** Retomar ou Repetir nunca troca um pedido com itens sem perguntar. */
  function openOrder(next: PosReplacement) {
    if (cart.length > 0) setReplacing(next);
    else void loadOrder(next);
  }

  async function replaceOrder(next: PosReplacement, keepCurrent: boolean) {
    setReplacing(null);
    setDraftsOpen(false);
    setRecentsOpen(false);
    if (keepCurrent && !(await holdOrder({ showList: false }))) return;
    await loadOrder(next);
  }

  function loadOrder(next: PosReplacement) {
    return next.kind === 'draft'
      ? resumeDraft(next.draftId)
      : repeatRecentOrder(next.orderId, next.keepCustomer);
  }

  async function resumeDraft(draftId: string) {
    setOperationState('loading');
    setOperationError(null);
    const result = await resumePosDraftAction(draftId);
    setOperationState('idle');
    if (!result.success) {
      setOperationError(result.error.message);
      await refreshDrafts();
      return;
    }
    resetForNextOrder();
    restoreDraftIntent(result.data.intent);
    draftVersionUnknownRef.current = false;
    pendingHoldDraftIdRef.current = null;
    setActiveDraft({ id: result.data.id, version: result.data.version });
    if (result.data.terminal?.isActive) setSelectedTerminalId(result.data.terminal.id);
    setDraftsOpen(false);
  }

  async function discardDraft(draftId: string, expectedVersion: number) {
    const result = await discardPosDraftAction({ draftId, expectedVersion });
    if (!result.success) setOperationError(result.error.message);
    await refreshDrafts();
  }

  async function repeatRecentOrder(orderId: string, keepCustomer: boolean) {
    setOperationState('loading');
    setOperationError(null);
    const result = await repeatPosOrderAction(orderId);
    setOperationState('idle');
    if (!result.success) {
      setOperationError(result.error.message);
      return;
    }
    // Com um pedido aberto, a pessoa já escolheu guardar ou substituir: nada dele passa adiante.
    if (cart.length > 0) resetForNextOrder();
    if (keepCustomer) {
      setCustomerId(customerId);
      setCustomerName(customerName);
      setCustomerPhone(customerPhone);
      setCustomerLookup(customerLookup);
      setAddress(address);
    }
    setCart(
      result.data.readyItems.map((item) => ({
        kind: 'PRODUCT' as const,
        lineId: crypto.randomUUID(),
        productId: item.productId,
        quantity: item.quantity,
        notes: item.notes,
        optionIds: item.selectedOptions.map((option) => option.id),
        label: item.productName,
        displayPrice: item.unitPrice,
      })),
    );
    setCouponCode('');
    setCouponInput('');
    setPaidNow(null);
    setChangeFor('');
    setActiveDraft(null);
    setRecentsOpen(false);
    const warnings = [
      ...result.data.issues.map((issue) => issue.message),
      ...result.data.readyItems.flatMap((item) =>
        item.missingOptions?.length
          ? [`${item.productName} voltou sem ${item.missingOptions.join(', ')}: acabou hoje.`]
          : [],
      ),
      ...result.data.readyItems.flatMap((item) =>
        item.priceChanged && !item.missingOptions?.length
          ? [
              `${item.productName} mudou de preço: era ${formatCurrency(item.previousUnitPrice)}, agora ${formatCurrency(item.unitPrice)}.`,
            ]
          : [],
      ),
    ];
    if (warnings.length > 0) setOperationError([...new Set(warnings)].join(' '));
  }

  function chooseModality(value: typeof modality) {
    if (!modalityEnabled(value)) return;
    setModality(value);
    setPaidNow(null);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (locked || success) return;
      // Com uma janela aberta, o teclado é dela: nada acontece no pedido por trás.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const target = event.target as HTMLElement | null;
      const editing =
        target?.matches(
          'input:not([type="radio"]):not([type="checkbox"]), textarea, select, [contenteditable="true"]',
        ) ?? false;
      if (event.key === 'F2' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        // Enter dentro de um campo é do campo; ali, só o F2 finaliza.
        if (editing && event.key !== 'F2') return;
        // Sair do campo aplica o que ele guarda (o cupom, por exemplo) antes de conferir o botão.
        if (editing) target?.blur();
        window.setTimeout(() => {
          const button = document.querySelector<HTMLButtonElement>('[data-pos-finalize]');
          if (!button) return;
          if (button.offsetParent === null) setCartOpen(true);
          else if (!button.disabled) button.click();
        }, 0);
        return;
      }
      if (editing) return;
      const action = event.altKey
        ? {
            '1': () => chooseModality('PICKUP'),
            '2': () => chooseModality('DELIVERY'),
            '3': () => chooseModality('DINE_IN'),
            h: () => void holdOrder(),
          }[event.key.toLocaleLowerCase()]
        : { '/': () => searchRef.current?.focus(), '?': () => setHelpOpen(true) }[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  async function lookupCustomer(options: { whileTyping?: boolean } = {}) {
    const term = customerSearch.trim();
    if (term.length < 2) return;
    const requestId = ++lookupRequestRef.current;
    setLookupState('loading');
    setLookupError(null);
    const result = await lookupPosCustomerAction(term);
    // Resposta de uma busca antiga (o operador continuou digitando): ignora.
    if (requestId !== lookupRequestRef.current) return;
    if (!result.success) {
      setCustomerResults([]);
      setLookupError(result.error.message);
      setLookupState('error');
      return;
    }
    if (result.data.length === 0) {
      setCustomerResults([]);
      setLookupState('not-found');
      if (options.whileTyping) return;
      // Buscou por telefone e não achou: já deixa o telefone preenchido.
      const digits = normalizePhone(term);
      if (/^\d{10,13}$/.test(digits) && !customerPhone) setCustomerPhone(formatPhoneInput(term));
      else if (!/\d/.test(term) && !customerName) setCustomerName(term);
      return;
    }
    setCustomerResults(result.data);
    if (result.data.length === 1 && !options.whileTyping) selectCustomer(result.data[0]!);
    setLookupState('idle');
  }

  // Busca enquanto digita (com espera curta); Enter e o botão buscam na hora.
  useEffect(() => {
    if (!initialData.capabilities.canLookupCustomer || customerSearch.trim().length < 3) return;
    if (customerLookup) return;
    const timeout = window.setTimeout(() => void lookupCustomer({ whileTyping: true }), 450);
    return () => window.clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerSearch]);

  /** Outro telefone, outro cliente: solta o cadastro e o prêmio do anterior. */
  function changeCustomerPhone(value: string) {
    setCustomerPhone(formatPhoneInput(value));
    setCustomerId(undefined);
    setCustomerLookup(null);
    setLoyaltyRewardId(undefined);
  }

  function selectCustomer(customer: CustomerLookup) {
    if (customer.id !== orderCustomerId) setLoyaltyRewardId(undefined);
    setCustomerLookup(customer);
    setCustomerId(customer.id);
    setCustomerName(customer.name);
    setCustomerPhone(customer.phone);
    setCustomerResults([]);
  }

  function selectSavedAddress(saved: CustomerLookup['addresses'][number]) {
    setAddress({
      customerAddressId: saved.id,
      deliveryZoneId: saved.deliveryZoneId ?? '',
      postalCode: saved.zipCode ?? '',
      street: saved.street,
      number: saved.number,
      complement: saved.complement ?? '',
      neighborhood: saved.neighborhood,
      city: saved.city,
      state: saved.state,
      reference: saved.reference ?? '',
      label: saved.label,
    });
  }

  function handleOrderSent(
    sent: PosSubmission,
    order: {
      orderId: string;
      orderNumber: number;
      publicToken: string;
      notificationPending: boolean;
    },
  ) {
    if (sent.content) {
      setLeftover(null);
      setSuccess({
        orderId: order.orderId,
        orderNumber: order.orderNumber,
        publicToken: order.publicToken,
        notificationPending: order.notificationPending,
        printable: {
          ...sent.content.printable,
          orderNumber: order.orderNumber,
          createdAt: new Date(sent.lastAt).toISOString(),
        },
      });
    } else {
      setOperationError(
        `O pedido das ${formatClock(sent.firstAt)} foi enviado: é o #${order.orderNumber}. Veja em Últimos pedidos.`,
      );
      void openWaiting(tabId, true);
    }
    // "Últimos pedidos" passa a mostrar a venda que acabou de sair.
    void getPosOperationalOverviewAction().then((overview) => {
      if (overview.success) setOperations(overview.data);
    });
  }

  function handleOrderReleased(released: PosSubmission, message: string) {
    if (!released.content) {
      setOperationError(
        `O pedido das ${formatClock(released.firstAt)} não foi enviado. Os itens foram apagados quando a conta saiu deste aparelho: monte de novo.`,
      );
      void openWaiting(tabId, true);
      return;
    }
    if (released.tabId !== tabId || cartIsEmptyRef.current) {
      removePosCart(deviceScope, released.tabId);
      restoreCopy(released.content.copy);
    }
    setSubmitError(message);
    setCartOpen(true);
    setQuoteRevision((value) => value + 1);
    // Uma recusa pode vir de algo que mudou na loja: preço, item ou forma de pagamento.
    router.refresh();
  }

  function startNextOrder() {
    resetForNextOrder();
    cartIsEmptyRef.current = true;
    void openWaiting(tabId, false);
  }

  function buildPrintable(): Omit<PosPrintableOrder, 'orderNumber' | 'createdAt'> {
    const total = quote?.quote.total ?? 0;
    const manual = quote?.quote.manualDiscount ?? 0;
    const loyalty = quote?.quote.loyaltyDiscount ?? 0;
    return {
      storeName: initialData.store.name,
      modality,
      tableLabel:
        modality === 'DINE_IN'
          ? (initialData.tables.find((table) => table.id === tableId)?.label ?? null)
          : null,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      address:
        modality === 'DELIVERY'
          ? [
              `${address.street}, ${address.number}`,
              address.complement,
              address.neighborhood,
              address.reference ? `Ref.: ${address.reference}` : '',
            ]
              .filter(Boolean)
              .join(' · ')
          : null,
      lines: cart.map((line) => {
        const description = describeCartLine(
          line,
          initialData.products,
          initialData.offers as Parameters<typeof describeCartLine>[2],
        );
        return {
          lineId: line.lineId,
          quantity: line.quantity,
          label: line.label,
          details: description.details,
          notes: description.notes,
          total: line.displayPrice * line.quantity,
        };
      }),
      subtotal: quote?.quote.subtotal ?? 0,
      promotionsDiscount: Math.max(0, (quote?.quote.discount ?? 0) - manual - loyalty),
      loyaltyDiscount: loyalty,
      manualDiscount: manual,
      deliveryFee: quote?.quote.deliveryFee ?? 0,
      total,
      paymentLabel:
        availablePaymentMethods.find((method) => method.value === activePaymentMethod)?.label ?? '',
      paidNow: activePaidNow,
      changeFor: activePaymentMethod === 'CASH' ? (parseCurrencyToCents(changeFor) ?? null) : null,
      notes: orderNotes.trim(),
      terminalName:
        operations.terminals.find((terminal) => terminal.id === selectedTerminalId)?.name ?? null,
    };
  }

  function printOrder(target: PosPrintTarget, reprint = false) {
    if (!success) return;
    printThermal(
      posPrintSheets(success.printable, target, reprint),
      paper,
      `Pedido ${success.orderNumber}`,
    ).catch(() => toast.error('Não foi possível imprimir. Tente de novo.'));
  }

  /** Tocou em Imprimir comanda: sai sempre, marcada se já tinha saído. */
  async function printTicketAgain(orderId: string) {
    const result = await runOrderQuery('printPosTicket', { orderId, manual: true }).catch(
      () => null,
    );
    printOrder('ticket', result?.success ? result.data.reprint : false);
  }

  async function autoPrintOrder(orderId: string, target: PosPrintTarget) {
    let printed = target;
    if (target !== 'receipt') {
      // A mesma comanda pode sair pela impressão automática da loja: só um dos dois imprime.
      const reservation = await runOrderQuery('printPosTicket', { orderId, manual: false }).catch(
        () => null,
      );
      if (!reservation?.success) {
        toast.warning('Confira se a comanda saiu na cozinha.', {
          description: 'Não deu para confirmar pela internet. Se não saiu, toque em Imprimir.',
        });
      }
      if (!reservation?.success || !reservation.data.print) {
        if (target === 'ticket') return;
        printed = 'receipt';
      }
    }
    printOrder(printed);
  }

  // Impressão automática configurada no aparelho, uma vez por pedido.
  useEffect(() => {
    if (!success || autoPrint === 'none' || autoPrintedRef.current === success.orderId) return;
    autoPrintedRef.current = success.orderId;
    const { orderId } = success;
    const timeout = window.setTimeout(() => void autoPrintOrder(orderId, autoPrint), 200);
    return () => window.clearTimeout(timeout);
    // Uma vez por pedido: mudar a largura do papel depois não pode reimprimir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [success, autoPrint]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      try {
        setPaper(readPaperWidth());
        const storedAuto = window.localStorage.getItem(AUTO_PRINT_STORAGE_KEY);
        if (
          storedAuto === 'receipt' ||
          storedAuto === 'ticket' ||
          storedAuto === 'both' ||
          storedAuto === 'none'
        ) {
          setAutoPrint(storedAuto);
        }
      } catch {
        // Sem armazenamento: usa 80 mm e sem impressão automática.
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  function rememberPrintSetting(key: string, value: string) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Sem armazenamento: vale só nesta sessão.
    }
  }

  // Na tela de sucesso, N (ou Enter no botão em foco) começa o próximo pedido.
  useEffect(() => {
    if (!success) return;
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select')) return;
      if (event.key.toLowerCase() === 'n' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        startNextOrder();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [success]);

  async function finalizeOrder() {
    if (!quote?.quote.canCheckout || !activePaymentMethod || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitState('loading');
    setSubmitError(null);
    const changeForCents = parseCurrencyToCents(changeFor);
    let finalDraft = activeDraft;
    if (activeDraft && draftVersionUnknownRef.current) {
      // O último salvamento do rascunho caiu sem resposta: busca a versão atual.
      const current = await resumePosDraftAction(activeDraft.id);
      if (!current.success) {
        setSubmitError(current.error.message);
        submittingRef.current = false;
        setSubmitState('idle');
        return;
      }
      draftVersionUnknownRef.current = false;
      finalDraft = { id: current.data.id, version: current.data.version };
      setActiveDraft(finalDraft);
    }
    if (finalDraft) {
      const savedDraft = await savePosDraftAction({
        draftId: finalDraft.id,
        expectedVersion: finalDraft.version,
        terminalId: selectedTerminalId || undefined,
        intent: {
          ...quoteIntent,
          paymentMethod: activePaymentMethod,
          paidNow: activePaidNow,
          changeFor: activePaymentMethod === 'CASH' ? changeForCents : undefined,
          saveCustomerData,
        },
      });
      if (!savedDraft.success) {
        // Sem resposta, não dá para saber se a versão do rascunho mudou.
        if (isPosNetworkError(savedDraft)) draftVersionUnknownRef.current = true;
        setSubmitError(savedDraft.error.message);
        submittingRef.current = false;
        setSubmitState('idle');
        return;
      }
      finalDraft = { id: savedDraft.data.id, version: savedDraft.data.version };
      setActiveDraft(finalDraft);
    }
    const orderIntent = {
      modality,
      diningTableId: modality === 'DINE_IN' ? tableId : undefined,
      customerId: orderCustomerId,
      customerName,
      customerPhone,
      deliveryAddress: modality === 'DELIVERY' ? address : undefined,
      items: stripCartMetadata(cart),
      couponCode: couponCode.trim() || undefined,
      manualDiscount,
      // Só o prêmio que está no total conferido na tela.
      loyaltyRewardId: quote.quote.appliedLoyaltyRewardId ?? undefined,
      notes: orderNotes,
      paymentMethod: activePaymentMethod,
      paidNow: activePaidNow,
      changeFor: activePaymentMethod === 'CASH' ? changeForCents : undefined,
      saveCustomerData,
      posTerminalId: selectedTerminalId || undefined,
      draftId: finalDraft?.id,
      expectedDraftVersion: finalDraft?.version,
      expectedQuoteFingerprint: quote.quote.quoteFingerprint,
    };
    const now = Date.now();
    const key = crypto.randomUUID();
    try {
      // A chave e o conteúdo ficam guardados no aparelho antes de sair daqui.
      await submission.submit({
        key,
        tabId,
        firstAt: now,
        lastAt: now,
        content: {
          input: { ...orderIntent, idempotencyKey: key } satisfies PosOrderInput,
          printable: buildPrintable(),
          copy: buildCopy(finalDraft),
        },
      });
    } finally {
      submittingRef.current = false;
      setSubmitState('idle');
    }
  }

  if (success) {
    return (
      <PosSuccess
        success={success}
        store={initialData.store}
        paper={paper}
        autoPrint={autoPrint}
        onPaperChange={(value) => {
          setPaper(value);
          rememberPaperWidth(value);
        }}
        onAutoPrintChange={(value) => {
          setAutoPrint(value);
          rememberPrintSetting(AUTO_PRINT_STORAGE_KEY, value);
        }}
        onNext={startNextOrder}
        onPrintReceipt={() => printOrder('receipt')}
        onPrintTicket={() => void printTicketAgain(success.orderId)}
      />
    );
  }

  const localSubtotal = cart.reduce((sum, line) => sum + line.displayPrice * line.quantity, 0);
  const quoteIsCurrent = quoteState === 'ready' && quotedIntentKey === pricingKey;
  const quoteReady = quoteIsCurrent && quote?.quote.canCheckout;
  const quoteBlocked = quoteIsCurrent && quote != null && !quote.quote.canCheckout;
  const blockingMessages = quoteBlocked
    ? posBlockingMessages(quote.quote.issues, quote.quote.missingForMinimum)
    : [];
  const changeForCents = parseCurrencyToCents(changeFor);
  const quoteUpdating =
    canRequestQuote && !quoteIsCurrent && !cartIsEmpty && quoteState !== 'error';
  // Total de antes de uma mudança só fica na tela enquanto o novo está a caminho.
  // Sem como calcular (falta o endereço, por exemplo), aparece a soma dos itens.
  const shownQuote = quoteIsCurrent || quoteUpdating ? quote?.quote : undefined;
  const currentTotal = shownQuote?.total ?? localSubtotal;
  const displayTotal = currentTotal;
  // Pix estático com o valor do pedido: só com o total confirmado pelo servidor.
  const pixPayload =
    activePaymentMethod === 'PIX' && quoteReady && quote
      ? buildStaticPixPayload({
          keyType: initialData.settings?.pixKeyType ?? null,
          key: initialData.settings?.pixKey ?? null,
          recipientName: initialData.settings?.pixRecipient || initialData.store.name,
          city: initialData.store.city,
          amountCents: quote.quote.total,
          reference: 'PDV',
        })
      : null;
  const changeForUnreadable = activePaymentMethod === 'CASH' && isInvalidPosMoney(changeFor);
  const cashChangeInvalid =
    changeForUnreadable ||
    (activePaymentMethod === 'CASH' && changeForCents != null && changeForCents < currentTotal);
  const manualDiscountValueUnreadable =
    showManualDiscount &&
    (manualDiscountMode === 'FIXED'
      ? isInvalidPosMoney(manualDiscountValue)
      : manualDiscountValue.trim() !== '' &&
        parsePercentageToBasisPoints(manualDiscountValue) === undefined);
  const manualDiscountNoteMissing =
    showManualDiscount &&
    manualDiscountValue.trim() !== '' &&
    manualDiscountReason === 'OTHER' &&
    manualDiscountNote.trim().length < 3;
  const promotionsDiscount =
    (shownQuote?.discount ?? 0) -
    (shownQuote?.manualDiscount ?? 0) -
    (shownQuote?.loyaltyDiscount ?? 0);
  // Desconto aberto e preenchido errado não pode sumir em silêncio.
  const manualDiscountInvalid = manualDiscountValueUnreadable || manualDiscountNoteMissing;
  const finalizeBlocked =
    !quoteReady ||
    !activePaymentMethod ||
    cashChangeInvalid ||
    phoneIncomplete ||
    manualDiscountInvalid ||
    submitState === 'loading';
  const loyaltyCard = loyaltyPhone ? (
    <PosLoyaltyCard
      customer={loyaltyCustomer}
      selectedId={orderRewardId}
      quote={cartIsEmpty || !canRequestQuote ? undefined : quote?.quote}
      loading={canRequestQuote && !quoteIsCurrent && quoteState !== 'error'}
      onSelect={setLoyaltyRewardId}
    />
  ) : null;
  const canChoosePaidNow =
    initialData.capabilities.canConfirmPayment &&
    (modality !== 'DELIVERY' || activePaymentMethod === 'PIX');

  const headerActions = (
    <div className="hidden items-center gap-2 md:flex" inert={locked}>
      <Button variant="outline" className="min-h-11" onClick={() => setDraftsOpen(true)}>
        <Layers aria-hidden="true" /> Guardados
        {drafts.length > 0 ? (
          <span className="bg-garrafa-900 grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-bold text-white tabular-nums">
            {drafts.length}
          </span>
        ) : null}
      </Button>
      {initialData.capabilities.canViewRecentOrders ? (
        <Button
          variant="outline"
          className="hidden min-h-11 lg:inline-flex"
          onClick={() => setRecentsOpen(true)}
        >
          <History aria-hidden="true" /> Últimos
        </Button>
      ) : null}
    </div>
  );
  const headerTools = (
    <div className="flex items-center" inert={locked}>
      {chrome ? (
        <Button
          variant="ghost"
          size="icon"
          className="hidden size-11 xl:inline-flex"
          aria-label={chrome.fullScreen ? 'Sair da tela cheia' : 'Tela cheia'}
          onClick={() => chrome.setFullScreen(!chrome.fullScreen)}
        >
          {chrome.fullScreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </Button>
      ) : null}
      <PosMenu
        capabilities={initialData.capabilities}
        canHold={cart.length > 0 && operationState !== 'loading'}
        canClear={cart.length > 0 || Boolean(customerName.trim() || customerPhone.trim())}
        draftCount={drafts.length}
        openTableCount={initialData.tables.filter((table) => table.session).length}
        terminals={operations.terminals.filter((terminal) => terminal.isActive)}
        terminalId={selectedTerminalId}
        onTerminalChange={(id) => {
          setSelectedTerminalId(id);
          rememberPrintSetting('pedidolocal:pos-terminal', id);
        }}
        onHold={() => void holdOrder()}
        onOpenDrafts={() => setDraftsOpen(true)}
        onOpenRecents={() => setRecentsOpen(true)}
        onOpenCash={() => setCashOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShortcuts={() => setHelpOpen(true)}
        onClear={() => setConfirmClear(true)}
      />
    </div>
  );

  return (
    <main
      inert={locked}
      className="pos-workspace bg-papel min-h-[calc(100dvh-3.5rem)] pb-28 md:grid md:grid-cols-[minmax(0,1fr)_21rem] md:pb-0 xl:min-h-[calc(100dvh-4rem)] xl:grid-cols-[minmax(0,1fr)_25rem]"
    >
      {/* Os botões ficam no topo do painel, que é um só em todas as telas. */}
      {chrome ? (
        <>
          {chrome.actions ? createPortal(headerActions, chrome.actions) : null}
          {chrome.tools ? createPortal(headerTools, chrome.tools) : null}
        </>
      ) : (
        <div className="flex justify-end gap-2 md:col-span-2">
          {headerActions}
          {headerTools}
        </div>
      )}

      <section className="min-w-0 px-4 pb-6 xl:px-6" aria-label="Produtos">
        {initialData.availability.blocksPos ? (
          <div className="bg-error-light text-error mt-3 flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-semibold">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {initialData.availability.reason}
          </div>
        ) : !initialData.availability.state.startsWith('OPEN') ? (
          <div className="bg-warning-light text-warning mt-3 flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-semibold">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            Loja fechada para o público. O PDV continua disponível para a equipe.
          </div>
        ) : null}
        <PosProductPicker
          data={initialData}
          shortcuts={operations.shortcuts}
          cart={cart}
          searchRef={searchRef}
          onAddProduct={addProduct}
          onOpenOffer={setOfferDialog}
          notice={
            <>
              {!online ? (
                <div
                  role="alert"
                  className="bg-error-light text-error mb-3 flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-semibold"
                >
                  <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  Sem internet. O pedido montado continua aqui; finalize quando a conexão voltar.
                </div>
              ) : null}
              {operationError ? (
                <div
                  role="status"
                  className="bg-warning-light text-warning mb-3 flex items-start justify-between gap-3 rounded-xl px-4 py-3 text-sm font-semibold"
                >
                  <span>{operationError}</span>
                  <button
                    type="button"
                    aria-label="Fechar aviso"
                    className="-my-2.5 -mr-3 grid size-11 shrink-0 place-items-center rounded-lg"
                    onClick={() => setOperationError(null)}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : null}
              {tableId && modality === 'DINE_IN' ? (
                <p className="text-text-primary mb-2 text-sm font-semibold md:hidden">
                  Pedido para {initialData.tables.find((table) => table.id === tableId)?.label}
                </p>
              ) : null}
            </>
          }
        />
      </section>

      <aside
        id="pos-order-panel"
        aria-label="Pedido atual"
        className={cn(
          'bg-surface border-border md:sticky md:inset-auto md:top-14 md:z-auto md:flex md:h-[calc(100dvh-3.5rem)] md:flex-col md:border-l xl:top-16 xl:h-[calc(100dvh-4rem)]',
          // No celular o pedido abre numa gaveta por cima dos produtos.
          cartOpen ? 'fixed inset-0 z-40 flex h-dvh flex-col' : 'hidden',
        )}
      >
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 xl:p-5">
          <div className="flex min-h-11 items-center justify-between gap-2">
            <h2
              className="flex items-center gap-2 text-lg font-bold focus:outline-none"
              ref={cartHeadingRef}
              tabIndex={-1}
            >
              <ShoppingBag className="h-5 w-5" aria-hidden="true" /> Pedido
            </h2>
            <div className="flex items-center gap-1">
              <span className="text-text-secondary text-sm">
                {countLabel(cartUnits, 'item', 'itens')}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 md:hidden"
                aria-label="Fechar pedido e voltar aos produtos"
                onClick={() => setCartOpen(false)}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tipo do pedido">
            {[
              { value: 'PICKUP' as const, label: 'Retirada', icon: PackageOpen },
              { value: 'DELIVERY' as const, label: 'Entrega', icon: Truck },
              { value: 'DINE_IN' as const, label: 'Mesa', icon: Utensils },
            ].map((item) => (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={modality === item.value}
                disabled={!modalityEnabled(item.value)}
                onClick={() => chooseModality(item.value)}
                className={cn(
                  'border-border-strong bg-surface text-text-primary focus-visible:ring-brand-600 flex min-h-12 items-center justify-center gap-1.5 rounded-xl border px-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45',
                  modality === item.value && 'border-garrafa-900! bg-garrafa-900 text-white',
                )}
              >
                <item.icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
              </button>
            ))}
          </div>
          {cart.length === 0 ? (
            <div className="text-text-secondary py-12 text-center">
              <ShoppingBag className="mx-auto h-8 w-8 opacity-45" aria-hidden="true" />
              <p className="mt-3 font-semibold">Pedido vazio</p>
              <p className="mt-1 text-sm">Toque em um produto para começar.</p>
            </div>
          ) : (
            <ul className="divide-border mt-3 divide-y">
              {cart.map((line) => {
                const description = describeCartLine(
                  line,
                  initialData.products,
                  initialData.offers as Parameters<typeof describeCartLine>[2],
                );
                const editable = line.kind !== 'COMBO';
                const outToday = quote?.quote.issues.filter(
                  (issue) =>
                    issue.code === 'OPTION_UNAVAILABLE' &&
                    issue.lineId === line.lineId &&
                    quotedIntentKey === pricingKey,
                );
                return (
                  <li key={line.lineId} className="flex gap-3 py-3">
                    <button
                      type="button"
                      disabled={!editable}
                      onClick={() => editLine(line)}
                      aria-label={editable ? `Editar ${line.label}` : undefined}
                      className="focus-visible:ring-brand-500 hover:bg-surface-secondary -m-1 min-w-0 flex-1 rounded-lg p-1 text-left focus-visible:ring-2 focus-visible:outline-none disabled:cursor-default disabled:hover:bg-transparent"
                    >
                      <span className="block font-semibold break-words">
                        {line.quantity}× {line.label}
                      </span>
                      {description.details.length > 0 ? (
                        <span className="text-text-secondary mt-0.5 block text-sm break-words">
                          {description.details.join(' · ')}
                        </span>
                      ) : null}
                      {outToday?.map((issue) => (
                        <span
                          key={issue.message}
                          role="alert"
                          className="text-error mt-0.5 block text-sm font-semibold break-words"
                        >
                          {issue.message}{' '}
                          {editable ? 'Toque para trocar ou tirar.' : 'Tire o combo para seguir.'}
                        </span>
                      ))}
                      {description.notes.map((note) => (
                        <span
                          key={note}
                          className="text-warning mt-0.5 block text-sm font-semibold break-words"
                        >
                          Obs.: {note}
                        </span>
                      ))}
                      <span className="text-text-secondary mt-1 block font-mono text-sm">
                        {formatCurrency(line.displayPrice * line.quantity)}
                        {editable ? (
                          <span className="text-brand-700 ml-2 font-sans text-xs font-semibold whitespace-nowrap">
                            Toque para editar
                          </span>
                        ) : null}
                      </span>
                    </button>
                    <div className="flex items-center">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={
                          line.quantity > 1 ? `Diminuir ${line.label}` : `Remover ${line.label}`
                        }
                        onClick={() =>
                          setCart((current) =>
                            current.flatMap((item) =>
                              item.lineId === line.lineId
                                ? item.quantity > 1
                                  ? [{ ...item, quantity: item.quantity - 1 }]
                                  : []
                                : [item],
                            ),
                          )
                        }
                      >
                        <Minus />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Aumentar ${line.label}`}
                        onClick={() =>
                          setCart((current) =>
                            current.map((item) =>
                              item.lineId === line.lineId
                                ? { ...item, quantity: Math.min(99, item.quantity + 1) }
                                : item,
                            ),
                          )
                        }
                      >
                        <Plus />
                      </Button>
                      {/* Lixeira afastada do "+" para não remover sem querer. */}
                      <span className="border-border mx-1.5 h-6 border-l" aria-hidden="true" />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-error"
                        aria-label={`Remover ${line.label}`}
                        onClick={() =>
                          setCart((current) =>
                            current.filter((item) => item.lineId !== line.lineId),
                          )
                        }
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {modality === 'DELIVERY' ? (
            <section
              className="border-border bg-surface rounded-2xl border p-4"
              aria-labelledby="delivery-customer-heading"
            >
              <h2 id="delivery-customer-heading" className="font-bold">
                Cliente e entrega
              </h2>
              {initialData.capabilities.canLookupCustomer ? (
                <div className="mt-3 grid grid-cols-[1fr_auto] gap-3">
                  <label className="text-sm font-semibold">
                    Buscar cliente
                    <Input
                      className="mt-1"
                      type="search"
                      value={customerSearch}
                      onChange={(event) => {
                        setCustomerSearch(event.target.value);
                        setCustomerResults([]);
                        if (lookupState !== 'loading') setLookupState('idle');
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          void lookupCustomer();
                        }
                      }}
                      placeholder="Nome ou telefone"
                    />
                  </label>
                  <Button
                    className="self-end"
                    variant="outline"
                    disabled={lookupState === 'loading' || customerSearch.trim().length < 2}
                    onClick={() => void lookupCustomer()}
                  >
                    {lookupState === 'loading' ? <Loader2 className="animate-spin" /> : null}
                    Buscar
                  </Button>
                </div>
              ) : null}
              <div aria-live="polite">
                {lookupState === 'not-found' ? (
                  <p className="text-text-secondary mt-2 text-sm">
                    Cliente não encontrado. Preencha nome e telefone abaixo para um novo cadastro.
                  </p>
                ) : null}
                {lookupState === 'error' ? (
                  <p className="text-error mt-2 text-sm font-semibold">{lookupError}</p>
                ) : null}
              </div>
              {customerResults.length > 0 ? (
                <div
                  className="border-border bg-surface mt-3 divide-y rounded-xl border"
                  role="listbox"
                  aria-label="Clientes encontrados"
                >
                  {customerResults.map((customer) => (
                    <button
                      key={customer.id}
                      type="button"
                      role="option"
                      aria-selected="false"
                      onClick={() => selectCustomer(customer)}
                      className="hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-16 w-full items-center justify-between gap-3 p-3 text-left focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <span>
                        <strong className="block text-sm">{customer.name}</strong>
                        <span className="text-text-secondary mt-0.5 block text-xs">
                          {customer.phone}
                        </span>
                        <CustomerStaffNotes profile={customer.profile} className="mt-1" />
                      </span>
                      <span className="text-right">
                        <strong className="block font-mono text-sm">
                          {customer.completedOrders} compra(s)
                        </strong>
                        {customer.classification ? (
                          <span className="text-text-secondary block text-xs">
                            {
                              {
                                NEW: 'Novo',
                                RECURRING: 'Recorrente',
                                LAPSED: 'Faz tempo que não pede',
                              }[customer.classification]
                            }
                          </span>
                        ) : null}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
              {customerLookup ? (
                <div className="bg-success-light mt-3 rounded-xl p-3">
                  <p className="text-success font-semibold">
                    Cliente encontrado · {customerLookup.name}
                  </p>
                  <CustomerStaffNotes profile={customerLookup.profile} className="mt-2" />
                  <p className="text-success mt-1 text-xs">
                    {customerLookup.completedOrders} compra(s) concluída(s) ·{' '}
                    {formatCurrency(customerLookup.totalSpent)}
                    {customerLookup.lastOrderAt
                      ? ` · última em ${new Intl.DateTimeFormat('pt-BR').format(new Date(customerLookup.lastOrderAt))}`
                      : ''}
                  </p>
                  {customerLookup.v2Enabled && customerLookup.mostOrderedProductName ? (
                    <p className="text-success mt-2 text-sm">
                      <strong>Mais pedido:</strong> {customerLookup.mostOrderedProductName}
                      {customerLookup.mostOrderedCount > 0
                        ? ` · em ${customerLookup.mostOrderedCount} compras`
                        : ''}
                    </p>
                  ) : null}
                  {customerLookup.v2Enabled && customerLookup.usualOrder ? (
                    <div className="border-success/25 mt-3 flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-success min-w-0 text-sm">
                        <strong className="block">Pedido de sempre</strong>
                        <span className="line-clamp-2">{customerLookup.usualOrder.summary}</span>
                        <span className="block text-xs">
                          Repetido {customerLookup.usualOrder.occurrences} vezes
                        </span>
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={operationState === 'loading'}
                        onClick={() =>
                          openOrder({
                            kind: 'order',
                            orderId: customerLookup.usualOrder!.orderId,
                            keepCustomer: true,
                          })
                        }
                      >
                        O de sempre
                      </Button>
                    </div>
                  ) : null}
                  {customerLookup.addresses.length > 0 ? (
                    <div className="mt-2 grid gap-2">
                      {customerLookup.addresses.map((saved) => (
                        <button
                          key={saved.id}
                          type="button"
                          onClick={() => selectSavedAddress(saved)}
                          className="border-success/25 bg-surface focus-visible:ring-brand-500 min-h-12 rounded-lg border px-3 py-2 text-left text-sm focus-visible:ring-2 focus-visible:outline-none"
                        >
                          <strong>
                            {saved.label === 'HOME'
                              ? 'Casa'
                              : saved.label === 'WORK'
                                ? 'Trabalho'
                                : 'Endereço'}
                          </strong>
                          <span className="text-text-secondary block">
                            {saved.street}, {saved.number}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-text-secondary mt-1 text-sm">Sem endereço salvo.</p>
                  )}
                </div>
              ) : null}
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="text-sm font-semibold">
                  Nome
                  <Input
                    className="mt-1"
                    autoComplete="off"
                    value={customerName}
                    onChange={(event) => {
                      setCustomerName(event.target.value);
                      if (customerLookup && event.target.value !== customerLookup.name) {
                        setCustomerId(undefined);
                        setCustomerLookup(null);
                      }
                    }}
                  />
                </label>
                <label className="text-sm font-semibold">
                  Telefone
                  <Input
                    className="mt-1"
                    inputMode="tel"
                    autoComplete="off"
                    value={customerPhone}
                    aria-invalid={phoneIncomplete || undefined}
                    onChange={(event) => changeCustomerPhone(event.target.value)}
                    placeholder="Com DDD"
                  />
                  {phoneIncomplete ? (
                    <span className="text-error mt-1 block text-xs font-normal">
                      Telefone incompleto.
                    </span>
                  ) : null}
                </label>
                {deliveryFeeMode === 'ZONES' ? (
                  <label className="text-sm font-semibold">
                    Região de entrega
                    <select
                      className="border-border bg-surface focus-visible:ring-brand-500 mt-1 h-11 w-full rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
                      value={address.deliveryZoneId}
                      onChange={(event) => {
                        const zone = initialData.deliveryZones.find(
                          (item) => item.id === event.target.value,
                        );
                        setAddress((current) => ({
                          ...current,
                          deliveryZoneId: event.target.value,
                          customerAddressId: undefined,
                          neighborhood: current.neighborhood || zone?.name || '',
                        }));
                      }}
                    >
                      <option value="">Selecione</option>
                      {initialData.deliveryZones.map((zone) => (
                        <option key={zone.id} value={zone.id}>
                          {zone.name} · {formatCurrency(zone.fee)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="text-text-secondary self-end text-sm">
                    {deliveryFeeMode === 'FIXED'
                      ? 'Taxa de entrega fixa da loja.'
                      : 'Taxa calculada pela distância até o CEP.'}
                  </p>
                )}
                <label className="text-sm font-semibold">
                  CEP
                  <Input
                    className="mt-1"
                    inputMode="numeric"
                    value={address.postalCode}
                    aria-invalid={postalCodeIncomplete || undefined}
                    onChange={(event) =>
                      setAddress((current) => ({
                        ...current,
                        postalCode: event.target.value,
                        customerAddressId: undefined,
                      }))
                    }
                  />
                  {postalCodeIncomplete ? (
                    <span className="text-error mt-1 block text-xs font-normal">
                      O CEP tem 8 números.
                    </span>
                  ) : null}
                </label>
                <label className="text-sm font-semibold">
                  Rua
                  <Input
                    className="mt-1"
                    value={address.street}
                    onChange={(event) =>
                      setAddress((current) => ({
                        ...current,
                        street: event.target.value,
                        customerAddressId: undefined,
                      }))
                    }
                  />
                </label>
                <label className="text-sm font-semibold">
                  Número
                  <Input
                    className="mt-1"
                    value={address.number}
                    onChange={(event) =>
                      setAddress((current) => ({
                        ...current,
                        number: event.target.value,
                        customerAddressId: undefined,
                      }))
                    }
                  />
                </label>
                <label className="text-sm font-semibold">
                  Complemento
                  <Input
                    className="mt-1"
                    value={address.complement}
                    onChange={(event) =>
                      setAddress((current) => ({
                        ...current,
                        complement: event.target.value,
                        customerAddressId: undefined,
                      }))
                    }
                  />
                </label>
                <label className="text-sm font-semibold">
                  Bairro
                  <Input
                    className="mt-1"
                    value={address.neighborhood}
                    onChange={(event) =>
                      setAddress((current) => ({
                        ...current,
                        neighborhood: event.target.value,
                        customerAddressId: undefined,
                      }))
                    }
                  />
                </label>
                <label className="text-sm font-semibold">
                  Cidade
                  <Input
                    className="mt-1"
                    value={address.city}
                    onChange={(event) =>
                      setAddress((current) => ({
                        ...current,
                        city: event.target.value,
                        customerAddressId: undefined,
                      }))
                    }
                  />
                </label>
                <label className="text-sm font-semibold">
                  UF
                  <Input
                    className="mt-1 uppercase"
                    maxLength={2}
                    value={address.state}
                    onChange={(event) =>
                      setAddress((current) => ({
                        ...current,
                        state: event.target.value.toUpperCase(),
                        customerAddressId: undefined,
                      }))
                    }
                  />
                </label>
                <label className="text-sm font-semibold sm:col-span-2">
                  Referência
                  <Input
                    className="mt-1"
                    value={address.reference}
                    onChange={(event) =>
                      setAddress((current) => ({
                        ...current,
                        reference: event.target.value,
                        customerAddressId: undefined,
                      }))
                    }
                  />
                </label>
              </div>
              <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={saveCustomerData}
                  onChange={(event) => setSaveCustomerData(event.target.checked)}
                  className="accent-garrafa-900 h-4 w-4"
                />
                Salvar cliente e endereço para próximos atendimentos
              </label>
              {loyaltyCard}
            </section>
          ) : modality === 'DINE_IN' ? (
            <section
              className="border-border bg-surface rounded-2xl border p-4"
              aria-labelledby="table-heading"
            >
              <h2 id="table-heading" className="font-bold">
                Escolha a mesa
              </h2>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {initialData.tables.map((table) => (
                  <button
                    key={table.id}
                    type="button"
                    aria-pressed={tableId === table.id}
                    onClick={() => setTableId(table.id)}
                    className={cn(
                      'border-border bg-surface focus-visible:ring-brand-500 min-h-16 rounded-xl border px-3 text-left focus-visible:ring-2 focus-visible:outline-none',
                      tableId === table.id && 'border-garrafa-900! bg-garrafa-50',
                    )}
                  >
                    <strong className="block">{table.label}</strong>
                    <span className={cn('text-xs', table.session ? 'text-info' : 'text-success')}>
                      {table.session ? 'Em atendimento' : 'Livre'}
                    </span>
                  </button>
                ))}
              </div>
              <label className="mt-3 block text-sm font-semibold">
                Nome do cliente (opcional)
                <Input
                  className="mt-1"
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                />
              </label>
            </section>
          ) : (
            <section className="border-border bg-surface rounded-2xl border p-4">
              <h2 className="font-bold">Cliente (opcional)</h2>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="text-sm font-semibold">
                  Nome
                  <Input
                    className="mt-1"
                    value={customerName}
                    onChange={(event) => setCustomerName(event.target.value)}
                  />
                </label>
                <label className="text-sm font-semibold">
                  Telefone
                  <Input
                    className="mt-1"
                    inputMode="tel"
                    autoComplete="off"
                    value={customerPhone}
                    aria-invalid={phoneIncomplete || undefined}
                    onChange={(event) => changeCustomerPhone(event.target.value)}
                    placeholder="Com DDD"
                  />
                  {phoneIncomplete ? (
                    <span className="text-error mt-1 block text-xs font-normal">
                      Telefone incompleto.
                    </span>
                  ) : null}
                </label>
              </div>
              {loyaltyCard}
            </section>
          )}
          {cart.length > 0 ? (
            <div className="mt-5 space-y-4">
              <div>
                <label className="block text-sm font-semibold" htmlFor="pos-coupon">
                  Cupom
                </label>
                <div className="mt-1 flex gap-2">
                  <Input
                    id="pos-coupon"
                    className="uppercase"
                    maxLength={32}
                    value={couponInput}
                    onChange={(event) => setCouponInput(event.target.value.toUpperCase())}
                    onBlur={applyCoupon}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        applyCoupon();
                      }
                    }}
                    placeholder="Código opcional"
                  />
                  {couponCode && couponInput.trim() === couponCode ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setCouponInput('');
                        setCouponCode('');
                      }}
                    >
                      Remover
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!couponInput.trim()}
                      onClick={applyCoupon}
                    >
                      Aplicar
                    </Button>
                  )}
                </div>
              </div>
              {initialData.capabilities.canApplyManualDiscount ? (
                <section
                  className="border-border rounded-xl border p-3"
                  aria-labelledby="discount-heading"
                >
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center justify-between gap-3 text-left font-semibold"
                    aria-expanded={showManualDiscount}
                    onClick={() => {
                      setShowManualDiscount((value) => !value);
                      if (showManualDiscount) setManualDiscountValue('');
                    }}
                  >
                    <span id="discount-heading" className="flex items-center gap-2">
                      <BadgePercent className="text-brand-600 h-4 w-4" /> Desconto manual
                    </span>
                    <ChevronRight
                      className={cn(
                        'h-4 w-4 transition-transform',
                        showManualDiscount && 'rotate-90',
                      )}
                    />
                  </button>
                  {showManualDiscount ? (
                    <div className="mt-3 space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-sm font-semibold">
                          Tipo
                          <select
                            className="border-border bg-surface mt-1 h-11 w-full rounded-lg border px-3"
                            value={manualDiscountMode}
                            onChange={(event) =>
                              setManualDiscountMode(event.target.value as 'FIXED' | 'PERCENTAGE')
                            }
                          >
                            <option value="FIXED">Valor</option>
                            <option value="PERCENTAGE">Percentual</option>
                          </select>
                        </label>
                        <label className="text-sm font-semibold">
                          {manualDiscountMode === 'FIXED' ? 'Valor (R$)' : 'Percentual (%)'}
                          <Input
                            className="mt-1"
                            inputMode="decimal"
                            value={manualDiscountValue}
                            aria-invalid={manualDiscountValueUnreadable || undefined}
                            onChange={(event) => setManualDiscountValue(event.target.value)}
                          />
                          {manualDiscountValueUnreadable ? (
                            <span className="text-error mt-1 block text-xs font-normal">
                              {manualDiscountMode === 'FIXED'
                                ? 'Valor inválido. Ex.: 10,00'
                                : 'Use de 0,01 a 100.'}
                            </span>
                          ) : null}
                        </label>
                      </div>
                      <label className="block text-sm font-semibold">
                        Motivo
                        <select
                          className="border-border bg-surface mt-1 h-11 w-full rounded-lg border px-3"
                          value={manualDiscountReason}
                          onChange={(event) =>
                            setManualDiscountReason(
                              event.target.value as typeof manualDiscountReason,
                            )
                          }
                        >
                          {Object.entries(DISCOUNT_REASON_LABEL).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      {manualDiscountReason === 'OTHER' ? (
                        <label className="block text-sm font-semibold">
                          Descreva o motivo
                          <Input
                            className="mt-1"
                            maxLength={200}
                            value={manualDiscountNote}
                            aria-invalid={manualDiscountNoteMissing || undefined}
                            onChange={(event) => setManualDiscountNote(event.target.value)}
                          />
                          {manualDiscountNoteMissing ? (
                            <span className="text-error mt-1 block text-xs font-normal">
                              Descreva o motivo em pelo menos 3 letras.
                            </span>
                          ) : null}
                        </label>
                      ) : null}
                      <p className="text-text-secondary text-xs">
                        Vale só para os produtos, depois das ofertas e do cupom. Fica registrado no
                        seu nome.
                      </p>
                    </div>
                  ) : null}
                </section>
              ) : null}
              <label className="block text-sm font-semibold">
                Observação do pedido
                <Textarea
                  className="mt-1"
                  maxLength={500}
                  value={orderNotes}
                  onChange={(event) => setOrderNotes(event.target.value)}
                  placeholder="Ex.: embalar separado"
                />
              </label>

              <fieldset>
                <legend className="font-bold">Pagamento</legend>
                <div className="mt-2 grid gap-2">
                  {availablePaymentMethods.map((method) => (
                    <label
                      key={method.value}
                      className={cn(
                        'border-border flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 text-sm font-semibold',
                        activePaymentMethod === method.value && 'border-garrafa-900! bg-garrafa-50',
                      )}
                    >
                      <input
                        type="radio"
                        name="pos-payment"
                        checked={activePaymentMethod === method.value}
                        onChange={() => {
                          setPaymentMethod(method.value);
                          if (modality === 'DELIVERY' && method.value !== 'PIX') {
                            setPaidNow(null);
                          }
                        }}
                        className="accent-garrafa-900 h-4 w-4"
                      />
                      {method.label}
                    </label>
                  ))}
                </div>
                {unavailableMethodLabel ? (
                  <p
                    role="alert"
                    className="bg-warning-light text-warning mt-2 rounded-xl p-3 text-sm font-semibold"
                  >
                    {unavailableMethodLabel} não está disponível para este pedido. Escolha outra
                    forma de pagamento.
                  </p>
                ) : null}
              </fieldset>
              {activePaymentMethod === 'PIX' ? (
                <section
                  className="border-border rounded-xl border p-3 text-center"
                  aria-labelledby="pos-pix-heading"
                >
                  <h3 id="pos-pix-heading" className="text-sm font-bold">
                    Pix para o cliente pagar
                  </h3>
                  {pixPayload ? (
                    <>
                      <div className="mt-2">
                        <PosPixQr
                          value={pixPayload}
                          label={`QR Code Pix de ${formatCurrency(currentTotal)}`}
                        />
                      </div>
                      <p className="mt-2 font-mono text-lg font-bold">
                        {formatCurrency(currentTotal)}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        onClick={() => void copyPixPayload()}
                      >
                        {pixCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                        {pixCopied ? 'Código copiado' : 'Copiar Pix copia e cola'}
                      </Button>
                      <p className="text-text-secondary mt-2 text-xs">
                        Chave: {initialData.settings?.pixKey}. Confira o pagamento no app do banco
                        antes de marcar como pago.
                      </p>
                    </>
                  ) : (
                    <p className="text-text-secondary mt-1 text-sm">
                      {quoteReady
                        ? `Chave Pix: ${initialData.settings?.pixKey ?? '—'}`
                        : 'O QR Code aparece quando o total terminar de atualizar.'}
                    </p>
                  )}
                </section>
              ) : null}
              {availablePaymentMethods.length === 0 ? (
                <p role="alert" className="bg-warning-light text-warning rounded-lg p-3 text-sm">
                  Nenhuma forma de pagamento está ligada para este tipo de pedido.
                </p>
              ) : null}
              {canChoosePaidNow ? (
                <fieldset>
                  <legend className="text-sm font-semibold">Recebimento</legend>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label
                      className={cn(
                        'border-border flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm',
                        !activePaidNow && 'border-garrafa-900! bg-garrafa-50',
                      )}
                    >
                      <input
                        type="radio"
                        name="pos-receipt"
                        className="accent-garrafa-900 size-5 shrink-0"
                        checked={!activePaidNow}
                        onChange={() => choosePaidNow(false)}
                      />
                      Receber depois
                    </label>
                    <label
                      className={cn(
                        'border-border flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm',
                        activePaidNow && 'border-garrafa-900! bg-garrafa-50',
                      )}
                    >
                      <input
                        type="radio"
                        name="pos-receipt"
                        className="accent-garrafa-900 size-5 shrink-0"
                        checked={activePaidNow}
                        onChange={() => choosePaidNow(true)}
                      />
                      Pago agora
                    </label>
                  </div>
                </fieldset>
              ) : (
                <p className="bg-info-light text-info rounded-lg p-3 text-sm">
                  {initialData.capabilities.canConfirmPayment
                    ? 'Dinheiro e cartão são recebidos na entrega.'
                    : 'Seu acesso não recebe pagamentos. O pedido fica como a receber.'}
                </p>
              )}
              {activePaymentMethod === 'CASH' ? (
                <label className="block text-sm font-semibold">
                  Valor recebido (R$)
                  <Input
                    className="mt-1"
                    inputMode="decimal"
                    value={changeFor}
                    onChange={(event) => setChangeFor(event.target.value)}
                    placeholder="Ex.: 100,00"
                  />
                  {changeForUnreadable ? (
                    <span className="text-error mt-1 block text-xs">
                      Valor inválido. Digite assim: 100,00
                    </span>
                  ) : changeForCents != null ? (
                    <span
                      className={cn(
                        'mt-1 block text-xs',
                        changeForCents < currentTotal ? 'text-error' : 'text-success',
                      )}
                    >
                      {changeForCents < currentTotal
                        ? `Valor menor que o total (${formatCurrency(currentTotal)}).`
                        : `Troco: ${formatCurrency(changeForCents - currentTotal)}`}
                    </span>
                  ) : null}
                </label>
              ) : null}
              <dl
                className="border-border space-y-2 border-t pt-4 text-sm"
                aria-busy={quoteUpdating}
              >
                {shownQuote ? (
                  <div className="flex justify-between">
                    <dt>Subtotal</dt>
                    <dd className="font-mono">{formatCurrency(shownQuote.subtotal)}</dd>
                  </div>
                ) : null}
                {promotionsDiscount > 0 ? (
                  <div className="text-success flex justify-between">
                    <dt>Promoções e cupom</dt>
                    <dd className="font-mono">-{formatCurrency(promotionsDiscount)}</dd>
                  </div>
                ) : null}
                {(shownQuote?.loyaltyDiscount ?? 0) > 0 ? (
                  <div className="text-success flex justify-between gap-3">
                    <dt>Prêmio da fidelidade</dt>
                    <dd className="font-mono whitespace-nowrap">
                      -{formatCurrency(shownQuote!.loyaltyDiscount ?? 0)}
                    </dd>
                  </div>
                ) : null}
                {(shownQuote?.manualDiscount ?? 0) > 0 ? (
                  <div className="text-success flex justify-between">
                    <dt>Desconto manual</dt>
                    <dd className="font-mono">
                      -{formatCurrency(shownQuote!.manualDiscount ?? 0)}
                    </dd>
                  </div>
                ) : null}
                {modality === 'DELIVERY' ? (
                  <div className="flex justify-between">
                    <dt>Entrega</dt>
                    <dd className="font-mono">
                      {shownQuote
                        ? formatCurrency(shownQuote.deliveryFee)
                        : quoteUpdating
                          ? 'Atualizando'
                          : 'A calcular'}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          ) : null}
        </div>
        {cart.length > 0 ? (
          <div className="border-border space-y-3 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))] xl:px-5">
            {quoteState === 'error' || submitError ? (
              <div
                role="alert"
                className="bg-error-light text-error flex items-start gap-2 rounded-xl p-3 text-sm font-semibold"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1">{submitError ?? quoteError}</span>
                {quoteState === 'error' ? (
                  <button
                    type="button"
                    className="shrink-0 underline underline-offset-2"
                    onClick={() => setQuoteRevision((value) => value + 1)}
                  >
                    Tentar de novo
                  </button>
                ) : null}
              </div>
            ) : null}
            {blockingMessages.length > 0 ? (
              <div
                role="alert"
                className="bg-error-light text-error flex items-start gap-2 rounded-xl p-3 text-sm font-semibold"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-1">
                  {blockingMessages.map((message) => (
                    <p key={message}>{message}</p>
                  ))}
                </div>
              </div>
            ) : null}
            {postalCodeIncomplete ? (
              <p className="bg-error-light text-error rounded-xl p-3 text-sm font-semibold">
                Confira o CEP do endereço para finalizar.
              </p>
            ) : null}
            {quote?.availabilityWarning ? (
              <div className="bg-warning-light text-warning rounded-xl p-3 text-sm font-semibold">
                {quote.availabilityWarning}
              </div>
            ) : null}

            <dl>
              <div className="flex items-baseline justify-between text-lg font-bold">
                <dt>
                  {shownQuote || quoteUpdating ? 'Total' : 'Soma dos itens'}
                  {quoteUpdating ? (
                    <span className="text-text-secondary ml-2 text-xs font-medium">
                      Atualizando
                    </span>
                  ) : null}
                </dt>
                <dd className="text-brand-700 font-mono text-xl">{formatCurrency(displayTotal)}</dd>
              </div>
            </dl>
            <span className="sr-only" aria-live="polite">
              {quoteState === 'loading'
                ? 'Recalculando total.'
                : quoteState === 'ready'
                  ? `Total atualizado: ${formatCurrency(currentTotal)}.`
                  : ''}
            </span>
            <Button
              className="w-full"
              size="lg"
              disabled={finalizeBlocked}
              data-pos-finalize=""
              onClick={finalizeOrder}
            >
              {submitState === 'loading' ? <Loader2 className="animate-spin" /> : <Check />}{' '}
              {submitState === 'loading' ? 'Finalizando…' : 'Finalizar pedido'}
            </Button>
          </div>
        ) : null}
      </aside>

      {cart.length > 0 && !cartOpen ? (
        <div className="border-border bg-surface fixed inset-x-0 bottom-0 z-30 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
          {/* No celular, finalizar só dentro do pedido, depois de ver o pagamento. */}
          <Button
            className="h-14 w-full justify-between rounded-xl px-4 text-base"
            aria-controls="pos-order-panel"
            aria-expanded={cartOpen}
            onClick={() => setCartOpen(true)}
          >
            <span className="flex items-center gap-2">
              <ShoppingBag className="size-5!" aria-hidden="true" />
              <span className="sr-only">Ver pedido: </span>
              {countLabel(cartUnits, 'item', 'itens')}
            </span>
            <span className="flex items-center gap-2">
              {formatCurrency(displayTotal)}
              <ArrowRight className="size-5!" aria-hidden="true" />
            </span>
          </Button>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Limpar o pedido?"
        description="Os itens e os dados digitados serão apagados."
        confirmLabel="Limpar pedido"
        cancelLabel="Manter pedido"
        destructive
        onConfirm={clearOrder}
      />
      <PosSettingsDialog
        data={initialData}
        operations={operations}
        onOperationsChange={setOperations}
        onError={setOperationError}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />
      <PosDraftsSheet
        drafts={drafts}
        busy={operationState === 'loading'}
        open={draftsOpen}
        onOpenChange={setDraftsOpen}
        onResume={(draftId) => openOrder({ kind: 'draft', draftId })}
        onDiscard={discardDraft}
      />
      <PosRecentOrdersSheet
        orders={operations.recentOrders}
        busy={operationState === 'loading'}
        open={recentsOpen}
        onOpenChange={setRecentsOpen}
        onRepeat={(orderId) => openOrder({ kind: 'order', orderId, keepCustomer: false })}
      />
      <PosShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} />
      <ProductDialog
        key={`${productDialog?.id ?? 'no-product'}:${editingLine?.lineId ?? 'new'}`}
        // O adicional pode acabar com a janela aberta.
        product={
          initialData.products.find((product) => product.id === productDialog?.id) ?? productDialog
        }
        initialLine={editingLine}
        open={Boolean(productDialog)}
        onOpenChange={(open) => {
          if (open) return;
          setProductDialog(null);
          setEditingLine(null);
        }}
        onAdd={(line) =>
          setCart((current) =>
            editingLine ? replaceCartLine(current, line) : addCartLine(current, line),
          )
        }
      />
      <OfferDialog
        key={offerDialog?.id ?? 'no-offer'}
        offer={offerDialog}
        open={Boolean(offerDialog)}
        onOpenChange={(open) => !open && setOfferDialog(null)}
        onAdd={(line) => setCart((current) => addCartLine(current, line))}
      />
      <CashMovementSheet
        storeId={initialData.store.id}
        open={cashOpen}
        onOpenChange={setCashOpen}
      />
      <PosChoiceDialog
        open={Boolean(replacing)}
        title="Já existe um pedido aberto"
        description={`Ele tem ${countLabel(cartUnits, 'item', 'itens')}. O que fazer com ele?`}
        choices={[
          {
            label: 'Guardar o pedido atual',
            onChoose: () => replacing && void replaceOrder(replacing, true),
          },
          {
            label: 'Substituir o pedido atual',
            onChoose: () => replacing && void replaceOrder(replacing, false),
          },
          { label: 'Cancelar', onChoose: () => setReplacing(null) },
        ]}
        onClose={() => setReplacing(null)}
      />
      <PosChoiceDialog
        open={Boolean(leftover)}
        title="Continuar o pedido que ficou aberto?"
        description={
          leftover
            ? `${countLabel(
                leftover.intent.items.reduce((sum, item) => sum + item.quantity, 0),
                'item',
                'itens',
              )}, das ${formatClock(leftover.savedAt)}. Os preços e o que acabou são conferidos de novo.`
            : ''
        }
        choices={[
          { label: 'Continuar', onChoose: () => leftover && takeLeftover(leftover) },
          {
            label: 'Descartar',
            onChoose: () => {
              if (leftover) removePosCart(deviceScope, leftover.tabId);
              setLeftover(null);
            },
          },
        ]}
        onClose={() => setLeftover(null)}
      />
      {submission.phase === 'checking' ? (
        <PosSubmissionStatus reason={submission.reason} onCheckNow={submission.checkNow} />
      ) : null}
    </main>
  );
}
