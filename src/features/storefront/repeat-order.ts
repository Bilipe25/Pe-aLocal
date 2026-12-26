'use client';

import { useCartStore } from '@/stores/cart-store';
import type { PublicRepeatOrderIssueDto, PublicRepeatOrderResponseDto } from '@/types/storefront';

export interface RepeatOrderReference {
  orderId?: string;
  trackingToken?: string;
}

export type RepeatOrderMode = 'merge' | 'replace';

export interface RepeatOrderPriceChange {
  productName: string;
  previousUnitPrice: number;
  unitPrice: number;
}

export interface RepeatOrderWithoutOptions {
  productName: string;
  options: string[];
}

export interface RepeatOrderResult {
  addedQuantity: number;
  issues: PublicRepeatOrderIssueDto[];
  priceChanges: RepeatOrderPriceChange[];
  /** Itens que voltaram sem um adicional que acabou hoje. */
  withoutOptions: RepeatOrderWithoutOptions[];
}

function isRepeatOrderResponse(value: unknown): value is PublicRepeatOrderResponseDto {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return Array.isArray(candidate.readyItems) && Array.isArray(candidate.issues);
}

/** Pede ao servidor o pedido anterior revisado com o cardápio de hoje. Não mexe na sacola. */
export async function fetchRepeatOrder(input: {
  storeSlug: string;
  reference: RepeatOrderReference;
}): Promise<PublicRepeatOrderResponseDto> {
  const response = await fetch(
    `/api/storefront/${encodeURIComponent(input.storeSlug)}/repeat-order`,
    {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input.reference),
    },
  );
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRepeatOrderResponse(payload)) {
    throw new Error('Não foi possível revisar este pedido agora.');
  }
  return payload;
}

/** Quantidade de unidades que a sacola desta loja já tem. */
export function currentCartQuantity(storeId: string, storeSlug: string): number {
  const cart = useCartStore.getState();
  cart.setStore(storeId, storeSlug);
  return useCartStore.getState().items.reduce((sum, item) => sum + item.quantity, 0);
}

/** Coloca na sacola os itens já revisados pelo servidor. */
export function applyRepeatOrder(input: {
  storeId: string;
  storeSlug: string;
  prepared: PublicRepeatOrderResponseDto;
  mode?: RepeatOrderMode;
}): RepeatOrderResult {
  const cart = useCartStore.getState();
  cart.setStore(input.storeId, input.storeSlug);
  if (input.mode === 'replace') useCartStore.getState().clearCart();

  let addedQuantity = 0;
  const priceChanges: RepeatOrderPriceChange[] = [];
  const withoutOptions: RepeatOrderWithoutOptions[] = [];
  for (const item of input.prepared.readyItems) {
    useCartStore.getState().addItem({
      productId: item.productId,
      productName: item.productName,
      basePrice: item.basePrice,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      notes: item.notes,
      selectedOptions: item.selectedOptions,
      imageUrl: item.imageUrl,
      imageAssetId: item.imageAssetId,
      imageAlt: item.productName,
    });
    addedQuantity += item.quantity;
    if (item.missingOptions?.length) {
      withoutOptions.push({ productName: item.productName, options: item.missingOptions });
    } else if (item.priceChanged && typeof item.previousUnitPrice === 'number') {
      priceChanges.push({
        productName: item.productName,
        previousUnitPrice: item.previousUnitPrice,
        unitPrice: item.unitPrice,
      });
    }
  }

  return { addedQuantity, issues: input.prepared.issues, priceChanges, withoutOptions };
}

/** Atalho usado onde não há escolha a fazer: revisa e soma à sacola. */
export async function repeatOrderIntoCart(input: {
  storeId: string;
  storeSlug: string;
  reference: RepeatOrderReference;
  mode?: RepeatOrderMode;
}): Promise<RepeatOrderResult> {
  const prepared = await fetchRepeatOrder(input);
  return applyRepeatOrder({ ...input, prepared });
}

export function repeatIssueReasonLabel(reason: PublicRepeatOrderIssueDto['reason']): string {
  if (reason === 'SOLD_OUT') return 'esgotado hoje';
  if (reason === 'UNAVAILABLE') return 'saiu do cardápio';
  return 'as opções mudaram';
}

/** "X-Bacon (esgotado hoje) e Pizza (saiu do cardápio)". */
export function describeRepeatIssues(issues: PublicRepeatOrderIssueDto[]): string {
  const parts = issues.map(
    (issue) => `${issue.productName} (${repeatIssueReasonLabel(issue.reason)})`,
  );
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
}

// --- Aviso mostrado na sacola depois de repetir um pedido -------------------

const NOTICE_TTL_MS = 30 * 60 * 1000;

export interface RepeatOrderNotice {
  issues: Array<Pick<PublicRepeatOrderIssueDto, 'productName' | 'reason'>>;
  priceChanges: RepeatOrderPriceChange[];
  /** Ausente em avisos guardados por uma versão anterior. */
  withoutOptions?: RepeatOrderWithoutOptions[];
  createdAt: number;
}

function noticeKey(storeId: string) {
  return `pedidolocal:repeat-notice:${storeId}`;
}

function sessionStore(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveRepeatOrderNotice(storeId: string, result: RepeatOrderResult) {
  const storage = sessionStore();
  if (!storage) return;
  if (
    result.issues.length === 0 &&
    result.priceChanges.length === 0 &&
    result.withoutOptions.length === 0
  ) {
    storage.removeItem(noticeKey(storeId));
    return;
  }
  const notice: RepeatOrderNotice = {
    issues: result.issues.map(({ productName, reason }) => ({ productName, reason })),
    priceChanges: result.priceChanges,
    withoutOptions: result.withoutOptions,
    createdAt: Date.now(),
  };
  try {
    storage.setItem(noticeKey(storeId), JSON.stringify(notice));
  } catch {
    // Sem espaço ou modo privado: o aviso é só um conforto, a sacola segue certa.
  }
}

export function readRepeatOrderNotice(storeId: string, now = Date.now()): RepeatOrderNotice | null {
  const storage = sessionStore();
  if (!storage) return null;
  try {
    const raw = storage.getItem(noticeKey(storeId));
    if (!raw) return null;
    const notice = JSON.parse(raw) as RepeatOrderNotice;
    if (
      !notice ||
      !Array.isArray(notice.issues) ||
      !Array.isArray(notice.priceChanges) ||
      typeof notice.createdAt !== 'number' ||
      now - notice.createdAt > NOTICE_TTL_MS
    ) {
      storage.removeItem(noticeKey(storeId));
      return null;
    }
    return notice;
  } catch {
    return null;
  }
}

export function clearRepeatOrderNotice(storeId: string) {
  sessionStore()?.removeItem(noticeKey(storeId));
}
