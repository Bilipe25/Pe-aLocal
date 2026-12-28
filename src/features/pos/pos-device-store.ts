import type { PosDraftIntentInput, PosOrderInput } from '@/schemas/pos';

import type { PosPrintableOrder } from './components/pos-print';

/**
 * O que o PDV guarda neste aparelho: o pedido em montagem e os envios sem
 * resposta. Tudo separado por loja, por usuário e por aba.
 */
const PREFIX = 'pedidolocal:pos:v2:';
const CART = `${PREFIX}cart:`;
const PENDING = `${PREFIX}pending:`;
const SIGNED_OUT = `${PREFIX}signed-out`;
const TAB = 'pedidolocal:pos-tab';
const LEGACY_CART = 'pedidolocal:pos-cart:';

export const POS_COPY_TTL_MS = 12 * 60 * 60_000;
/** O marcador não tem dados do cliente, então pode esperar a pessoa voltar. */
const MARKER_TTL_MS = 7 * 24 * 60 * 60_000;

export type PosScope = { storeId: string; userId: string };

export type PosCartCopy = {
  tabId: string;
  savedAt: number;
  intent: PosDraftIntentInput;
  /** Ficam à parte: trocar o tipo do pedido não apaga o que já foi digitado. */
  address: NonNullable<PosDraftIntentInput['deliveryAddress']>;
  /** Marcado ou não, mesmo com o pedido em outro tipo. */
  saveCustomer?: boolean;
  tableId?: string;
  activeDraft: { id: string; version: number } | null;
  /** Nome e preço que estavam na tela, para avisar o que mudou na volta. */
  lines: Array<{ lineId: string; label: string; price: number }>;
};

export type PosPrintableDraft = Omit<PosPrintableOrder, 'orderNumber' | 'createdAt'>;

export type PosSubmission = {
  key: string;
  tabId: string;
  firstAt: number;
  lastAt: number;
  /** Some ao sair da conta ou depois de 12 horas: sobra só o marcador. */
  content?: { input: PosOrderInput; printable: PosPrintableDraft; copy: PosCartCopy };
};

/** Depois de sair da conta, esta página não grava mais nada. */
let signedOut = false;

const scopeKey = ({ storeId, userId }: PosScope) => `${storeId}:${userId}:`;

function read<T>(key: string): T | null {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  if (signedOut) return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Armazenamento cheio ou bloqueado: segue só na memória da aba.
    return false;
  }
}

function remove(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Sem armazenamento: nada a limpar.
  }
}

function keysWith(prefix: string): string[] {
  try {
    return Object.keys(window.localStorage).filter((key) => key.startsWith(prefix));
  } catch {
    return [];
  }
}

const expired = (at: number, ttl: number) => Date.now() - at > ttl;

/** Cópia incompleta ou estragada não chega à tela: travaria o PDV a cada abertura. */
function isUsable(copy: PosCartCopy | null | undefined): copy is PosCartCopy {
  const intent = copy?.intent;
  return Boolean(
    copy &&
    intent &&
    [intent.customerName, intent.customerPhone, intent.notes].every(
      (text) => typeof text === 'string',
    ) &&
    copy.address &&
    Array.isArray(copy.lines) &&
    Array.isArray(intent.items) &&
    intent.items.length > 0 &&
    intent.items.every((item) =>
      item.kind === 'COMBO' ? Array.isArray(item.components) : Array.isArray(item.optionIds),
    ) &&
    !expired(copy.savedAt, POS_COPY_TTL_MS),
  );
}

export function savePosCart(scope: PosScope, copy: PosCartCopy) {
  return write(CART + scopeKey(scope) + copy.tabId, copy);
}

export function removePosCart(scope: PosScope, tabId: string) {
  remove(CART + scopeKey(scope) + tabId);
}

export function listPosCarts(scope: PosScope): PosCartCopy[] {
  return keysWith(CART + scopeKey(scope))
    .flatMap((key) => read<PosCartCopy>(key) ?? [])
    .filter(isUsable)
    .sort((left, right) => right.savedAt - left.savedAt);
}

export function savePosSubmission(scope: PosScope, submission: PosSubmission) {
  return write(PENDING + scopeKey(scope) + submission.key, submission);
}

