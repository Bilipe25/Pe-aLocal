import type { ActionResult } from '@/server/errors';

/**
 * O que fica guardado no aparelho do garçom: itens ainda não enviados de cada
 * mesa e os envios que não chegaram ao servidor. O `id` do envio é a chave que o
 * servidor usa para gravar uma vez só, então reenviar nunca duplica.
 */
export interface DraftLine {
  lineId: string;
  productId: string;
  quantity: number;
  notes: string;
  optionIds: string[];
  label: string;
  details: string[];
  displayPrice: number;
}

export interface TableDraft {
  lines: DraftLine[];
  notes: string;
  updatedAt: number;
}

export interface QueuedOrder {
  id: string;
  sessionId: string;
  tableLabel: string;
  lines: DraftLine[];
  notes: string;
  /** Último momento em que o garçom quis enviar. */
  confirmedAt: number;
  /** ASK = ficou tempo demais parado; FAILED = o servidor recusou. */
  status: 'WAITING' | 'ASK' | 'FAILED';
  message: string | null;
}

export interface DeviceOrders {
  drafts: Record<string, TableDraft>;
  queue: QueuedOrder[];
}

/** Depois disso o cliente pode ter desistido: melhor perguntar do que enviar sozinho. */
export const RESEND_WINDOW_MS = 10 * 60_000;
const DRAFT_LIFETIME_MS = 24 * 60 * 60_000;
const EMPTY: DeviceOrders = { drafts: {}, queue: [] };
const RETRY_CODES = new Set(['AUTHENTICATION_ERROR', 'INTERNAL_ERROR']);

export type DeviceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function parse(raw: string | null): DeviceOrders {
  if (!raw) return EMPTY;
  try {
    const value = JSON.parse(raw) as Partial<DeviceOrders> | null;
    if (!value || typeof value.drafts !== 'object' || !Array.isArray(value.queue)) return EMPTY;
    return { drafts: value.drafts ?? {}, queue: value.queue };
  } catch {
    return EMPTY;
  }
}

export function createDeviceOrders(key: string, getStorage: () => DeviceStorage) {
  const listeners = new Set<() => void>();
  let raw: string | null = null;
  let state = EMPTY;
  let persisted = true;

  /** Relê sempre: outra aba do mesmo aparelho pode ter mudado. */
  function read(): DeviceOrders {
    if (!persisted) return state;
    try {
      const next = getStorage().getItem(key);
      if (next !== raw) {
        raw = next;
        state = parse(next);
      }
    } catch {
      persisted = false;
    }
    return state;
  }

  function update(change: (current: DeviceOrders) => DeviceOrders) {
    state = change(read());
    try {
      const next = JSON.stringify(state);
      getStorage().setItem(key, next);
      raw = next;
      persisted = true;
    } catch {
      // Sem espaço ou navegação anônima: continua valendo enquanto a tela estiver aberta.
      persisted = false;
    }
    for (const listener of listeners) listener();
  }

  return {
    read,
    update,
    isPersisted: () => persisted,
    subscribe(listener: () => void) {
      listeners.add(listener);
      const onStorage = (event: StorageEvent) => {
        if (event.key === key) listener();
      };
      window.addEventListener('storage', onStorage);
      return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', onStorage);
      };
    },
  };
}

export type DeviceOrdersStore = ReturnType<typeof createDeviceOrders>;

export function draftFor(state: DeviceOrders, sessionId: string): TableDraft {
  return state.drafts[sessionId] ?? { lines: [], notes: '', updatedAt: 0 };
}

export function linesTotal(lines: readonly DraftLine[]) {
  return lines.reduce((total, line) => total + line.displayPrice * line.quantity, 0);
}

export function linesCount(lines: readonly DraftLine[]) {
  return lines.reduce((total, line) => total + line.quantity, 0);
}

