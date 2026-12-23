'use client';

import { useMemo, useState } from 'react';

import {
  resolveCartFulfillment,
  type CartFulfillmentChoice,
  type CartFulfillmentOptions,
} from '@/features/storefront/cart-fulfillment';
import {
  readCheckoutDraft,
  writeCheckoutCartHandoff,
  type CheckoutDraftModality,
} from '@/lib/checkout/checkout-draft';
import { readLastFulfillment } from '@/lib/checkout/last-fulfillment';
import { readKnownAddress } from '@/lib/checkout/saved-customer';

function getSessionStorage() {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function readChoice(storeId: string): CartFulfillmentChoice | null {
  const draft = readCheckoutDraft(getSessionStorage(), storeId);
  if (draft) return { modality: draft.modality, deliveryZoneId: draft.deliveryZoneId ?? null };
  return readLastFulfillment(storeId);
}

/**
 * Entrega ou retirada escolhida na sacola. O rascunho do checkout é o único lugar
 * em que a escolha fica guardada: as duas telas leem e escrevem o mesmo valor.
 * `options` nulo (mesa) não lê nem grava nada.
 */
export function useCartFulfillment(storeId: string, options: CartFulfillmentOptions | null) {
  const [choice, setChoice] = useState<CartFulfillmentChoice | null>(() =>
    options ? readChoice(storeId) : null,
  );
  const resolved = useMemo(
    () => (options ? resolveCartFulfillment(options, choice) : null),
    [choice, options],
  );
  // `choice` entra na conta: buscar um CEP grava o endereço e refaz a escolha.
  const address = useMemo(() => {
    if (!options || !resolved || (options.deliveryFeeMode === 'ZONES' && !resolved.zone)) {
      return null;
    }
    return readKnownAddress(storeId, resolved.zone?.id ?? null);
  }, [options, resolved, storeId]);
  if (!options || !resolved) return null;

  function save(next: CartFulfillmentChoice) {
    writeCheckoutCartHandoff(getSessionStorage(), storeId, {
      modality: next.modality,
      ...(next.deliveryZoneId ? { deliveryZoneId: next.deliveryZoneId } : {}),
    });
  }
  function update(next: CartFulfillmentChoice) {
    setChoice(next);
    save(next);
  }
  const current = { modality: resolved.modality, deliveryZoneId: resolved.zone?.id ?? null };

  return {
    ...resolved,
    // Com o CEP conhecido, a sacola já calcula a taxa por distância.
    feeDependsOnAddress: resolved.feeDependsOnAddress && !address,
    address,
    options,
    setModality: (modality: CheckoutDraftModality) => update({ ...current, modality }),
    setZone: (deliveryZoneId: string) => update({ modality: 'DELIVERY', deliveryZoneId }),
    /** Regrava antes de sair: o rascunho vence em 30 minutos. */
    handOff: () => save(current),
  };
}

export type CartFulfillment = NonNullable<ReturnType<typeof useCartFulfillment>>;