export function removePosSubmission(scope: PosScope, key: string) {
  remove(PENDING + scopeKey(scope) + key);
}

export function listPosSubmissions(scope: PosScope): PosSubmission[] {
  return keysWith(PENDING + scopeKey(scope))
    .flatMap((key) => read<PosSubmission>(key) ?? [])
    .sort((left, right) => left.firstAt - right.firstAt);
}

/** Tira o conteúdo do envio: ficam só a chave, a aba e os horários. */
function reduceToMarker(storageKey: string) {
  const submission = read<PosSubmission>(storageKey);
  if (!submission) return remove(storageKey);
  const { key, tabId, firstAt, lastAt } = submission;
  // Primeiro apaga: se a gravação falhar, dado de cliente não fica para trás.
  remove(storageKey);
  write(storageKey, { key, tabId, firstAt, lastAt } satisfies PosSubmission);
}

/** Apaga o que venceu, de qualquer usuário deste aparelho. */
export function purgePosDevice() {
  for (const key of keysWith(CART)) {
    if (!isUsable(read<PosCartCopy>(key))) remove(key);
  }
  for (const key of keysWith(PENDING)) {
    const submission = read<PosSubmission>(key);
    if (!submission || expired(submission.firstAt, MARKER_TTL_MS)) remove(key);
    else if (submission.content && !isUsable(submission.content.copy)) {
      reduceToMarker(key);
    }
  }
  try {
    // Formato antigo, sem o usuário: não dá para saber de quem era.
    for (const key of Object.keys(window.sessionStorage)) {
      if (key.startsWith(LEGACY_CART)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // Sem armazenamento: nada a limpar.
  }
}

/** Ao sair da conta: nenhum pedido nem dado de cliente fica no aparelho. */
export function clearPosDevice() {
  for (const key of keysWith(CART)) remove(key);
  for (const key of keysWith(PENDING)) reduceToMarker(key);
  // Avisa as outras abas do PDV abertas neste navegador.
  write(SIGNED_OUT, Date.now());
  signedOut = true;
}

/** Outra aba saiu da conta: esta para de gravar e limpa a tela. */
export function onPosSignedOut(callback: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key !== SIGNED_OUT || !event.newValue) return;
    signedOut = true;
    callback();
  }
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

const lockName = (tabId: string) => `${PREFIX}tab:${tabId}`;
const locks = () => (typeof navigator === 'undefined' ? undefined : navigator.locks);

/** Segura o nome da aba enquanto ela estiver aberta. `null` = outra aba já usa. */
function holdTab(tabId: string): Promise<(() => void) | null> {
  const manager = locks();
  if (!manager) return Promise.resolve(() => undefined);
  return new Promise((resolve) => {
    manager
      .request(lockName(tabId), { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        return new Promise<void>((release) => resolve(() => release()));
      })
      .catch(() => resolve(() => undefined));
  });
}

/**
 * O nome desta aba. Recarregar mantém o mesmo; duplicar a aba copia o nome, e
 * por isso a segunda, ao ver que ele está em uso, ganha outro.
 */
export async function claimPosTab(): Promise<{ tabId: string; release: () => void }> {
  let remembered: string | null = null;
  try {
    remembered = window.sessionStorage.getItem(TAB);
  } catch {
    // Sem armazenamento: a aba ganha um nome novo.
  }
  if (remembered) {
    // Ao recarregar, a página antiga pode demorar um instante para soltar o nome.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const release = await holdTab(remembered);
      if (release) return { tabId: remembered, release };
      await new Promise((resolve) => window.setTimeout(resolve, 80));
    }
  }
  const tabId = crypto.randomUUID();
  const release = (await holdTab(tabId)) ?? (() => undefined);
  try {
    window.sessionStorage.setItem(TAB, tabId);
  } catch {
    // Sem armazenamento: recarregar conta como aba nova.
  }
  return { tabId, release };
}

/** Abas do PDV abertas agora. `null` = o navegador não sabe dizer. */
export async function openPosTabs(): Promise<((tabId: string) => boolean) | null> {
  try {
    const held = (await locks()?.query())?.held;
    if (!held) return null;
    const names = new Set(held.map((lock) => lock.name));
    return (tabId) => names.has(lockName(tabId));
  } catch {
    return null;
  }
}
