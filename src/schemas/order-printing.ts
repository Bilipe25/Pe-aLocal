import { z } from 'zod';

const orderId = z.string().uuid('O pedido informado é inválido.');
const storeId = z.string().uuid('A loja informada é inválida.');
const stationId = z.string().uuid('O computador informado é inválido.');
const copy = z.enum(['KITCHEN', 'COURIER', 'CANCELLATION']);

export const printSettingsSchema = z
  .object({
    autoPrintEnabled: z.boolean(),
    copies: z.enum(['KITCHEN', 'COURIER', 'BOTH']),
    paperWidth: z.enum(['58', '80']),
  })
  .strict();

export const printStationSchema = z
  .object({
    stationId,
    name: z.string().trim().min(2, 'Dê um nome ao computador.').max(60, 'Use até 60 letras.'),
  })
  .strict();

export const claimPrintSchema = z.object({ storeId, stationId }).strict();
export const finishPrintSchema = z
  .object({ storeId, stationId, orderId, copy, printed: z.boolean() })
  .strict();
/** `manual`: a pessoa tocou em Imprimir, então o papel sai de qualquer jeito. */
export const reservePosTicketSchema = z.object({ orderId, manual: z.boolean() }).strict();
export const printCopiesSchema = z
  .object({ orderId, copies: z.array(copy).min(1).max(2) })
  .strict();

export type PrintSettingsInput = z.infer<typeof printSettingsSchema>;
export type PrintStationInput = z.infer<typeof printStationSchema>;
