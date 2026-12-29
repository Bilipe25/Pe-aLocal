import { z } from 'zod';

import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_MESSAGE_MAX,
  ANNOUNCEMENT_TARGETS,
  ANNOUNCEMENT_TITLE_MAX,
  ANNOUNCEMENT_TYPES,
  fromBrasilia,
  type AnnouncementAudience,
  type AnnouncementTargetKey,
  type AnnouncementType,
} from '@/domain/notifications/announcements';
import { webPushSubscriptionInputSchema } from '@/schemas/web-push';

const keys = <T extends string>(options: Record<T, unknown>) => Object.keys(options) as [T, ...T[]];

/** Só texto: quebras e espaços repetidos viram um espaço. */
const plainText = (max: number, empty: string) =>
  z
    .string()
    .transform((value) => value.replace(/[\s\p{Cc}]+/gu, ' ').trim())
    .pipe(z.string().min(1, empty).max(max, `Use até ${max} caracteres.`));

const brasiliaTime = z.string().transform((value, context) => {
  const date = fromBrasilia(value);
  if (date) return date;
  context.addIssue({ code: 'custom', message: 'Informe o dia e a hora.' });
  return z.NEVER;
});

export const announcementSchema = z
  .object({
    /** Presente ao editar um agendado. */
    id: z.uuid().nullable(),
    requestKey: z.uuid(),
    type: z.enum(keys<AnnouncementType>(ANNOUNCEMENT_TYPES)),
    title: plainText(ANNOUNCEMENT_TITLE_MAX, 'Escreva o título.'),
    message: plainText(ANNOUNCEMENT_MESSAGE_MAX, 'Escreva a mensagem.'),
    audience: z.enum(keys<AnnouncementAudience>(ANNOUNCEMENT_AUDIENCES)),
    storeIds: z.array(z.uuid()).max(5_000),
    target: z.enum(keys<AnnouncementTargetKey>(ANNOUNCEMENT_TARGETS)).nullable(),
    /** Nulo: agora. */
    scheduledFor: brasiliaTime.nullable(),
    /** Nulo: sem faixa. */
    bannerUntil: brasiliaTime.nullable(),
    pushEnabled: z.boolean(),
    /** Quantas lojas a tela mostrou na confirmação. */
    expectedStores: z.number().int().min(0),
  })
  .superRefine((input, context) => {
    if (input.audience === 'CHOSEN' && input.storeIds.length === 0) {
      context.addIssue({ code: 'custom', path: ['storeIds'], message: 'Escolha uma loja.' });
    }
  });

/** A prévia enviada só para o aparelho do Super Admin. */
export const announcementTestSchema = z.object({
  title: plainText(ANNOUNCEMENT_TITLE_MAX, 'Escreva o título.'),
  message: plainText(ANNOUNCEMENT_MESSAGE_MAX, 'Escreva a mensagem.'),
  subscription: webPushSubscriptionInputSchema,
});

export type AnnouncementInput = z.input<typeof announcementSchema>;
