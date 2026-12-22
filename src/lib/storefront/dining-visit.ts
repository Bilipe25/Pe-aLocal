/** Uma visita dura no máximo um turno: depois disso o link não ajuda mais. */
const DINING_VISIT_TTL_MS = 12 * 60 * 60_000;

/** O que este aparelho lembra do atendimento, para voltar depois de fechar a página. */
export interface DiningVisit {
  sessionToken: string;
  orderToken: string;
  orderNumber: number;
  /** Mesa em que o pedido foi feito: é a do link de acompanhamento. */
  orderTableToken: string;
  /** Para não perguntar de novo na próxima rodada da mesma visita. */
  customerName?: string;
  paymentMethod?: string;
  expiresAt: number;
}

function storageKey(cartScopeId: string) {
  return `dining-visit:${cartScopeId}`;
}

export function rememberDiningVisit(
  cartScopeId: string,
  visit: Omit<DiningVisit, 'expiresAt'>,
  now = Date.now(),
) {
  try {
    window.localStorage.setItem(
      storageKey(cartScopeId),
      JSON.stringify({ ...visit, expiresAt: now + DINING_VISIT_TTL_MS }),
    );
  } catch {
    // Sem armazenamento local, o atendimento continua acessível pela página aberta.
  }
}

export function forgetDiningVisit(cartScopeId: string) {
  try {
    window.localStorage.removeItem(storageKey(cartScopeId));
  } catch {
    // Nada a limpar quando o navegador bloqueia o armazenamento.
  }
}

export function readDiningVisit(cartScopeId: string, now = Date.now()): DiningVisit | null {
  try {
    const visit = JSON.parse(
      window.localStorage.getItem(storageKey(cartScopeId)) ?? 'null',
    ) as DiningVisit | null;
    if (
      typeof visit?.sessionToken !== 'string' ||
      typeof visit.orderToken !== 'string' ||
      typeof visit.orderTableToken !== 'string' ||
      typeof visit.orderNumber !== 'number' ||
      typeof visit.expiresAt !== 'number'
    ) {
      return null;
    }
    if (visit.expiresAt <= now) {
      forgetDiningVisit(cartScopeId);
      return null;
    }
    return visit;
  } catch {
    return null;
  }
}
