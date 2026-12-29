import { z } from 'zod';

import {
  normalizeWhatsappText,
  WHATSAPP_MESSAGE_KINDS,
  WHATSAPP_MESSAGE_MAX_LENGTH,
} from '@/domain/store-whatsapp/messages';

const kindSchema = z.enum(WHATSAPP_MESSAGE_KINDS, { error: 'Mensagem inválida.' });
// O limite certo é o da mensagem inteira, conferido no serviço; aqui só barra excesso.
const partSchema = z
  .string({ error: 'Texto inválido.' })
  .max(WHATSAPP_MESSAGE_MAX_LENGTH * 4, 'A mensagem passou do limite.')
  .transform(normalizeWhatsappText);

export const saveWhatsappMessageSchema = z.object({
  kind: kindSchema,
  before: partSchema,
  after: partSchema,
});

export const activateWhatsappMessageSchema = z.discriminatedUnion('activated', [
  z.object({
    kind: kindSchema,
    activated: z.literal(true),
    /** A mensagem que estava na tela: se mudou no meio tempo, a pessoa copiou outra. */
    text: z.string().max(5_000),
  }),
  z.object({ kind: kindSchema, activated: z.literal(false) }),
]);

export type SaveWhatsappMessageInput = z.input<typeof saveWhatsappMessageSchema>;
export type ActivateWhatsappMessageInput = z.input<typeof activateWhatsappMessageSchema>;