export function saveDraft(
  store: DeviceOrdersStore,
  sessionId: string,
  change: (draft: TableDraft) => Pick<TableDraft, 'lines' | 'notes'>,
  now = Date.now(),
) {
  store.update((state) => {
    const next = change(draftFor(state, sessionId));
    const drafts = Object.fromEntries(
      Object.entries(state.drafts).filter(
        ([id, draft]) => id !== sessionId && now - draft.updatedAt < DRAFT_LIFETIME_MS,
      ),
    );
    if (next.lines.length > 0 || next.notes) drafts[sessionId] = { ...next, updatedAt: now };
    return { ...state, drafts };
  });
}

/** Mesa juntada ou aberta de novo: os itens não enviados acompanham. */
export function moveDraft(store: DeviceOrdersStore, from: string, to: string) {
  const { lines, notes } = draftFor(store.read(), from);
  if (from === to || (!lines.length && !notes)) return;
  saveDraft(store, to, (draft) => ({
    lines: [...draft.lines, ...lines],
    notes: [draft.notes, notes].filter(Boolean).join('. '),
  }));
  saveDraft(store, from, () => ({ lines: [], notes: '' }));
}

/** Tira do rascunho e põe na fila de uma vez: o segundo toque já encontra vazio. */
export function queueDraft(
  store: DeviceOrdersStore,
  table: { sessionId: string; tableLabel: string },
  now = Date.now(),
): string | null {
  const draft = draftFor(store.read(), table.sessionId);
  if (!draft.lines.length) return null;
  const id = crypto.randomUUID();
  store.update((state) => {
    const drafts = { ...state.drafts };
    delete drafts[table.sessionId];
    return {
      drafts,
      queue: [
        ...state.queue,
        {
          ...table,
          id,
          lines: draft.lines,
          notes: draft.notes,
          confirmedAt: now,
          status: 'WAITING',
          message: null,
        },
      ],
    };
  });
  return id;
}

function patchQueued(store: DeviceOrdersStore, id: string, patch: Partial<QueuedOrder>) {
  store.update((state) => ({
    ...state,
    queue: state.queue.map((order) => (order.id === id ? { ...order, ...patch } : order)),
  }));
}

export function discardQueued(store: DeviceOrdersStore, id: string) {
  store.update((state) => ({ ...state, queue: state.queue.filter((order) => order.id !== id) }));
}

export function retryQueued(store: DeviceOrdersStore, id: string, now = Date.now()) {
  patchQueued(store, id, { status: 'WAITING', message: null, confirmedAt: now });
}

/** Envio recusado volta para "Adicionar itens", para corrigir e mandar de novo. */
export function reviewQueued(store: DeviceOrdersStore, id: string) {
  const order = store.read().queue.find((item) => item.id === id);
  if (!order) return;
  discardQueued(store, id);
  saveDraft(store, order.sessionId, (draft) => ({
    lines: [...order.lines, ...draft.lines],
    notes: [order.notes, draft.notes].filter(Boolean).join('. '),
  }));
}

export interface SentOrder {
  orderNumber: number;
  created: boolean;
}

/**
 * Manda o que está esperando, um por vez e na ordem. Sem resposta do servidor,
 * para e deixa para a próxima tentativa, com a mesma chave.
 */
export async function flushQueue(
  store: DeviceOrdersStore,
  send: (order: QueuedOrder) => Promise<ActionResult<SentOrder>>,
  onSent: (order: QueuedOrder, sent: SentOrder) => void,
  now: () => number = Date.now,
) {
  for (;;) {
    const order = store.read().queue.find((item) => item.status === 'WAITING');
    if (!order) return;
    if (now() - order.confirmedAt > RESEND_WINDOW_MS) {
      patchQueued(store, order.id, { status: 'ASK' });
      continue;
    }
    let result: ActionResult<SentOrder>;
    try {
      result = await send(order);
    } catch {
      return;
    }
    if (result.success) {
      discardQueued(store, order.id);
      onSent(order, result.data);
    } else if (RETRY_CODES.has(result.error.code)) {
      return;
    } else {
      patchQueued(store, order.id, { status: 'FAILED', message: result.error.message });
    }
  }
}
