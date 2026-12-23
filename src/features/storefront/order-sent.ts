import type { OrderModality } from '@prisma/client';

/**
 * Pedido que acabou de ser enviado neste aparelho. Fica em memória, fora das páginas:
 * a confirmação aparece no checkout e continua na tela enquanto o acompanhamento
 * carrega por baixo. Recarregar a página leva direto ao acompanhamento.
 */
export interface SentOrder {
  /** SENT: nada a pagar agora. PAID: Pix confirmado. PIX_REPORTED: a loja ainda confere. */
  kind: 'SENT' | 'PAID' | 'PIX_REPORTED';
  publicToken: string;
  storeSlug: string;
  /** Página do pedido, que fica por baixo da confirmação. */
  orderPath: string;
  menuPath: string;
  orderNumber: number;
  firstName?: string | null;
  storeName?: string | null;
  modality: OrderModality;
  /** "30–50 min", "19:10 – 19:30" ou o horário agendado. */
  when: string | null;
  scheduled: boolean;
  total: string | null;
  paymentLabel?: string | null;
  publicVapidKey?: string | null;
}

let current: SentOrder | null = null;
const shownTokens = new Set<string>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Mostra a confirmação uma vez por pedido, mesmo que dois avisos cheguem juntos. */
export function showSentOrder(order: SentOrder) {
  if (shownTokens.has(order.publicToken)) return;
  shownTokens.add(order.publicToken);
  current = order;
  emit();
}

/** Fecha a confirmação e revela o que está por baixo. */
export function dismissSentOrder() {
  if (!current) return;
  current = null;
  emit();
}

export function readSentOrder() {
  return current;
}

/** A sacola esvaziou porque um pedido saiu daqui, não porque o cliente a limpou. */
export function hasSentOrder() {
  return shownTokens.size > 0;
}

export function subscribeToSentOrder(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetSentOrdersForTests() {
  current = null;
  shownTokens.clear();
  emit();
}

const ORDER_CHANGED_EVENT = 'storefront-order-changed';

/** A tela do Pix soube antes: pede ao acompanhamento que releia o pedido agora. */
export function announceOrderChanged(publicToken: string) {
  window.dispatchEvent(new CustomEvent(ORDER_CHANGED_EVENT, { detail: publicToken }));
}

export function onOrderChanged(publicToken: string, listener: () => void) {
  const handle = (event: Event) => {
    if (event instanceof CustomEvent && event.detail === publicToken) listener();
  };
  window.addEventListener(ORDER_CHANGED_EVENT, handle);
  return () => window.removeEventListener(ORDER_CHANGED_EVENT, handle);
}

export function sentOrderCopy(
  order: Pick<SentOrder, 'kind' | 'orderNumber' | 'firstName' | 'storeName' | 'scheduled'>,
) {
  const store = order.storeName || 'A loja';
  if (order.kind === 'PAID') {
    return {
      title: 'Pagamento confirmado!',
      text: `${store} já recebeu o pedido #${order.orderNumber}.`,
    };
  }
  const title = order.firstName ? `Valeu, ${order.firstName}! Pedido enviado` : 'Pedido enviado!';
  if (order.kind === 'PIX_REPORTED') {
    return {
      title,
      text: `${store} vai conferir o Pix do pedido #${order.orderNumber} antes de preparar.`,
    };
  }
  return {
    title,
    text: order.scheduled
      ? `${store} já recebeu o pedido #${order.orderNumber} e pode confirmar mais perto do horário.`
      : `${store} já recebeu o pedido #${order.orderNumber}.`,
  };
}
