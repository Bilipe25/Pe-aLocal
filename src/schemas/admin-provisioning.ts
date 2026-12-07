import { z } from 'zod';

import { slugSchema } from '@/schemas/store';

// =============================================================================
// Cadastro administrativo de estabelecimentos, lojas e acessos
// =============================================================================

const emailSchema = z
  .string()
  .trim()
  .min(1, 'Informe o e-mail.')
  .max(254, 'E-mail muito longo.')
  .email('E-mail inválido.')
  .transform((value) => value.toLowerCase());

const personNameSchema = z
  .string()
  .trim()
  .min(2, 'O nome deve ter pelo menos 2 caracteres.')
  .max(100, 'Nome muito longo.');

/** Senha inicial definida pelo administrador; a pessoa pode trocá-la em "Esqueci a senha". */
const initialPasswordSchema = z
  .string()
  .min(8, 'A senha inicial deve ter pelo menos 8 caracteres.')
  .max(128, 'Senha muito longa.');

const storeNameSchema = z
  .string()
  .trim()
  .min(2, 'O nome da loja deve ter pelo menos 2 caracteres.')
  .max(100, 'Nome da loja muito longo.');

const storeSlugSchema = z.string().trim().toLowerCase().pipe(slugSchema);

const documentSchema = z
  .string()
  .trim()
  .max(18, 'Documento muito longo.')
  .optional()
  .transform((value) => (value ? value : undefined))
  .refine(
    (value) => !value || /^\d{11}$|^\d{14}$/.test(value.replace(/\D/g, '')),
    'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).',
  );

export const createTenantSchema = z.object({
  tenantName: z
    .string()
    .trim()
    .min(2, 'O nome do estabelecimento deve ter pelo menos 2 caracteres.')
    .max(120, 'Nome do estabelecimento muito longo.'),
  document: documentSchema,
  ownerName: personNameSchema,
  ownerEmail: emailSchema,
  ownerPassword: initialPasswordSchema,
  storeName: storeNameSchema,
  storeSlug: storeSlugSchema,
});

export type CreateTenantInput = z.input<typeof createTenantSchema>;

export const createStoreSchema = z.object({
  name: storeNameSchema,
  slug: storeSlugSchema,
});

export type CreateStoreInput = z.input<typeof createStoreSchema>;

export const PROVISIONABLE_ROLES = ['OWNER', 'MANAGER', 'ATTENDANT'] as const;

export const addTenantMemberSchema = z.object({
  name: personNameSchema,
  email: emailSchema,
  role: z.enum(PROVISIONABLE_ROLES, { message: 'Escolha um papel válido.' }),
  /**
   * Obrigatória apenas quando a pessoa ainda não tem conta. A verificação final
   * acontece no serviço, que sabe se o e-mail já existe.
   */
  password: z
    .string()
    .max(128, 'Senha muito longa.')
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export type AddTenantMemberInput = z.input<typeof addTenantMemberSchema>;

export function validationDetails(error: z.ZodError) {
  return error.issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
}
