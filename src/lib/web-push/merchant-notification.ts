import type { OrderModality } from '@prisma/client';

import { MERCHANT_ICONS, MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { storePwaIconUrl } from '@/features/assets/urls';
import { formatCurrency } from '@/lib/utils';
import { sha256Topic } from '@/lib/web-push/base64url';

export interface MerchantNewOrderNotificationInput {
  eventId: string;
  orderId: string;
  orderNumber: number;
  orderVersion: number;
  storeId: string;
  storeName: string;
  origin: string;
  total: number;
  modality: OrderModality;
  itemCount: number;
  includeStoreName: boolean;
  pendingActionableCount: number;
  iconAssetId: string | null;
}

export interface MerchantOperationalSlaNotificationInput {
  alertId: string;
  orderId: string;
  orderNumber: number;
  orderVersion: number;
  storeId: string;
  storeName: string;
  origin: string;
  includeStoreName: boolean;
  pendingActionableCount: number;
  iconAssetId: string | null;
  reminderStage: 'WARNING' | 'CRITICAL';
  elapsedMinutes: number;
}

function itemLabel(count: number) {
  return `${count} ${count === 1 ? 'item' : 'itens'}`;
}

export async function buildMerchantNewOrderNotification(input: MerchantNewOrderNotificationInput) {
  const query = new URLSearchParams({ store: input.storeId, order: input.orderId });
  const relativeUrl = `/dashboard/orders/open?${query.toString()}`;
  const topic = await sha256Topic(`merchant:${input.orderId}`);
  const tag = `merchant-order-${topic}`;
  const details = [
    formatCurrency(input.total),
    input.modality === 'DELIVERY' ? 'Entrega' : input.modality === 'DINE_IN' ? 'Salão' : 'Retirada',
    itemLabel(input.itemCount),
  ];
  if (input.includeStoreName) details.unshift(input.storeName);
  const icon = new URL(
    input.iconAssetId ? storePwaIconUrl(input.iconAssetId, 'any-192') : MERCHANT_ICONS.any192,
    input.origin,
  ).toString();

  return {
    topic,
    payload: {
      web_push: 8030,
      notification: {
        title: `Novo pedido #${input.orderNumber}`,
        body: details.join(' • '),
        navigate: new URL(relativeUrl, input.origin).toString(),
        icon,
        tag,
        lang: 'pt-BR',
        dir: 'ltr',
        renotify: true,
        requireInteraction: true,
        actions: [{ action: 'open-order', title: 'Abrir pedido' }],
      },
      pedidolocal: {
        schemaVersion: 1,
        audience: 'merchant',
        type: 'new-order',
        eventId: input.eventId,
        orderVersion: input.orderVersion,
        relativeUrl,
        tag,
        pendingActionableCount: Math.max(0, input.pendingActionableCount),
      },
    },
  } as const;
}

export async function buildMerchantOperationalSlaNotification(
  input: MerchantOperationalSlaNotificationInput,
) {
  const query = new URLSearchParams({ store: input.storeId, order: input.orderId });
  const relativeUrl = `/dashboard/orders/open?${query.toString()}`;
  const topic = await sha256Topic(`merchant:${input.orderId}`);
  const tag = `merchant-order-${topic}`;
  const baseBody =
    input.reminderStage === 'CRITICAL'
      ? 'Este pedido está há 4 min sem aceite.'
      : 'Este pedido ainda não foi aceito. Abra para conferir.';
  const body = input.includeStoreName ? `${input.storeName} • ${baseBody}` : baseBody;
  const icon = new URL(
    input.iconAssetId ? storePwaIconUrl(input.iconAssetId, 'any-192') : MERCHANT_ICONS.any192,
    input.origin,
  ).toString();

  return {
    topic,
    payload: {
      web_push: 8030,
      notification: {
        title:
          input.reminderStage === 'CRITICAL'
            ? `Atenção ao pedido #${input.orderNumber}`
            : `Pedido #${input.orderNumber} aguardando`,
        body,
        navigate: new URL(relativeUrl, input.origin).toString(),
        icon,
        tag,
        lang: 'pt-BR',
        dir: 'ltr',
        renotify: true,
        requireInteraction: input.reminderStage === 'CRITICAL',
        actions: [{ action: 'open-order', title: 'Abrir pedido' }],
      },
      pedidolocal: {
        schemaVersion: 1,
        audience: 'merchant',
        type: 'new-order',
        reminderStage: input.reminderStage,
        eventId: input.alertId,
        orderVersion: input.orderVersion,
        relativeUrl,
        tag,
        pendingActionableCount: Math.max(0, input.pendingActionableCount),
      },
    },
  } as const;
}

export function buildMerchantTestNotification(
  origin: string,
  text = {
    title: MERCHANT_BRAND_NAME as string,
    body: 'Notificações funcionando. Este dispositivo está pronto para receber novos pedidos.',
  },
) {
  const relativeUrl = '/dashboard/orders';
  return {
    topic: 'pedidolocal-merchant-test',
    payload: {
      web_push: 8030,
      notification: {
        ...text,
        navigate: new URL(relativeUrl, origin).toString(),
        icon: new URL(MERCHANT_ICONS.any192, origin).toString(),
        tag: 'pedidolocal-merchant-test',
        lang: 'pt-BR',
        dir: 'ltr',
        renotify: false,
        requireInteraction: false,
      },
      pedidolocal: {
        schemaVersion: 1,
        audience: 'merchant',
        type: 'test',
        relativeUrl,
        tag: 'pedidolocal-merchant-test',
      },
    },
  } as const;
}

/** Mesa chamou a equipe ou pediu a conta; abre o Salão da loja certa. */
export function buildMerchantDiningRequestNotification(input: {
  origin: string;
  storeId: string;
  storeName: string;
  requestId: string;
  requestType: 'ASSISTANCE' | 'BILL';
  tableLabel: string;
}) {
  const relativeUrl = `/dashboard/dining-room/open?store=${input.storeId}`;
  const tag = `pedidolocal-dining-request-${input.requestId}`;
  return {
    topic: `pl-dining-${input.requestId.slice(0, 18)}`,
    payload: {
      web_push: 8030,
      notification: {
        title: `${input.tableLabel} ${
          input.requestType === 'BILL' ? 'pediu a conta' : 'chamou a equipe'
        }`.slice(0, 120),
        body: input.storeName.slice(0, 200),
        navigate: new URL(relativeUrl, input.origin).toString(),
        icon: new URL(MERCHANT_ICONS.any192, input.origin).toString(),
        tag,
        lang: 'pt-BR',
        dir: 'ltr',
        renotify: false,
        requireInteraction: true,
      },
      pedidolocal: {
        schemaVersion: 1,
        audience: 'merchant',
        type: 'dining-request',
        relativeUrl,
        tag,
      },
    },
  } as const;
}

/**
 * Aviso da central de notificações. Usa o tipo e o endereço de pedido que o service
 * worker já aceita: mudá-lo ofereceria "nova versão" também a quem está no cardápio, e
 * um aparelho ainda com a versão antiga mostraria o texto do cliente. Quando não é um
 * pedido novo, `order` leva o id do aviso, e `/dashboard/orders/open` abre a tela certa.
 */
export async function buildMerchantStoreNotification(input: {
  origin: string;
  storeId: string;
  /** Só quando o aparelho recebe avisos de mais de uma loja. */
  storeName: string | null;
  notificationId: string;
  /** Pedido novo: troca o aviso anterior do mesmo pedido em vez de empilhar. */
  orderId: string | null;
  title: string;
  body: string;
}) {
  const query = new URLSearchParams({
    store: input.storeId,
    order: input.orderId ?? input.notificationId,
  });
  const relativeUrl = `/dashboard/orders/open?${query.toString()}`;
  const topic = await sha256Topic(
    input.orderId ? `merchant:${input.orderId}` : `notification:${input.notificationId}`,
  );
  const tag = input.orderId ? `merchant-order-${topic}` : `merchant-notification-${topic}`;
  return {
    topic,
    payload: {
      web_push: 8030,
      notification: {
        title: input.title.slice(0, 120),
        body: [input.storeName, input.body].filter(Boolean).join(' • ').slice(0, 300),
        navigate: new URL(relativeUrl, input.origin).toString(),
        icon: new URL(MERCHANT_ICONS.any192, input.origin).toString(),
        tag,
        lang: 'pt-BR',
        dir: 'ltr',
        renotify: true,
        requireInteraction: Boolean(input.orderId),
      },
      pedidolocal: {
        schemaVersion: 1,
        audience: 'merchant',
        type: 'new-order',
        // Tocar não zera o contador do ícone: outros pedidos podem seguir esperando.
        reminderStage: 'NOTICE',
        relativeUrl,
        tag,
      },
    },
  } as const;
}

/**
 * Aviso da mensalidade do PedidoLocal para o dono. Abre a fatura, que vale para
 * qualquer loja dele; o teste, sem fatura, abre "Plano e cobrança".
 */
export function buildMerchantBillingNotification(input: {
  origin: string;
  storeId: string;
  storeName: string;
  invoiceId: string | null;
  title: string;
  body: string;
}) {
  const relativeUrl = input.invoiceId
    ? `/dashboard/plan/invoices/${input.invoiceId}`
    : '/dashboard/plan';
  const tag = `pedidolocal-billing-${input.storeId}`;
  return {
    topic: `pl-billing-${input.storeId.slice(0, 18)}`,
    payload: {
      web_push: 8030,
      notification: {
        title: input.title.slice(0, 120),
        body: `${input.storeName} • ${input.body}`.slice(0, 200),
        navigate: new URL(relativeUrl, input.origin).toString(),
        icon: new URL(MERCHANT_ICONS.any192, input.origin).toString(),
        tag,
        lang: 'pt-BR',
        dir: 'ltr',
        renotify: true,
        requireInteraction: false,
      },
      pedidolocal: {
        schemaVersion: 1,
        audience: 'merchant',
        type: 'billing',
        relativeUrl,
        tag,
      },
    },
  } as const;
}

/** Aviso de alerta de pagamento online; abre a tela de Pagamentos da loja. */
export function buildMerchantPrintingStoppedNotification(input: {
  origin: string;
  storeId: string;
  storeName: string;
  stationName: string | null;
}) {
  const relativeUrl = '/dashboard/orders';
  const tag = `pedidolocal-printing-${input.storeId}`;
  return {
    topic: `pl-print-${input.storeId.slice(0, 18)}`,
    payload: {
      web_push: 8030,
      notification: {
        title: `${input.storeName}: a impressão parou`.slice(0, 120),
        body: input.stationName
          ? `Há pedido aceito sem comanda. Abra o painel no computador “${input.stationName}”.`
          : 'Há pedido aceito sem comanda. Escolha o computador que imprime em Minha loja.',
        navigate: new URL(relativeUrl, input.origin).toString(),
        icon: new URL(MERCHANT_ICONS.any192, input.origin).toString(),
        tag,
        lang: 'pt-BR',
        dir: 'ltr',
        renotify: true,
        requireInteraction: true,
      },
      pedidolocal: {
        schemaVersion: 1,
        audience: 'merchant',
        type: 'printing-stopped',
        relativeUrl,
        tag,
      },
    },
  } as const;
}

export function buildMerchantPaymentAlertNotification(input: {
  origin: string;
  storeId: string;
  storeName: string;
  alertId: string;
  title: string;
}) {
  const relativeUrl = `/dashboard/stores/${input.storeId}/payments`;
  const tag = `pedidolocal-payment-alert-${input.alertId}`;
  return {
    topic: `pl-pay-alert-${input.alertId.slice(0, 18)}`,
    payload: {
      web_push: 8030,
      notification: {
        title: `${input.storeName}: atenção ao pagamento online`.slice(0, 120),
        body: input.title.slice(0, 200),
        navigate: new URL(relativeUrl, input.origin).toString(),
        icon: new URL(MERCHANT_ICONS.any192, input.origin).toString(),
        tag,
        lang: 'pt-BR',
        dir: 'ltr',
        renotify: false,
        requireInteraction: true,
      },
      pedidolocal: {
        schemaVersion: 1,
        audience: 'merchant',
        type: 'payment-alert',
        relativeUrl,
        tag,
      },
    },
  } as const;
}
