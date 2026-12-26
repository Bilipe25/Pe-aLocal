import type { NotificationKind } from '@/domain/notifications/kinds';

// O que cada aviso faz no celular. O sininho não passa por aqui: ele recebe tudo.

export const PUSH_CATEGORIES = ['delivery', 'payment', 'billing', 'reviews', 'news'] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

export type PushPreferences = Record<PushCategory | 'muteWhenClosed', boolean>;

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  delivery: true,
  payment: true,
  billing: true,
  reviews: false,
  news: false,
  muteWhenClosed: true,
};

interface PushRule {
  /** Chave da pessoa que desliga. Nulo: toca sempre. */
  category: PushCategory | null;
  /** Minutos depois do acontecimento, um por envio. */
  sendAfter: readonly number[];
  /** Tempo em que ainda vale a pena tocar. */
  lifetimeMinutes: number;
  /** Passa mesmo com a loja fechada. */
  urgent?: boolean;
  /** Fora do horário comercial, espera a manhã. */
  daytime?: boolean;
}

const LONG_LIFETIME = 3 * 24 * 60;

const PUSH_RULES: Partial<Record<NotificationKind, PushRule>> = {
  // O primeiro toque sai junto com o pedido, pela fila dos pedidos. Estes são os reenvios.
  NEW_ORDER: { category: null, sendAfter: [1, 3, 5], lifetimeMinutes: 3, urgent: true },
  DELIVERY_ISSUE: { category: 'delivery', sendAfter: [0], lifetimeMinutes: 30, urgent: true },
  PIX_TO_CONFIRM: { category: 'payment', sendAfter: [0], lifetimeMinutes: LONG_LIFETIME },
  PRINTING_STOPPED: { category: null, sendAfter: [0], lifetimeMinutes: LONG_LIFETIME },
  PAYMENT_PROBLEM: { category: null, sendAfter: [0], lifetimeMinutes: LONG_LIFETIME },
  PAYMENT_ACCOUNT: { category: null, sendAfter: [0], lifetimeMinutes: LONG_LIFETIME },
  INVOICE: {
    category: 'billing',
    sendAfter: [0],
    lifetimeMinutes: LONG_LIFETIME,
    daytime: true,
  },
  TRIAL_ENDING: {
    category: 'billing',
    sendAfter: [0],
    lifetimeMinutes: LONG_LIFETIME,
    daytime: true,
  },
  REVIEW: { category: 'reviews', sendAfter: [0], lifetimeMinutes: LONG_LIFETIME },
  REVIEW_LOW: { category: 'reviews', sendAfter: [0], lifetimeMinutes: LONG_LIFETIME },
  // Só quando o Super Admin liga "Também no celular".
  ANNOUNCEMENT: { category: 'news', sendAfter: [0], lifetimeMinutes: LONG_LIFETIME, daytime: true },
};

/** Aviso antigo, criado quando a central é ligada, não toca no celular de ninguém. */
export const PUSH_RECENT_MS = 60 * 60_000;

/** O anúncio "Importante" ou "Manutenção" passa por cima de quem desligou as novidades. */
export function pushRule(kind: NotificationKind, announcementType?: unknown): PushRule | null {
  const rule = PUSH_RULES[kind] ?? null;
  if (kind === 'ANNOUNCEMENT' && rule && announcementType && announcementType !== 'NEWS') {
    return { ...rule, category: null, daytime: false };
  }
  return rule;
}

/** Hora do envio seguinte a `round` envios já feitos. Nulo: não há mais nada a mandar. */
export function nextPushAt(kind: NotificationKind, occurredAt: Date, round: number): Date | null {
  const minutes = PUSH_RULES[kind]?.sendAfter[round];
  return minutes === undefined ? null : new Date(occurredAt.getTime() + minutes * 60_000);
}

export function wantsPush(rule: PushRule, preferences: PushPreferences) {
  return rule.category === null || preferences[rule.category];
}

/** Segura o aviso: ele continua na fila e toca quando a loja abrir ou o dia começar. */
export function isPushHeld(
  rule: PushRule,
  preferences: PushPreferences,
  { storeClosed, daytime }: { storeClosed: boolean; daytime: boolean },
) {
  if (rule.urgent) return false;
  return (Boolean(rule.daytime) && !daytime) || (preferences.muteWhenClosed && storeClosed);
}

/**
 * O texto da tela bloqueada, que qualquer pessoa pode ver: sem valor da fatura e sem
 * o que o cliente ou o entregador escreveu, onde pode haver telefone ou endereço.
 */
export function pushText(kind: NotificationKind, notice: { title: string; body: string | null }) {
  switch (kind) {
    case 'NEW_ORDER':
      return {
        title: `${notice.title} esperando`,
        body: 'Ninguém abriu ainda. Toque para ver.',
      };
    case 'DELIVERY_ISSUE':
      return { title: notice.title, body: 'Toque para resolver.' };
    case 'INVOICE':
      return { title: notice.title, body: 'Toque para ver a fatura.' };
    case 'REVIEW':
    case 'REVIEW_LOW':
      return { title: notice.title, body: 'Toque para ver a avaliação.' };
    default:
      return { title: notice.title, body: notice.body ?? '' };
  }
}
