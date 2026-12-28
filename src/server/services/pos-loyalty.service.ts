import 'server-only';

import type { Prisma } from '@prisma/client';

import { normalizePhone, validateBrazilianPhone } from '@/lib/brazil';
import { getDb } from '@/server/database/client';
import { AuthorizationError, CheckoutError } from '@/server/errors';
import { hasTenantPermission, Permission } from '@/server/permissions';
import {
  attachAuthorizedLoyaltyBenefits,
  evaluateAuthorizedLoyaltyRewards,
  loyaltyRewardTitle,
  type AuthorizedLoyaltyReward,
  type ResolvedCheckoutQuote,
} from '@/server/services/checkout-quote.service';
import { getCheckoutLoyaltyRewards } from '@/server/services/loyalty.service';
import { requirePosContext } from '@/server/services/pos-context.service';

type Client = Prisma.TransactionClient | ReturnType<typeof getDb>;
type StoreScope = { tenantId: string; storeId: string };

const VERIFIED_IDENTITY = {
  OR: [{ phoneVerifiedAt: { not: null } }, { emailVerifiedAt: { not: null } }],
};

/** Vale a escolha mais recente do dono, mesmo pausada: prêmio já ganho continua valendo. */
export async function isCounterRedemptionEnabled(client: Client, scope: StoreScope) {
  const latest = await client.loyaltyProgram.findFirst({
    where: scope,
    orderBy: { version: 'desc' },
    select: { counterRedemptionEnabled: true },
  });
  return Boolean(latest?.counterRedemptionEnabled);
}

/** Prêmios que o cliente escolhido pode usar no balcão. Vazio com a opção desligada. */
export async function getPosLoyaltyRewards(
  tx: Prisma.TransactionClient,
  input: StoreScope & { customerId: string },
): Promise<{ consumerIdentityId: string; rewards: AuthorizedLoyaltyReward[] } | null> {
  const scope = { tenantId: input.tenantId, storeId: input.storeId };
  if (!(await isCounterRedemptionEnabled(tx, scope))) return null;
  const customer = await tx.customer.findFirst({
    where: { id: input.customerId, tenantId: input.tenantId, consumerIdentity: VERIFIED_IDENTITY },
    select: { consumerIdentityId: true },
  });
  if (!customer?.consumerIdentityId) return null;
  const { consumerIdentityId } = customer;
  return {
    consumerIdentityId,
    rewards: await getCheckoutLoyaltyRewards(tx, { ...scope, consumerIdentityId }),
  };
}

/**
 * Aplica o prêmio escolhido no PDV com a mesma conta da sacola do cliente. Não soma com
 * cupom nem com desconto manual. Se ele não couber no pedido, o total sai sem o prêmio e
 * o motivo vai junto, escrito para a equipe.
 */
export function attachPosLoyaltyBenefits(
  quote: ResolvedCheckoutQuote,
  rewards: AuthorizedLoyaltyReward[],
  selectedRewardId: string | undefined,
  now = new Date(),
) {
  const manualDiscount = quote.manualDiscount > 0;
  const { evaluated } = evaluateAuthorizedLoyaltyRewards(quote, rewards, now);
  const selected = evaluated.find((item) => item.reward.id === selectedRewardId);
  const priced = attachAuthorizedLoyaltyBenefits(
    quote,
    rewards,
    selected?.eligible && !manualDiscount ? selected.reward.id : undefined,
    now,
  );
  const reasonFor = (reward: AuthorizedLoyaltyReward, reason: string | null) => {
    if (manualDiscount) return 'Tire o desconto manual para usar o prêmio.';
    if (!reason) return null;
    if (quote.coupon || quote.couponDiscount > 0) return 'Tire o cupom para usar o prêmio.';
    if (reward.freeProductState === 'SOLD_OUT') return 'O produto do prêmio acabou por enquanto.';
    if (reward.freeProductState === 'ARCHIVED') return 'O produto do prêmio saiu do cardápio.';
    return reason;
  };
  return {
    ...priced,
    loyaltyBenefits: evaluated.map((item, index) => ({
      ...priced.loyaltyBenefits[index]!,
      eligible: item.eligible && !manualDiscount,
      reason: reasonFor(item.reward, item.reason),
    })),
  };
}

/** Na gravação não há meio-termo: o prêmio escolhido entra no pedido ou o pedido é recusado. */
export async function applyPosLoyaltyReward(
  tx: Prisma.TransactionClient,
  input: StoreScope & { customerId: string | null; rewardId: string; atTable: boolean; now: Date },
  quote: ResolvedCheckoutQuote,
) {
  const loyalty =
    input.customerId && !input.atTable
      ? await getPosLoyaltyRewards(tx, { ...input, customerId: input.customerId })
      : null;
  if (!loyalty) {
    throw new CheckoutError('CART_INVALID', 'O prêmio não pode ser usado neste pedido.', 409);
  }
  const priced = attachPosLoyaltyBenefits(quote, loyalty.rewards, input.rewardId, input.now);
  if (priced.appliedLoyaltyRewardId !== input.rewardId) {
    throw new CheckoutError(
      'CART_INVALID',
      priced.loyaltyBenefits.find((benefit) => benefit.id === input.rewardId)?.reason ??
        'Este prêmio não está mais disponível.',
      409,
    );
  }
  return { quote: priced, consumerIdentityId: loyalty.consumerIdentityId };
}

/** Quem é o dono do telefone digitado no balcão e o que ele tem para usar. */
export async function findPosLoyaltyCustomer(phone: string) {
  const context = await requirePosContext();
  if (!hasTenantPermission(context.session, Permission.VIEW_CUSTOMER_CONTACT)) {
    throw new AuthorizationError('Seu perfil não pode consultar dados de clientes.');
  }
  if (!validateBrazilianPhone(phone)) return null;
  const scope = { tenantId: context.session.tenantId, storeId: context.store.id };
  if (!(await isCounterRedemptionEnabled(getDb(), scope))) return null;
  const customer = await getDb().customer.findFirst({
    where: {
      tenantId: scope.tenantId,
      phoneNormalized: normalizePhone(phone),
      // Só quem já comprou nesta loja, como na busca de clientes do PDV.
      orders: { some: scope },
      consumerIdentity: VERIFIED_IDENTITY,
    },
    select: { id: true, name: true },
  });
  if (!customer) return null;
  const loyalty = await getDb().$transaction((tx) =>
    getPosLoyaltyRewards(tx, { ...scope, customerId: customer.id }),
  );
  if (!loyalty) return null;
  return {
    customerId: customer.id,
    name: customer.name,
    rewards: loyalty.rewards.map((reward) => ({
      id: reward.id,
      title: loyaltyRewardTitle(reward),
      validUntil:
        reward.expiresAt?.toLocaleDateString('pt-BR', {
          day: 'numeric',
          month: 'long',
          timeZone: context.store.timeZone,
        }) ?? null,
    })),
  };
}
