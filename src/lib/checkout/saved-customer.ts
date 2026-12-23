import { readVisitorMemory } from '@/lib/checkout/visitor-memory';

/**
 * Dados do cliente guardados no próprio celular, por loja, só depois de um pedido
 * enviado com "Lembrar meus dados" ligado. "Esquecer" apaga, e o prazo recomeça a
 * cada pedido. É daqui que a sacola e o finalizar já saem preenchidos.
 */
export interface SavedCustomerAddress {
  zoneId: string | null;
  postalCode: string;
  street: string;
  number: string;
  neighborhood: string;
  complement: string;
  reference: string;
}

export interface SavedCustomer {
  name: string;
  phone: string;
  address: SavedCustomerAddress | null;
}

/** Endereço que a sacola já pode usar no cálculo. A rua pode ainda não ser conhecida. */
export interface KnownDeliveryAddress {
  /** Só números. */
  postalCode: string;
  street: string;
  number: string;
}

export const SAVED_CUSTOMER_TTL_MS = 90 * 24 * 60 * 60 * 1_000;
const KEY_PREFIX = 'pedidolocal-saved-customer:';
const VERSION = 1;

function getLocalStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function postalCodeDigits(value: string | null | undefined) {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length === 8 ? digits : '';
}

function text(value: unknown, maxLength: number) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function parseAddress(value: unknown): SavedCustomerAddress | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const address = {
    zoneId: text(raw.zoneId, 100) || null,
    postalCode: postalCodeDigits(text(raw.postalCode, 9)),
    street: text(raw.street, 160),
    number: text(raw.number, 30),
    neighborhood: text(raw.neighborhood, 80),
    complement: text(raw.complement, 120),
    reference: text(raw.reference, 200),
  };
  return address.postalCode && address.street && address.number ? address : null;
}

export function readSavedCustomer(storeId: string, now = Date.now()): SavedCustomer | null {
  const storage = getLocalStorage();
  if (!storage || !storeId) return null;
  try {
    const raw = storage.getItem(KEY_PREFIX + storeId);
    if (!raw) return null;
    const value = JSON.parse(raw) as Record<string, unknown> | null;
    const name = text(value?.name, 100);
    const phone = text(value?.phone, 20);
    if (
      value?.version !== VERSION ||
      typeof value.expiresAt !== 'number' ||
      value.expiresAt <= now ||
      !name ||
      !phone
    ) {
      storage.removeItem(KEY_PREFIX + storeId);
      return null;
    }
    return { name, phone, address: parseAddress(value.address) };
  } catch {
    return null;
  }
}

export function writeSavedCustomer(storeId: string, customer: SavedCustomer, now = Date.now()) {
  try {
    getLocalStorage()?.setItem(
      KEY_PREFIX + storeId,
      JSON.stringify({ version: VERSION, expiresAt: now + SAVED_CUSTOMER_TTL_MS, ...customer }),
    );
  } catch {
    // Sem espaço ou sem permissão: o próximo pedido só começa em branco.
  }
}

export function clearSavedCustomer(storeId: string) {
  try {
    getLocalStorage()?.removeItem(KEY_PREFIX + storeId);
  } catch {
    // Sem acesso ao armazenamento não há nada guardado para apagar.
  }
}

/**
 * Endereço conhecido para o bairro escolhido: o que foi digitado nesta visita vale
 * mais que o guardado. `zoneId` nulo é a loja que não cobra por bairro.
 */
export function readKnownAddress(
  storeId: string,
  zoneId: string | null,
): KnownDeliveryAddress | null {
  const visitor = readVisitorMemory(storeId);
  const saved = readSavedCustomer(storeId)?.address ?? null;
  const fits = (candidate: string | null | undefined) => !zoneId || candidate === zoneId;

  const typed = postalCodeDigits(visitor?.deliveryPostalCode);
  if (typed && fits(visitor?.deliveryZoneId)) {
    const source = visitor?.address ?? (saved?.postalCode === typed ? saved : null);
    const street = source?.street.trim() ?? '';
    const number = source?.number.trim() ?? '';
    return { postalCode: typed, street: number ? street : '', number: street ? number : '' };
  }
  if (!saved || !fits(saved.zoneId)) return null;
  return { postalCode: saved.postalCode, street: saved.street, number: saved.number };
}
