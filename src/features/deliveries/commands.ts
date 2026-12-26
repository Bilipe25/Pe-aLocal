import { z } from 'zod';
export const reasons = [
  'Ninguém atendeu',
  'Não achei o endereço',
  'O cliente não quis receber',
  'Problema no pagamento',
  'Acidente ou problema na moto',
] as const;
const id = z.string().uuid();
const money = z.number().int().min(0).max(2147483647);
const note = z.string().trim().max(500);
const target = {
  orderId: id,
  version: z.number().int().nonnegative(),
  assignedAt: z.string().datetime(),
};
export const command = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('configure'),
    enabled: z.boolean(),
    fee: money.nullable(),
    members: z.array(id).max(500),
  }),
  z.object({ kind: z.literal('open'), initial: money }),
  z.object({ kind: z.literal('openFor'), initial: money, userId: id }),
  z.object({
    kind: z.literal('take'),
    orders: z
      .array(z.object({ id, version: z.number().int() }))
      .min(1)
      .max(50),
  }),
  z.object({ kind: z.literal('sort'), orders: z.array(id).min(1).max(500) }),
  z.object({ kind: z.literal('arrive'), ...target }),
  z.object({ kind: z.literal('issue'), ...target, reason: z.enum(reasons), note }),
  z.object({
    kind: z.literal('deliver'),
    ...target,
    method: z.enum(['CASH', 'PIX', 'CARD_ON_DELIVERY']).nullable(),
    tendered: money.nullable(),
    total: money,
  }),
  z.object({ kind: z.literal('undo'), orderId: id, pendingId: id }),
  z.object({
    kind: z.literal('resolve'),
    orderId: id,
    assignedAt: z.string(),
    choice: z.enum(['retry', 'return', 'received']),
  }),
  z.object({ kind: z.literal('close'), shiftId: id }),
  z.object({
    kind: z.literal('settle'),
    shiftId: id,
    amount: money,
    note,
    /** Quanto a tela mostrou: se uma entrega entrou depois, o acerto é recusado. */
    expected: money.optional(),
    /** Fechamento do dia: paga o ganho do turno com o dinheiro do caixa. */
    payFromDrawer: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('adjust'),
    shiftId: id,
    amount: z.number().int().min(-2147483647).max(2147483647),
    note: note.min(1),
  }),
]);
export type Command = z.infer<typeof command>;
export type Request = { id: string; storeId: string; body: Command };
export const requestSchema = z.object({ id, storeId: id, body: command });
export function cents(text: string) {
  const clean = text.trim().replace(',', '.');
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(clean)) return -1;
  const [whole, fraction = ''] = clean.split('.');
  const value = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return value > 2147483647 ? -1 : value;
}
export const methodLabels = {
  CASH: 'Dinheiro',
  CARD_ON_DELIVERY: 'Cartão',
  PIX: 'Pix',
  CARD_IN_PERSON: 'Cartão',
};
