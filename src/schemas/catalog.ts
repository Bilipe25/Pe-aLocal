import { z } from 'zod';
import { formBooleanWithDefault } from '@/schemas/form-boolean';
import { PRODUCT_TAGS } from '@/domain/catalog/product-tags';
import { CATEGORY_WEEKDAYS, timeToMinute } from '@/domain/catalog/category-schedule';

const WEEKDAY_VALUES = CATEGORY_WEEKDAYS.map((day) => day.value) as [string, ...string[]];

/** Lista separada por vírgula vinda de um campo oculto do formulário. */
function commaList<T extends string>(allowed: readonly T[]) {
  return z
    .string()
    .optional()
    .default('')
    .transform((value) =>
      [...new Set(value.split(',').map((item) => item.trim()))].filter((item): item is T =>
        (allowed as readonly string[]).includes(item),
      ),
    );
}

// =============================================================================
// Schemas de Catálogo
// =============================================================================
// IMPORTANTE: Não usar z.coerce.boolean() — Boolean("false") === true (BUG).
// Usar formBooleanSchema ou formBooleanWithDefault para campos de FormData.
// =============================================================================

export const createCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Nome deve ter pelo menos 2 caracteres.')
      .max(80, 'Nome deve ter no máximo 80 caracteres.'),
    description: z
      .string()
      .trim()
      .max(300, 'Descrição deve ter no máximo 300 caracteres.')
      .optional()
      .default(''),
    sortOrder: z.coerce.number().int().min(0).default(0),
    isActive: formBooleanWithDefault(true),
    availableWeekdays: commaList(WEEKDAY_VALUES),
    availableStart: z.string().optional().default(''),
    availableEnd: z.string().optional().default(''),
  })
  .superRefine((data, ctx) => {
    const start = data.availableStart.trim();
    const end = data.availableEnd.trim();
    if (!start && !end) return;
    const startMinute = timeToMinute(start);
    const endMinute = timeToMinute(end);
    if (startMinute === null || endMinute === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Informe o horário de início e de fim da categoria.',
        path: ['availableStart'],
      });
    } else if (startMinute === endMinute) {
      ctx.addIssue({
        code: 'custom',
        message: 'O horário de início e o de fim não podem ser iguais.',
        path: ['availableEnd'],
      });
    }
  })
  .transform(({ availableStart, availableEnd, ...data }) => ({
    ...data,
    availableStartMinute: timeToMinute(availableStart),
    availableEndMinuteExclusive: timeToMinute(availableEnd),
  }));

export const updateCategorySchema = createCategorySchema;

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

export const createProductSchema = z.object({
  // O PostgreSQL aceita UUIDs canônicos sem bits RFC de versão, formato usado
  // pelos IDs determinísticos do seed. z.guid() valida o formato armazenável
  // sem rejeitar categorias que já existem no banco.
  categoryId: z.guid('Categoria inválida.'),
  name: z
    .string()
    .trim()
    .min(2, 'Nome deve ter pelo menos 2 caracteres.')
    .max(120, 'Nome deve ter no máximo 120 caracteres.'),
  description: z
    .string()
    .trim()
    .max(500, 'Descrição deve ter no máximo 500 caracteres.')
    .optional()
    .default(''),
  basePrice: z.coerce
    .number()
    .min(0, 'Preço não pode ser negativo.')
    .max(999999.99, 'Preço excede o limite máximo.'),
  isAvailable: formBooleanWithDefault(true),
  isFeatured: formBooleanWithDefault(false),
  allowNotes: formBooleanWithDefault(true),
  sortOrder: z.coerce.number().int().min(0).default(0),
  tags: commaList(PRODUCT_TAGS),
  servesPeople: z
    .union([
      z.literal('').transform(() => null),
      z.coerce
        .number()
        .int('Informe um número inteiro de pessoas.')
        .min(1, 'Serve pelo menos 1 pessoa.')
        .max(50, 'Informe no máximo 50 pessoas.'),
    ])
    .optional()
    .transform((value) => value ?? null),
});

