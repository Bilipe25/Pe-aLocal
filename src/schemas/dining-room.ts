import { z } from 'zod';

export const diningSessionTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/u, 'Token de atendimento inválido.');

export const diningServiceRequestSchema = z.object({
  type: z.enum(['ASSISTANCE', 'BILL']),
  idempotencyKey: z.string().trim().min(16).max(80),
});

export const diningSessionMutationSchema = z.object({
  sessionId: z.string().uuid(),
  expectedVersion: z.number().int().nonnegative(),
});

export const closeDiningSessionSchema = diningSessionMutationSchema.extend({
  /** Encerra um atendimento esquecido que ainda tem pendências. */
  staleReason: z
    .string()
    .trim()
    .min(3, 'Informe o motivo do encerramento.')
    .max(200, 'O motivo deve ter no máximo 200 caracteres.')
    .optional(),
});

export const receiveDiningBillSchema = z.object({
  sessionId: z.string().uuid(),
  /** A forma do pedido da mesa é provisória: quem recebe diz a verdadeira. */
  method: z.enum(['PIX', 'CASH', 'CARD_IN_PERSON'], {
    message: 'Escolha como a mesa pagou.',
  }),
  orders: z
    .array(
      z.object({
        orderId: z.string().uuid(),
        expectedVersion: z.number().int().nonnegative(),
      }),
    )
    .min(1, 'Escolha ao menos um pedido para receber.')
    .max(50, 'Receba no máximo 50 pedidos por vez.')
    .refine((orders) => new Set(orders.map((order) => order.orderId)).size === orders.length, {
      message: 'O mesmo pedido foi enviado mais de uma vez.',
    }),
});

export const resolveDiningServiceRequestSchema = z.object({
  requestId: z.string().uuid(),
  expectedVersion: z.number().int().nonnegative(),
});

export const transferDiningSessionSchema = diningSessionMutationSchema.extend({
  destinationTableId: z.string().uuid(),
});

export type DiningServiceRequestInput = z.input<typeof diningServiceRequestSchema>;
export type CloseDiningSessionInput = z.input<typeof closeDiningSessionSchema>;
export type ReceiveDiningBillInput = z.input<typeof receiveDiningBillSchema>;
export type ResolveDiningServiceRequestInput = z.input<typeof resolveDiningServiceRequestSchema>;
export type TransferDiningSessionInput = z.input<typeof transferDiningSessionSchema>;
