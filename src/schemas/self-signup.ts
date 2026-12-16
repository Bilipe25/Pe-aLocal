import { z } from 'zod';

import { STARTER_SEGMENTS } from '@/content/starter-menus';
import { normalizePhone, validateBrazilianPhone } from '@/lib/brazil';

// =============================================================================
// Cadastro pelo site: conta do proprietário + primeira loja em teste grátis
// =============================================================================

export const SELF_SIGNUP_PLANS = ['ESSENTIAL', 'PROFESSIONAL', 'COMPLETE'] as const;

const MARKETING_PLAN_TO_KEY = {
  essencial: 'ESSENTIAL',
  profissional: 'PROFESSIONAL',
  completo: 'COMPLETE',
} as const;

/** Converte o plano da URL (`?plano=profissional`) para a chave interna. */
export function planKeyFromMarketingSlug(slug: string | null | undefined) {
  return MARKETING_PLAN_TO_KEY[slug as keyof typeof MARKETING_PLAN_TO_KEY] ?? 'ESSENTIAL';
}

const phoneSchema = z
  .string()
  .trim()
  .min(1, 'Informe o WhatsApp da loja.')
  .max(20, 'WhatsApp inválido.')
  .refine((value) => validateBrazilianPhone(value), 'Informe um WhatsApp com DDD.')
  .transform((value) => normalizePhone(value));

/** Dados do negócio guardados na conta até o e-mail ser confirmado. */
export const selfSignupProfileSchema = z.object({
  storeName: z
    .string()
    .trim()
    .min(2, 'O nome da loja deve ter pelo menos 2 caracteres.')
    .max(100, 'Nome da loja muito longo.'),
  phone: phoneSchema,
  plan: z.enum(SELF_SIGNUP_PLANS),
  /** Tipo de negócio: define o cardápio de exemplo. Opcional para cadastros antigos. */
  segment: z.enum(STARTER_SEGMENTS).optional(),
});

export const selfSignupSchema = selfSignupProfileSchema.extend({
  name: z.string().trim().min(2, 'Informe seu nome.').max(100, 'Nome muito longo.'),
  email: z
    .string()
    .trim()
    .min(1, 'Informe o e-mail.')
    .max(254, 'E-mail muito longo.')
    .email('E-mail inválido.')
    .transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(8, 'A senha deve ter pelo menos 8 caracteres.')
    .max(128, 'Senha muito longa.'),
  turnstileToken: z.string().max(2048).optional(),
});

export type SelfSignupInput = z.input<typeof selfSignupSchema>;
export type SelfSignupProfile = z.output<typeof selfSignupProfileSchema>;

/** Chave dos metadados da conta onde os dados do negócio esperam a confirmação. */
export const SIGNUP_METADATA_KEY = 'pedidolocal_signup';

export interface SignupAuthUser {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
}

export function hasPendingSignupData(user: SignupAuthUser) {
  return Boolean(user.user_metadata?.[SIGNUP_METADATA_KEY]);
}
