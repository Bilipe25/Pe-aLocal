import { z } from 'zod';

import { MAX_TABLE_PEOPLE } from '@/domain/table-bill';
import { checkoutItemSchema, MAX_CHECKOUT_LINES } from '@/schemas/checkout';

const id = z.uuid();
const guestCount = z.number().int().min(1).max(MAX_TABLE_PEOPLE);

export const openTableSchema = z.object({ tableId: id, guestCount: guestCount.optional() });
export const waiterSessionSchema = z.object({ sessionId: id });
export const setGuestsSchema = z.object({ sessionId: id, guestCount });

export const sendItemsSchema = z.object({
  sessionId: id,
  /** Nasce no aparelho e acompanha o reenvio: o servidor grava uma vez só. */
  idempotencyKey: id,
  notes: z.string().trim().max(500).default(''),
  items: z
    .array(checkoutItemSchema)
    .min(1, 'Escolha pelo menos um item.')
    .max(MAX_CHECKOUT_LINES, `Envie no máximo ${MAX_CHECKOUT_LINES} itens por vez.`),
});

export const serveItemsSchema = z.object({
  sessionId: id,
  itemIds: z.array(id).min(1).max(250),
});

export const cancelItemSchema = z.object({
  sessionId: id,
  itemId: id,
  reason: z
    .string()
    .trim()
    .min(3, 'Escreva o motivo do cancelamento.')
    .max(200, 'O motivo deve ter no máximo 200 caracteres.'),
});

export const acceptTableOrderSchema = z.object({
  sessionId: id,
  orderId: id,
  expectedVersion: z.number().int().nonnegative(),
});

export const mergeTablesSchema = z.object({
  /** Mesa que passa a fazer parte da outra. */
  sessionId: id,
  intoSessionId: id,
});

export type OpenTableInput = z.input<typeof openTableSchema>;
export type SetGuestsInput = z.input<typeof setGuestsSchema>;
export type SendItemsInput = z.input<typeof sendItemsSchema>;
export type ServeItemsInput = z.input<typeof serveItemsSchema>;
export type CancelItemInput = z.input<typeof cancelItemSchema>;
export type AcceptTableOrderInput = z.input<typeof acceptTableOrderSchema>;
export type MergeTablesInput = z.input<typeof mergeTablesSchema>;
export type WaiterSessionInput = z.input<typeof waiterSessionSchema>;
