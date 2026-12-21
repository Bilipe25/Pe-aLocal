import { z } from 'zod';

const stringId = z.union([z.string(), z.number()]).transform(String);

function normalizeLiveMode(value: unknown) {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

export const mercadoPagoOAuthTokenSchema = z
  .object({
    access_token: z.string().min(1),
    token_type: z.string().optional(),
    expires_in: z.number().int().positive(),
    scope: z.string().default(''),
    user_id: stringId,
    refresh_token: z.string().min(1),
    public_key: z.string().optional(),
    live_mode: z.unknown(),
  })
  .superRefine((token, context) => {
    if (!token.access_token.startsWith('APP_USR-')) {
      context.addIssue({
        code: 'custom',
        path: ['access_token'],
        message: 'A credencial recebida não é compatível com a Orders API.',
      });
    }
    if (normalizeLiveMode(token.live_mode) === null) {
      context.addIssue({
        code: 'custom',
        path: ['live_mode'],
        message: 'Não foi possível determinar o ambiente da credencial.',
      });
    }
  })
  .transform((token) => ({
    ...token,
    live_mode: normalizeLiveMode(token.live_mode) as boolean,
  }));

// Sem confirmação explícita de live_mode=false, trate o OAuth como capaz de
// cobrar em produção. Assim o sandbox usa a credencial de teste da aplicação
// para Orders. A identidade e a tag test_user continuam obrigatórias no serviço.
export const mercadoPagoSandboxOAuthTokenSchema = z.preprocess((value) => {
  if (value && typeof value === 'object' && !Array.isArray(value) && !('live_mode' in value)) {
    return { ...value, live_mode: true };
  }
  return value;
}, mercadoPagoOAuthTokenSchema);

const amountSchema = z.string().regex(/^\d+(?:\.\d{1,2})?$/u);

const mercadoPagoPaymentMethodSchema = z.object({
  id: z.string().optional(),
  type: z.string().optional(),
  qr_code: z.string().optional(),
  ticket_url: z.string().url().optional(),
});

const mercadoPagoPaymentSchema = z.object({
  id: z.string().optional(),
  amount: amountSchema.optional(),
  paid_amount: amountSchema.optional(),
  status: z.string().optional(),
  status_detail: z.string().optional(),
  date_of_expiration: z.string().optional(),
  payment_method: mercadoPagoPaymentMethodSchema.default({}),
});

const mercadoPagoTransactionsSchema = z
  .object({
    payments: z.array(mercadoPagoPaymentSchema).default([]),
  })
  .default({ payments: [] });

const mercadoPagoOrderBaseSchema = z.object({
  id: z.string().min(1),
  external_reference: z.string().min(1),
  currency: z.string().length(3).optional(),
  total_amount: amountSchema,
  total_paid_amount: amountSchema.optional(),
  total_refunded_amount: amountSchema.optional(),
  status: z.string().min(1),
  status_detail: z.string().min(1),
  transactions: mercadoPagoTransactionsSchema,
});

/**
 * O POST /v1/orders não garante user_id nem currency na resposta de criação.
 * A resposta é persistida para apresentar o Pix, mas nunca promove o pedido.
 */
export const mercadoPagoCreatedOrderSchema = mercadoPagoOrderBaseSchema.extend({
  user_id: stringId.optional(),
});

/**
 * Consultas autenticadas são a fonte canônica para conciliação e exigem user_id.
 */
export const mercadoPagoOrderSchema = mercadoPagoOrderBaseSchema.extend({
  user_id: stringId,
});

export const mercadoPagoOrderSearchSchema = z.object({
  data: z.array(mercadoPagoOrderSchema).default([]),
});

export const mercadoPagoSellerProfileSchema = z.object({
  id: stringId,
  tags: z.array(z.string()).default([]),
  // Apelido público da conta; só para o lojista conferir qual conta conectou.
  nickname: z.string().trim().max(100).optional().catch(undefined),
});

// Os webhooks leem só o que usam e ignoram campos extras (por exemplo `items`,
// `refunds` ou `total_refunded_amount`): um campo novo do provedor não pode
// fazer o evento ser recusado. A segurança vem da assinatura e da consulta da
// order no backend, nunca do corpo.
export const mercadoPagoWebhookSchema = z.object({
  id: stringId,
  live_mode: z.boolean(),
  type: z.enum(['orders', 'order', 'mp-connect']),
  action: z.string(),
  user_id: stringId,
  application_id: stringId,
  api_version: z.string().optional(),
  date_created: z.string().optional(),
  data: z.object({ id: stringId }),
});

/**
 * Algumas notificações reais de Orders são entregues sem `id` no nível raiz
 * e incluem a representação resumida da order dentro de `data`. O status do
 * corpo continua sem autoridade: apenas o ID é normalizado e a order é
 * consultada novamente no backend antes de qualquer transição local.
 */
export const mercadoPagoExpandedOrderWebhookSchema = z.object({
  action: z.string().regex(/^order\./u),
  api_version: z.string().optional(),
  application_id: stringId,
  id: stringId.optional(),
  data: z.object({
    currency_id: z.string().min(1),
    external_reference: z.string().min(1),
    id: stringId,
    status: z.string().min(1),
    status_detail: z.string().min(1),
    total_amount: z.union([z.string(), z.number()]),
    total_paid_amount: z.union([z.string(), z.number()]),
    transactions: z.object({
      payments: z.array(z.unknown()).min(1),
    }),
    type: z.string().min(1),
    version: z.union([z.string(), z.number()]),
  }),
  date_created: z.string().min(1),
  live_mode: z.boolean(),
  type: z.literal('order'),
  user_id: stringId,
});

/**
 * O botão "Testar URL" do painel envia uma sondagem assinada com uma order
 * fictícia expandida, sem o identificador do evento no nível raiz. Essa
 * sondagem comprova apenas conectividade e não pode entrar na reconciliação.
 */
export const mercadoPagoWebhookUrlValidationProbeSchema = z.object({
  action: z.string().regex(/^order\./u),
  api_version: z.string().optional(),
  application_id: stringId,
  data: z.object({
    external_reference: z.string().min(1),
    id: stringId,
    status: z.string().min(1),
    status_detail: z.string().min(1),
    total_paid_amount: z.union([z.string(), z.number()]),
    transactions: z.object({
      payments: z.array(z.unknown()).min(1),
    }),
    type: z.string().min(1),
    version: z.union([z.string(), z.number()]),
  }),
  date_created: z.string().optional(),
  live_mode: z.boolean(),
  type: z.literal('order'),
  user_id: stringId,
});

export type MercadoPagoCreatedOrder = z.infer<typeof mercadoPagoCreatedOrderSchema>;
export type MercadoPagoOrder = z.infer<typeof mercadoPagoOrderSchema>;
