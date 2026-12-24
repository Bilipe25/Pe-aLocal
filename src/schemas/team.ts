import { z } from 'zod';

import { isEasyPin, PIN_ROLES } from '@/domain/team/pin-access';
import { validateBrazilianPhone } from '@/lib/brazil';
import { PROVISIONABLE_ROLES } from '@/schemas/admin-provisioning';

/** Garçom, Cozinha e Entregador entram só por convite, então não estão no cadastro com e-mail. */
export const TEAM_ROLES = [...PROVISIONABLE_ROLES, 'WAITER', 'KITCHEN', 'COURIER'] as const;

export const teamPermissionsSchema = z
  .strictObject({
    orders: z.boolean(),
    pos: z.boolean(),
    cancelOrders: z.boolean(),
    catalog: z.boolean(),
    reports: z.boolean(),
  })
  .partial();

/** Mudança no acesso de uma pessoa. Quem pode dar cada papel é decidido no serviço. */
export const updateTeamMemberSchema = z
  .strictObject({
    role: z.enum(TEAM_ROLES, { message: 'Escolha um papel válido.' }).optional(),
    isActive: z.boolean().optional(),
    permissions: teamPermissionsSchema.optional(),
  })
  .refine(
    (value) =>
      value.role !== undefined ||
      value.isActive !== undefined ||
      Object.values(value.permissions ?? {}).some((allowed) => allowed !== undefined),
    { message: 'Nada para alterar.' },
  );

export type UpdateTeamMemberInput = z.input<typeof updateTeamMemberSchema>;

export const createTeamInviteSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, 'Digite o nome da pessoa.')
    .max(80, 'Use até 80 letras no nome.')
    .refine((value) => !/[\r\n\t]/.test(value), 'Digite o nome em uma linha só.'),
  phone: z.string().max(30).refine(validateBrazilianPhone, 'Digite um WhatsApp válido, com DDD.'),
  role: z.enum(PIN_ROLES, { message: 'Escolha um papel válido.' }),
});

export type CreateTeamInviteInput = z.input<typeof createTeamInviteSchema>;

const pin = z.string().regex(/^\d{4}$/, 'O PIN tem quatro números.');
const token = z.string().regex(/^[\w-]{43}$/, 'Este link não é válido.');

export const pinSchema = z.strictObject({ pin });
export const inviteTokenSchema = z.strictObject({ token });
export const acceptInviteSchema = z.strictObject({
  token,
  pin: pin.refine((value) => !isEasyPin(value), 'Escolha um PIN menos óbvio que esse.'),
});
