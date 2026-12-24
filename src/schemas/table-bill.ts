import { z } from 'zod';

import { MAX_SERVICE_FEE_BASIS_POINTS, MAX_TABLE_PEOPLE } from '@/domain/table-bill';

const people = z.number().int().min(1).max(MAX_TABLE_PEOPLE);
const sessionId = z.uuid();

export const updateTableBillSchema = z.object({
  sessionId,
  people: people.optional(),
  /** Cliente não quer pagar a taxa. */
  waiveFee: z.boolean().optional(),
});

export const requestTableBillSchema = z.object({
  sessionId,
  people: people.optional(),
  expectedTotalCents: z.number().int().nonnegative(),
});

export const registerTablePaymentSchema = z.object({
  sessionId,
  idempotencyKey: z.uuid(),
  personNumber: people,
  people,
  method: z.enum(['PIX', 'CASH', 'CARD_IN_PERSON']),
  /** O que está na tela: se a conta mudou, o servidor recusa e a tela recalcula. */
  expectedTotalCents: z.number().int().nonnegative(),
  expectedAmountCents: z.number().int().positive(),
});

export const tablePaymentSchema = z.object({ sessionId, paymentId: z.uuid() });

export const tableServiceSettingsSchema = z.object({
  waiterCanReceivePayments: z.boolean(),
  serviceFeeEnabled: z.boolean(),
  serviceFeeBasisPoints: z
    .number()
    .int()
    .min(1, 'Informe uma taxa maior que zero.')
    .max(MAX_SERVICE_FEE_BASIS_POINTS, 'A taxa pode ser de até 30%.'),
});

export type UpdateTableBillInput = z.input<typeof updateTableBillSchema>;
export type RequestTableBillInput = z.input<typeof requestTableBillSchema>;
export type RegisterTablePaymentInput = z.input<typeof registerTablePaymentSchema>;
export type TablePaymentInput = z.input<typeof tablePaymentSchema>;
export type TableServiceSettingsInput = z.infer<typeof tableServiceSettingsSchema>;
