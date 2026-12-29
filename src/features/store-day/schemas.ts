import { z } from 'zod';

/** Cabe num inteiro do banco e passa longe do que uma gaveta tem. */
const MAX_CENTS = 100_000_000;
const money = z.number().int().min(0).max(MAX_CENTS);
const id = z.string().uuid();
const reason = z
  .string()
  .trim()
  .min(1, 'Escreva o motivo.')
  .max(200, 'O motivo deve ter até 200 letras.');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const storeSchema = z.object({ storeId: id });
export const daySchema = storeSchema.extend({ date });
export const viewSchema = storeSchema.extend({ date: date.optional() });
export const openingSchema = daySchema.extend({ amountCents: money });
export const movementSchema = storeSchema.extend({
  id,
  direction: z.enum(['IN', 'OUT']),
  amountCents: money.min(1, 'Informe um valor maior que zero.'),
  reason,
  date: date.optional(),
});
export const undoMovementSchema = storeSchema.extend({ id, movementId: id });
export const closeSchema = daySchema.extend({
  countedCents: money,
  note: z.string().trim().max(500, 'A explicação deve ter até 500 letras.').optional(),
  stamp: z.string().min(1).max(300),
  acceptPending: z.boolean(),
});
export const adjustmentSchema = daySchema.extend({
  id,
  target: z.enum(['PIX', 'CARD', 'CASH', 'COUNTED']),
  amountCents: z
    .number()
    .int()
    .min(-MAX_CENTS)
    .max(MAX_CENTS)
    .refine((value) => value !== 0, 'Informe um valor diferente de zero.'),
  reason,
});
export const shiftSchema = storeSchema.extend({ shiftId: id });
export const payCourierSchema = shiftSchema.extend({ id });
