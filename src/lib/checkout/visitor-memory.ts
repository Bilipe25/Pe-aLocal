import type { CheckoutFormValues } from '@/components/storefront/checkout-form-schema';
import { CHECKOUT_DRAFT_TTL_MS } from './checkout-draft';

type Draft = Partial<
  Pick<
    CheckoutFormValues,
    | 'customerName'
    | 'customerPhone'
    | 'address'
    | 'deliveryPostalCode'
    | 'deliveryZoneId'
    | 'notes'
    | 'cashWithoutChange'
    | 'changeFor'
    | 'saveCustomerData'
  >
>;

// Apenas nesta aba. Nunca gravar dados pessoais no rascunho persistente.
let current: { storeId: string; draft: Draft; expires: number } | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;

export function clearVisitorMemory() {
  clearTimeout(expiry);
  current = undefined;
}

export function readVisitorMemory(storeId: string) {
  if (current?.storeId === storeId && current.expires > Date.now()) return current.draft;
}

export function rememberVisitor(storeId: string, draft: Draft) {
  if (typeof window === 'undefined') return;
  clearVisitorMemory();
  current = { storeId, draft, expires: Date.now() + CHECKOUT_DRAFT_TTL_MS };
  expiry = setTimeout(clearVisitorMemory, CHECKOUT_DRAFT_TTL_MS);
}
