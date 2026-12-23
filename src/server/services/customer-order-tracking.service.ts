import 'server-only';

import type {
  OrderCancellationReasonCode,
  OrderModality,
  OrderStatus,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import { storeAssetUrl } from '@/features/assets/urls';
import { privateCustomerOrderChannel } from '@/lib/pusher/customer-channel';
import { getDb } from '@/server/database/client';
import {
  getFullPublicOrderDetailsByToken,
  getOrderTrackingStateByPublicToken,
  hasActiveOrderTrackingToken,
} from '@/server/repositories/order.repository';
import type {
  CustomerOrderDetailsDTO,
  CustomerOrderSummaryDTO,
  CustomerOrderTrackingStateDTO,
} from '@/types/order-tracking';

interface TrackingSnapshot {
  orderNumber: number;
  modality: OrderModality;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  version: number;
  createdAt: Date;
  statusChangedAt: Date;
  preparingAt: Date | null;
  readyAt: Date | null;
  dispatchedAt: Date | null;
  promisedFulfillmentMinAt: Date | null;
  promisedFulfillmentMaxAt: Date | null;
  scheduledFor?: Date | null;
  updatedAt: Date;
  cancellationReasonCode: OrderCancellationReasonCode | null;
  estimatedTimeMinMinutes: number;
  estimatedTimeMaxMinutes: number;
  total?: number | null;
  items?: Array<{
    productId?: string;
    productName: string;
    unitPrice: number;
    quantity: number;
  }>;
}

const cancellationMessages: Record<OrderCancellationReasonCode, string> = {
  CUSTOMER_REQUEST: 'O pedido foi cancelado conforme solicitado.',
  PRODUCT_UNAVAILABLE: 'A loja cancelou o pedido porque um item ficou indisponível.',
  STORE_UNABLE_TO_FULFILL: 'A loja não conseguiu preparar este pedido e realizou o cancelamento.',
  ADDRESS_PROBLEM: 'A entrega não pôde ser concluída por um problema com o endereço.',
  PAYMENT_NOT_IDENTIFIED: 'O pagamento não foi identificado e o pedido foi cancelado.',
  ONLINE_PAYMENT_CREATION_FAILED:
    'Não foi possível gerar a cobrança Pix. Você pode refazer o pedido e escolher outra forma de pagamento.',
  PIX_EXPIRED: 'O prazo para pagar o Pix terminou. Refazer o pedido gerará uma nova cobrança.',
  PROVIDER_CANCELLED: 'A cobrança Pix foi cancelada pelo Mercado Pago.',
  DUPLICATE_ORDER: 'Este pedido foi identificado como duplicado e cancelado.',
  FRAUD_SUSPECTED: 'O pedido foi cancelado pela loja. Entre em contato se precisar de ajuda.',
  OTHER: 'O pedido foi cancelado pela loja. Entre em contato para mais informações.',
};

const publicPaymentStatusLabels: Record<PaymentStatus, string> = {
  PENDING: 'Pagamento pendente',
  CUSTOMER_REPORTED_PAID: 'Pagamento informado',
  PAID: 'Pagamento confirmado',
  FAILED: 'Pagamento não identificado',
  CANCELLED: 'Pagamento cancelado',
  REFUNDED: 'Pagamento reembolsado',
};

export function getPublicPaymentStatusLabel(input: {
  paymentStatus: PaymentStatus;
  provider: string | null;
  cancellationReasonCode: OrderCancellationReasonCode | null;
}) {
  if (input.provider === 'MERCADO_PAGO' && input.paymentStatus === 'FAILED') {
    if (input.cancellationReasonCode === 'ONLINE_PAYMENT_CREATION_FAILED') {
      return 'Falha ao gerar o Pix';
    }
    if (input.cancellationReasonCode === 'PIX_EXPIRED') return 'Pix expirado';
    if (input.cancellationReasonCode === 'PROVIDER_CANCELLED') return 'Pix cancelado';
  }
  return publicPaymentStatusLabels[input.paymentStatus];
}

function addMinutes(value: Date, minutes: number) {
  return new Date(value.getTime() + Math.max(0, minutes) * 60_000);
}

function estimateLabel(snapshot: TrackingSnapshot) {
  if (snapshot.scheduledFor) {
    return snapshot.modality === 'PICKUP' ? 'Retirada agendada' : 'Entrega agendada';
  }
  if (snapshot.modality === 'PICKUP') return 'Previsão para retirada';
  if (snapshot.modality === 'DINE_IN') return 'Previsão para ficar pronto';
  return 'Previsão de chegada';
}

/** Início da etapa atual, usado para refazer a previsão quando a original venceu. */
function currentStageStart(snapshot: TrackingSnapshot): Date | null {
  switch (snapshot.status) {
    case 'CONFIRMED':
      return snapshot.statusChangedAt;
    case 'PREPARING':
      return snapshot.preparingAt ?? snapshot.statusChangedAt;
    case 'OUT_FOR_DELIVERY':
      return snapshot.dispatchedAt ?? snapshot.statusChangedAt;
    default:
      // Antes do aceite a loja ainda não se comprometeu com um horário.
      return null;
  }
}

function windowFrom(
  snapshot: TrackingSnapshot,
  base: Date | null,
  now: Date,
): CustomerOrderTrackingStateDTO['estimate'] {
  if (!base) return null;
  const maxAt = addMinutes(base, snapshot.estimatedTimeMaxMinutes);
  // Um horário que já passou confunde mais do que ajuda.
  if (maxAt < now) return null;
  return {
    label: estimateLabel(snapshot),
    minAt: addMinutes(base, snapshot.estimatedTimeMinMinutes).toISOString(),
    maxAt: maxAt.toISOString(),
  };
}

/**
 * Janela que já venceu com o pedido ainda aberto. Sumir com a hora deixava o
 * cliente sem nada justo quando ele mais quer saber; a tela vira um aviso de atraso.
 */
function lateWindow(
  snapshot: TrackingSnapshot,
  base: Date | null,
  promised: { minAt: Date; maxAt: Date } | null,
): CustomerOrderTrackingStateDTO['estimate'] {
  const minAt = base ? addMinutes(base, snapshot.estimatedTimeMinMinutes) : promised?.minAt;
  const maxAt = base ? addMinutes(base, snapshot.estimatedTimeMaxMinutes) : promised?.maxAt;
  if (!minAt || !maxAt) return null;
  return {
    label: estimateLabel(snapshot),
    minAt: minAt.toISOString(),
    maxAt: maxAt.toISOString(),
    late: true,
  };
}

function estimate(
  snapshot: TrackingSnapshot,
  now: Date,
): CustomerOrderTrackingStateDTO['estimate'] {
  if (snapshot.status === 'AWAITING_PAYMENT') return null;
  if (snapshot.status === 'DELIVERED' || snapshot.status === 'CANCELLED') return null;
  if (snapshot.status === 'READY') return null;

  if (snapshot.promisedFulfillmentMinAt && snapshot.promisedFulfillmentMaxAt) {
    // A janela agendada foi escolhida pelo cliente; a promessa do checkout vale
    // enquanto não vence (mesmo que a configuração da loja mude depois).
    if (snapshot.scheduledFor || snapshot.promisedFulfillmentMaxAt >= now) {
      return {
        label: estimateLabel(snapshot),
        minAt: snapshot.promisedFulfillmentMinAt.toISOString(),
        maxAt: snapshot.promisedFulfillmentMaxAt.toISOString(),
        ...(snapshot.scheduledFor ? { scheduled: true } : {}),
      };
    }
    const stageStart = currentStageStart(snapshot);
    return (
      windowFrom(snapshot, stageStart, now) ??
      lateWindow(snapshot, stageStart, {
        minAt: snapshot.promisedFulfillmentMinAt,
        maxAt: snapshot.promisedFulfillmentMaxAt,
      })
    );
  }

  // Pedidos anteriores à introdução do snapshot continuam acompanháveis.
  // Somente esse legado recalcula a janela com a configuração atual da loja.
  const base =
    snapshot.status === 'OUT_FOR_DELIVERY'
      ? (snapshot.dispatchedAt ?? snapshot.statusChangedAt)
      : snapshot.status === 'PREPARING'
        ? (snapshot.preparingAt ?? snapshot.statusChangedAt)
        : snapshot.createdAt;
  const legacy = windowFrom(snapshot, base, now) ?? lateWindow(snapshot, base, null);
  if (!legacy) return null;
  return {
    ...legacy,
    label:
      snapshot.status === 'OUT_FOR_DELIVERY'
        ? 'Previsão de chegada'
        : snapshot.modality === 'PICKUP'
          ? 'Previsão para retirada'
          : snapshot.modality === 'DINE_IN'
            ? 'Previsão para ficar pronto'
            : 'Previsão do pedido',
  };
}

export function toCustomerOrderTrackingState(
  snapshot: TrackingSnapshot,
  now = new Date(),
): CustomerOrderTrackingStateDTO {
  const itemsSummary =
    snapshot.items && snapshot.items.length > 0
      ? snapshot.items.map((item) => `${item.quantity}x ${item.productName}`).join(', ')
      : null;

  return {
    orderNumber: snapshot.orderNumber,
    modality: snapshot.modality,
    status: snapshot.status,
    paymentStatus: snapshot.paymentStatus,
    version: snapshot.version,
    statusChangedAt: snapshot.statusChangedAt.toISOString(),
    updatedAt: snapshot.updatedAt.toISOString(),
    estimate: estimate(snapshot, now),
    cancellationMessage:
      snapshot.status === 'CANCELLED'
        ? snapshot.cancellationReasonCode
          ? cancellationMessages[snapshot.cancellationReasonCode]
          : 'O pedido foi cancelado pela loja. Entre em contato para mais informações.'
        : null,
    cancellationReasonCode: snapshot.cancellationReasonCode,
    totalCents: snapshot.total ?? null,
    itemsSummary,
    items: snapshot.items ?? null,
  };
}

export async function getCustomerOrderTrackingState(publicToken: string, storeSlug: string) {
  const order = await getOrderTrackingStateByPublicToken(publicToken, storeSlug);
  if (!order) return null;
  return toCustomerOrderTrackingState({
    ...order,
    estimatedTimeMinMinutes: order.store.settings?.estimatedTimeMinMinutes ?? 30,
    estimatedTimeMaxMinutes: order.store.settings?.estimatedTimeMaxMinutes ?? 50,
  });
}

export const customerOrderSummarySelect = {
  tenantId: true,
  storeId: true,
  publicToken: true,
  orderNumber: true,
  total: true,
  items: {
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: {
      productId: true,
      productName: true,
      unitPrice: true,
      quantity: true,
      imageUrl: true,
      imageAssetId: true,
    },
  },
  modality: true,
  status: true,
  paymentStatus: true,
  version: true,
  createdAt: true,
  statusChangedAt: true,
  preparingAt: true,
  readyAt: true,
  dispatchedAt: true,
  promisedFulfillmentMinAt: true,
  promisedFulfillmentMaxAt: true,
  scheduledFor: true,
  updatedAt: true,
  cancellationReasonCode: true,
  mercadoPagoPayment: { select: { creationStatus: true, qrCode: true, expiresAt: true } },
  store: {
    select: {
      settings: { select: { estimatedTimeMinMinutes: true, estimatedTimeMaxMinutes: true } },
    },
  },
} satisfies Prisma.OrderSelect;

type CustomerOrderSummaryRow = Prisma.OrderGetPayload<{
  select: typeof customerOrderSummarySelect;
}>;

/** Pedido parado há mais tempo que isto, depois da previsão, fica "sem atualização". */
const STALE_AFTER_FORECAST_MS = 2 * 60 * 60_000;

/** Segundos até o vencimento pelo relógio do servidor; o do celular pode estar errado. */
export function secondsUntil(date: Date | null | undefined, now = new Date()) {
  return date ? Math.max(0, Math.ceil((date.getTime() - now.getTime()) / 1_000)) : null;
}

/** A previsão do acompanhamento, ou a prometida quando a etapa atual não recalcula outra. */
function summaryForecast(
  snapshot: TrackingSnapshot,
  current: CustomerOrderTrackingStateDTO['estimate'],
) {
  if (['AWAITING_PAYMENT', 'DELIVERED', 'CANCELLED'].includes(snapshot.status)) return null;
  if (current) {
    return { minAt: current.minAt, maxAt: current.maxAt, scheduled: Boolean(current.scheduled) };
  }
  const minAt =
    snapshot.promisedFulfillmentMinAt ??
    addMinutes(snapshot.createdAt, snapshot.estimatedTimeMinMinutes);
  const maxAt =
    snapshot.promisedFulfillmentMaxAt ??
    addMinutes(snapshot.createdAt, snapshot.estimatedTimeMaxMinutes);
  return {
    minAt: minAt.toISOString(),
    maxAt: maxAt.toISOString(),
    scheduled: Boolean(snapshot.scheduledFor),
  };
}

function summaryDelay(
  snapshot: TrackingSnapshot,
  forecast: CustomerOrderSummaryDTO['forecast'],
  now: Date,
): CustomerOrderSummaryDTO['delay'] {
  if (!forecast) return null;
  const maxAt = Date.parse(forecast.maxAt);
  if (maxAt >= now.getTime()) return null;
  // Uma mudança de etapa depois da previsão também é notícia da loja.
  const lastNews = Math.max(maxAt, snapshot.statusChangedAt.getTime());
  if (now.getTime() - lastNews > STALE_AFTER_FORECAST_MS) return 'STALE';
  // Pronto no balcão ou na mesa: a loja já fez a parte dela.
  return snapshot.status === 'READY' && snapshot.modality !== 'DELIVERY' ? null : 'LATE';
}

/** Monta os pedidos da aba Pedidos, do aparelho ou da conta, com as mesmas regras. */
export async function toCustomerOrderSummaries(
  orders: CustomerOrderSummaryRow[],
  now = new Date(),
): Promise<CustomerOrderSummaryDTO[]> {
  const hasImage = (item: { imageAssetId: string | null; imageUrl: string | null }) =>
    Boolean(item.imageAssetId || item.imageUrl);
  // Pedidos antigos não guardaram a foto: usa a do produto, numa consulta só.
  const productIds = [
    ...new Set(
      orders
        .filter((order) => !order.items.some(hasImage))
        .flatMap((order) => order.items.map((item) => item.productId))
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const [first] = orders;
  const products =
    first && productIds.length > 0
      ? await getDb().product.findMany({
          where: { tenantId: first.tenantId, storeId: first.storeId, id: { in: productIds } },
          select: { id: true, imageUrl: true, imageAssetId: true },
        })
      : [];
  const productImages = new Map(products.map((product) => [product.id, product]));

  return Promise.all(
    orders.map(async (order) => {
      const snapshot: TrackingSnapshot = {
        ...order,
        items: order.items.map(({ productId, productName, unitPrice, quantity }) => ({
          productId,
          productName,
          unitPrice,
          quantity,
        })),
        estimatedTimeMinMinutes: order.store.settings?.estimatedTimeMinMinutes ?? 30,
        estimatedTimeMaxMinutes: order.store.settings?.estimatedTimeMaxMinutes ?? 50,
      };
      const state = toCustomerOrderTrackingState(snapshot, now);
      const forecast = summaryForecast(snapshot, state.estimate);
      const image =
        order.items.find(hasImage) ??
        order.items
          .map((item) => productImages.get(item.productId))
          .find((product) => product && hasImage(product));
      const open = order.status !== 'DELIVERED' && order.status !== 'CANCELLED';
      const pix = order.status === 'AWAITING_PAYMENT' ? order.mercadoPagoPayment : null;
      return {
        ...state,
        createdAt: order.createdAt.toISOString(),
        image: image ? { assetId: image.imageAssetId, url: image.imageUrl } : null,
        forecast,
        delay: summaryDelay(snapshot, forecast, now),
        pix: pix
          ? {
              creationStatus: pix.creationStatus,
              qrCode: pix.qrCode,
              remainingSeconds: secondsUntil(pix.expiresAt, now),
            }
          : null,
        channelName: open ? await privateCustomerOrderChannel(order.publicToken) : null,
      };
    }),
  );
}

export async function getCustomerOrderTrackingStates(
  publicTokens: string[],
  storeSlug: string,
): Promise<Array<CustomerOrderSummaryDTO | null>> {
  if (publicTokens.length === 0) return [];
  const orders = await getDb().order.findMany({
    where: {
      publicToken: { in: publicTokens },
      publicTokenExpiresAt: { gt: new Date() },
      store: { slug: storeSlug },
    },
    select: customerOrderSummarySelect,
  });
  const summaries = await toCustomerOrderSummaries(orders);
  const states = new Map(orders.map((order, index) => [order.publicToken, summaries[index]!]));
  return publicTokens.map((token) => states.get(token) ?? null);
}

export function canAuthorizeCustomerOrderTracking(publicToken: string, storeSlug: string) {
  return hasActiveOrderTrackingToken(publicToken, storeSlug);
}

const paymentMethodLabels: Record<string, string> = {
  PIX: 'Pix',
  CASH: 'Dinheiro',
  CARD_ON_DELIVERY: 'Cartão no recebimento',
  CARD_IN_PERSON: 'Cartão na mesa',
};

const statusLabels: Record<OrderStatus, string> = {
  PENDING: 'Recebido',
  AWAITING_PAYMENT: 'Aguardando pagamento',
  CONFIRMED: 'Confirmado',
  PREPARING: 'Em preparo',
  READY: 'Pronto',
  OUT_FOR_DELIVERY: 'Saiu para entrega',
  DELIVERED: 'Concluído',
  CANCELLED: 'Cancelado',
};

export async function getCustomerOrderDetails(
  publicToken: string,
  storeSlug: string,
): Promise<CustomerOrderDetailsDTO | null> {
  const order = await getFullPublicOrderDetailsByToken(publicToken, storeSlug);
  if (!order) return null;

  const productIds = order.items
    .filter((item) => !item.imageAssetId && !item.imageUrl)
    .map((item) => item.productId)
    .filter((id): id is string => Boolean(id));

  const products =
    productIds.length > 0
      ? await getDb().product.findMany({
          where: {
            tenantId: order.tenantId,
            storeId: order.storeId,
            id: { in: productIds },
          },
          select: { id: true, imageUrl: true, imageAssetId: true },
        })
      : [];

  const productMap = new Map<
    string,
    { id: string; imageUrl: string | null; imageAssetId: string | null }
  >(products.map((p) => [p.id, p]));

  const formattedItems = order.items.map((item) => {
    const p = item.productId ? productMap.get(item.productId) : null;
    const imageAssetId = item.imageAssetId ?? p?.imageAssetId ?? null;
    const legacyImageUrl = item.imageUrl ?? p?.imageUrl ?? null;
    const imageUrl = imageAssetId ? storeAssetUrl(imageAssetId, 192) : legacyImageUrl;
    return {
      id: item.id,
      productId: item.productId ?? undefined,
      productName: item.productName,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      notes: item.notes,
      itemTotal: item.itemTotal,
      imageUrl,
      imageAssetId,
      options: item.options,
    };
  });

  const timelineSteps: Array<{ status: OrderStatus; label: string; date: Date | null }> = [
    { status: 'PENDING', label: 'Pedido recebido', date: order.createdAt },
    { status: 'CONFIRMED', label: 'Pedido confirmado', date: order.acceptedAt },
    { status: 'PREPARING', label: 'Em preparo', date: order.preparingAt },
    { status: 'READY', label: 'Pronto', date: order.readyAt },
  ];

  if (order.modality === 'DELIVERY') {
    timelineSteps.push({
      status: 'OUT_FOR_DELIVERY',
      label: 'Saiu para entrega',
      date: order.dispatchedAt,
    });
  }

  timelineSteps.push({
    status: 'DELIVERED',
    label:
      order.modality === 'DELIVERY'
        ? 'Entregue'
        : order.modality === 'DINE_IN'
          ? 'Entregue na mesa'
          : 'Retirado',
    date: order.deliveredAt,
  });

  const statusOrder: OrderStatus[] = [
    'PENDING',
    'CONFIRMED',
    'PREPARING',
    'READY',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
  ];
  const currentIndex = statusOrder.indexOf(order.status);

  const events =
    order.status === 'CANCELLED'
      ? [
          {
            status: 'PENDING' as OrderStatus,
            label: 'Pedido recebido',
            timestamp: order.createdAt.toISOString(),
            completed: true,
            current: false,
          },
          {
            status: 'CANCELLED' as OrderStatus,
            label: 'Pedido cancelado',
            timestamp: (order.cancelledAt ?? order.statusChangedAt).toISOString(),
            completed: true,
            current: true,
          },
        ]
      : timelineSteps
          .filter((_, idx) => currentIndex >= 0 && idx <= currentIndex)
          .map((step) => {
            const isCurrent = order.status === step.status;
            return {
              status: step.status,
              label: step.label,
              timestamp: step.date ? step.date.toISOString() : order.createdAt.toISOString(),
              completed: true,
              current: isCurrent,
            };
          });

  const addressParts = [
    order.deliveryStreet,
    order.deliveryNumber,
    order.deliveryNeighborhood,
    order.deliveryCity,
    order.deliveryComplement ? `(${order.deliveryComplement})` : null,
  ].filter(Boolean);

  const deliveryAddress = addressParts.length > 0 ? addressParts.join(', ') : null;

  return {
    orderNumber: order.orderNumber,
    status: order.status,
    statusLabel: statusLabels[order.status] ?? order.status,
    statusChangedAt: order.statusChangedAt.toISOString(),
    createdAt: order.createdAt.toISOString(),
    modality: order.modality,
    paymentMethod: paymentMethodLabels[order.paymentMethod] ?? order.paymentMethod,
    paymentStatus: order.paymentStatus,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    discount: order.discount,
    total: order.total,
    deliveryAddress,
    events,
    items: formattedItems,
  };
}
