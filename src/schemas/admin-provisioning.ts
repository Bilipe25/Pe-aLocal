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
/** Plano inicial da loja; sem escolha, a loja nasce no Essencial. */
export const storePlanKeySchema = z
  .enum(['ESSENTIAL', 'PROFESSIONAL', 'COMPLETE'])
  .optional()
  .transform((value) => value ?? 'ESSENTIAL');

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
  storePlan: storePlanKeySchema,
});

export type CreateTenantInput = z.input<typeof createTenantSchema>;

export const createStoreSchema = z.object({
  name: storeNameSchema,
  slug: storeSlugSchema,
  plan: storePlanKeySchema,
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

export const updateTenantMemberAccessSchema = z
  .object({
    role: z.enum(PROVISIONABLE_ROLES, { message: 'Escolha um papel válido.' }).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => value.role !== undefined || value.isActive !== undefined, {
    message: 'Nada para alterar.',
  });

export type UpdateTenantMemberAccessInput = z.input<typeof updateTenantMemberAccessSchema>;

export const updateTenantProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'O nome do estabelecimento deve ter pelo menos 2 caracteres.')
    .max(120, 'Nome do estabelecimento muito longo.'),
  document: documentSchema,
});

export type UpdateTenantProfileInput = z.input<typeof updateTenantProfileSchema>;

/** Guarda CPF/CNPJ só com dígitos, para comparar cadastros sem depender da máscara. */
export function normalizeDocument(value: string | undefined | null) {
  const digits = value?.replace(/\D/g, '') ?? '';
  return digits || null;
}

export function formatDocument(value: string | null | undefined) {
  const digits = normalizeDocument(value);
  if (!digits) return null;
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (digits.length === 14) {
    return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  }
  return value ?? null;
}
