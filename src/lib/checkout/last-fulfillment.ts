import type { CheckoutDraftModality } from '@/lib/checkout/checkout-draft';

/**
 * Como o cliente recebeu o último pedido nesta loja, para a sacola começar igual.
 * Fica só no aparelho e guarda apenas o modo e o código da região: nada de nome,
 * telefone, rua ou CEP.
 */
interface LastFulfillment {
  modality: CheckoutDraftModality;
  deliveryZoneId: string | null;
}

const KEY_PREFIX = 'pedidolocal-last-fulfillment:';
const MAX_ID_LENGTH = 100;

function getLocalStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readLastFulfillment(
  storeId: string,
  storage: Pick<Storage, 'getItem'> | null = getLocalStorage(),
): LastFulfillment | null {
  if (!storage || !storeId) return null;
  try {
    const value = JSON.parse(storage.getItem(KEY_PREFIX + storeId) ?? 'null') as {
      modality?: unknown;
      deliveryZoneId?: unknown;
    } | null;
    if (value?.modality !== 'DELIVERY' && value?.modality !== 'PICKUP') return null;
    const zoneId = value.deliveryZoneId;
    return {
      modality: value.modality,
      deliveryZoneId: typeof zoneId === 'string' && zoneId.length <= MAX_ID_LENGTH ? zoneId : null,
    };
  } catch {
    return null;
  }
}

export function writeLastFulfillment(
  storeId: string,
  { modality, deliveryZoneId }: LastFulfillment,
  storage: Pick<Storage, 'setItem'> | null = getLocalStorage(),
) {
  if (!storage || !storeId) return;
  try {
    storage.setItem(
      KEY_PREFIX + storeId,
      JSON.stringify({ modality, ...(deliveryZoneId ? { deliveryZoneId } : {}) }),
    );
  } catch {
    // Sem espaço ou sem permissão: a próxima sacola só começa do padrão.
  }
}
