import { z } from 'zod';

import { validatePixKey } from '@/lib/brazil';

const MAX_AMOUNT_CENTS = 10_000_000;

/** Dia `AAAA-MM-DD` que existe no calendário (31/02 é recusado). */
export const billingDaySchema = z.iso.date('Informe uma data válida.');

const amountCentsSchema = z
  .number()
  .int('Informe o valor em centavos.')
  .min(1, 'O valor deve ser maior que zero.')
  .max(MAX_AMOUNT_CENTS, 'Valor muito alto.');

const reasonSchema = z
  .string()
  .trim()
  .min(3, 'Escreva o motivo.')
  .max(200, 'Use até 200 caracteres.');

export const confirmInvoiceSchema = z.object({
  paidOn: billingDaySchema,
  paymentMethod: z.enum(['PIX_MANUAL', 'OTHER']).default('PIX_MANUAL'),
});

export const extendInvoiceSchema = z.object({ until: billingDaySchema });
export const invoiceReasonSchema = z.object({ reason: reasonSchema });

export const extraInvoiceSchema = z.object({
  amountCents: amountCentsSchema,
  dueOn: billingDaySchema,
  description: z
    .string()
    .trim()
    .min(3, 'Diga do que é a cobrança.')
    .max(200, 'Use até 200 caracteres.'),
});

export const billingSituationSchema = z.discriminatedUnion('situation', [
  z.object({ situation: z.literal('EXEMPT') }),
  z.object({ situation: z.literal('TRIAL'), trialEndsOn: billingDaySchema }),
  z.object({
    situation: z.literal('ACTIVE'),
    nextDueOn: billingDaySchema,
    /** Só é preciso quando o dia fixo não cabe no primeiro mês (ex.: 31). */
    billingDay: z.number().int().min(1).max(31).optional(),
  }),
]);

export const storePlanPriceSchema = z.object({
  planId: z.string().min(1, 'Escolha um plano.'),
  /** `null` = usar o valor do plano. */
  agreedPriceCents: amountCentsSchema.nullable(),
});

const days = (min: number, max: number) =>
  z.coerce
    .number('Informe um número.')
    .int('Use um número inteiro.')
    .min(min, `O mínimo é ${min}.`)
    .max(max, `O máximo é ${max}.`);

export const billingSettingsSchema = z
  .object({
    pixKeyType: z.enum(['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'RANDOM']).nullable(),
    pixKey: z.string().trim().max(100, 'Chave muito longa.'),
    pixRecipientName: z.string().trim().max(120, 'Use até 120 caracteres.'),
    trialDays: days(1, 365),
    firstInvoiceDays: days(0, 60),
    overdueDaysToPause: days(1, 90),
  })
  .superRefine(({ pixKeyType, pixKey }, context) => {
    if (pixKey && !pixKeyType) {
      context.addIssue({ code: 'custom', path: ['pixKeyType'], message: 'Escolha o tipo.' });
    }
    if (pixKeyType && !validatePixKey(pixKeyType, pixKey)) {
      context.addIssue({
        code: 'custom',
        path: ['pixKey'],
        message: 'Esta chave não combina com o tipo escolhido.',
      });
    }
  });

/** O site sempre mostra um preço, então o valor não pode ficar vazio. */
export const sitePlanPriceSchema = z.object({ monthlyPriceCents: amountCentsSchema });

export const platformPlanSchema = z.object({
  name: z.string().trim().min(2, 'Dê um nome ao plano.').max(80, 'Use até 80 caracteres.'),
  /** `null` = sem valor: nenhuma fatura é gerada. */
  monthlyPriceCents: amountCentsSchema.nullable(),
  isActive: z.boolean(),
});