export const updateProductSchema = createProductSchema;

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const productAvailabilitySchema = z
  .object({
    isAvailable: z.boolean().optional(),
    isSoldOut: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.isAvailable !== undefined || value.isSoldOut !== undefined, {
    message: 'Informe o estado de disponibilidade que deve ser alterado.',
  });

export const catalogMoveDirectionSchema = z.enum(['up', 'down']);

export const catalogOrderedIdsSchema = z
  .array(z.guid('Identificador de catálogo inválido.'))
  .min(1)
  .max(500, 'Não é possível reordenar mais de 500 itens por operação.')
  .refine((ids) => new Set(ids).size === ids.length, {
    message: 'A lista de ordenação contém itens repetidos.',
  });

const optionGroupSchema = z.object({
  productId: z.guid('Produto inválido.'),
  title: z
    .string()
    .trim()
    .min(2, 'Título deve ter pelo menos 2 caracteres.')
    .max(80, 'Título deve ter no máximo 80 caracteres.'),
  description: z
    .string()
    .trim()
    .max(200, 'Descrição deve ter no máximo 200 caracteres.')
    .optional()
    .default(''),
  isRequired: formBooleanWithDefault(false),
  isMultiple: formBooleanWithDefault(false),
  minSelections: z.coerce.number().int().min(0, 'Mínimo deve ser >= 0.').default(0),
  maxSelections: z.coerce.number().int().min(1, 'Máximo deve ser >= 1.').default(1),
  /** SUM soma cada opção; AVERAGE e HIGHEST são para pizza de sabores. */
  pricingMode: z.enum(['SUM', 'AVERAGE', 'HIGHEST']).default('SUM'),
  /** SIZE: tamanhos da pizza (muda preço e limite dos sabores). */
  kind: z.enum(['STANDARD', 'SIZE']).default('STANDARD'),
  sortOrder: z.coerce.number().int().min(0).default(0),
  isActive: formBooleanWithDefault(true),
});

function validateOptionGroupSelections(
  value: {
    isRequired: boolean;
    isMultiple: boolean;
    minSelections: number;
    maxSelections: number;
  },
  context: z.RefinementCtx,
) {
  if (value.minSelections > value.maxSelections) {
    context.addIssue({
      code: 'custom',
      path: ['minSelections'],
      message: 'O mínimo de escolhas não pode ser maior que o máximo.',
    });
  }
  if (value.isRequired && value.minSelections < 1) {
    context.addIssue({
      code: 'custom',
      path: ['minSelections'],
      message: 'Um grupo obrigatório deve exigir ao menos uma escolha.',
    });
  }
  if (!value.isRequired && value.minSelections !== 0) {
    context.addIssue({
      code: 'custom',
      path: ['minSelections'],
      message: 'Um grupo opcional deve permitir zero escolhas.',
    });
  }
  if (!value.isMultiple && value.maxSelections !== 1) {
    context.addIssue({
      code: 'custom',
      path: ['maxSelections'],
      message: 'Um grupo de escolha única deve permitir exatamente uma escolha.',
    });
  }
}

export const createOptionGroupSchema = optionGroupSchema.superRefine(validateOptionGroupSelections);

export const updateOptionGroupSchema = optionGroupSchema
  .omit({ productId: true })
  .superRefine(validateOptionGroupSelections);

export type CreateOptionGroupInput = z.infer<typeof createOptionGroupSchema>;
export type UpdateOptionGroupInput = z.infer<typeof updateOptionGroupSchema>;

const optionSizePricesSchema = z
  .array(
    z.object({
      sizeOptionId: z.guid(),
      price: z.number().min(0).max(999999.99),
    }),
  )
  .max(12);

export const createOptionSchema = z.object({
  groupId: z.guid('Grupo inválido.'),
  name: z
    .string()
    .trim()
    .min(1, 'Nome é obrigatório.')
    .max(80, 'Nome deve ter no máximo 80 caracteres.'),
  price: z.coerce
    .number()
    .min(0, 'Preço não pode ser negativo.')
    .max(999999.99, 'Preço excede o limite máximo.')
    .default(0),
  /** Ingredientes do sabor ou detalhes do tamanho. */
  description: z
    .string()
    .trim()
    .max(200, 'Ingredientes devem ter no máximo 200 caracteres.')
    .optional()
    .default('')
    .transform((value) => value || null),
  /** Tamanho: até quantos sabores. Vazio = sem limite próprio. */
  maxFlavors: z
    .union([
      z.literal(''),
      z.coerce.number().int().min(1, 'Mínimo de 1 sabor.').max(8, 'Máximo de 8 sabores.'),
    ])
    .optional()
    .transform((value) => (typeof value === 'number' ? value : null)),
  /** Sabor: preço por tamanho, em JSON [{ sizeOptionId, price }] com preço em reais. */
  sizePrices: z
    .string()
    .optional()
    .default('[]')
    .transform((value, context) => {
      try {
        const parsed = optionSizePricesSchema.safeParse(JSON.parse(value || '[]'));
        if (parsed.success) return parsed.data;
      } catch {
        // cai no erro abaixo
      }
      context.addIssue({ code: 'custom', message: 'Preços por tamanho inválidos.' });
      return z.NEVER;
    }),
  isAvailable: formBooleanWithDefault(true),
  sortOrder: z.coerce.number().int().min(0).default(0),
});

export const updateOptionSchema = createOptionSchema.omit({ groupId: true });

export type CreateOptionInput = z.infer<typeof createOptionSchema>;
export type UpdateOptionInput = z.infer<typeof updateOptionSchema>;
