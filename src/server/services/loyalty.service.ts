import 'server-only';

import { Prisma, type LoyaltyProgram, type LoyaltyReversalOutcome } from '@prisma/client';

import {
  loyaltyProgramInputSchema,
  type LoyaltyProgramInput,
  type LoyaltyRewardType,
  type ParsedLoyaltyProgramInput,
} from '@/schemas/loyalty';
import { getStoreDayRangeUtc, getStoreDayStart, getStoreLocalDate } from '@/lib/time/store-time';
import { getDb } from '@/server/database/client';
import { AuthorizationError, NotFoundError, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import type { AuthorizedLoyaltyReward } from '@/server/services/checkout-quote.service';
import { createLoyaltyNotificationEvent } from '@/server/services/operational-outbox.service';

type LoyaltyTx = Prisma.TransactionClient;
const DAY_MS = 24 * 60 * 60 * 1_000;
const RETURNED_REWARD_GRACE_DAYS = 7;
const AVERAGE_ORDER_DAYS = 90;
// Com poucos pedidos, a média diria mais sobre o acaso do que sobre a loja.
const AVERAGE_ORDER_MINIMUM_COUNT = 10;
// O mesmo padrão da coluna `timeZone` de `Store`.
const DEFAULT_TIME_ZONE = 'America/Fortaleza';

async function requireLoyaltyContext(permission: Permission) {
  const context = await requireActiveStoreContext(permission);
  if (!context.store.entitlement?.loyaltyEnabled) throw new NotFoundError('Página');
  if (!context.store.entitlement.consumerIdentityEnabled) throw new NotFoundError('Página');
  return context;
}

/**
 * Benefícios ainda válidos de uma loja cuja Fidelidade saiu do plano: eles
 * continuam valendo até o uso ou o vencimento.
 */
export async function getOutstandingLoyaltyRewardsSummary(tenantId: string, storeId: string) {
  const db = getDb();
  const { dayStart } = await rewardClock(db, storeId);
  const available = { tenantId, storeId, status: 'AVAILABLE' as const };
  const [count, withoutExpiry, latest] = await Promise.all([
    db.loyaltyReward.count({
      where: { ...available, OR: [{ expiresAt: null }, { expiresAt: { gte: dayStart } }] },
    }),
    db.loyaltyReward.count({ where: { ...available, expiresAt: null } }),
    db.loyaltyReward.findFirst({
      where: { ...available, expiresAt: { gte: dayStart } },
      orderBy: { expiresAt: 'desc' },
      select: { expiresAt: true },
    }),
  ]);
  return { count, withoutExpiry, lastExpiresAt: latest?.expiresAt ?? null };
}

async function databaseNow(client: LoyaltyTx | ReturnType<typeof getDb>) {
  const [clock] = await client.$queryRaw<Array<{ now: Date }>>(
    Prisma.sql`SELECT CURRENT_TIMESTAMP AS "now"`,
  );
  return clock?.now ?? new Date();
}

/**
 * O prêmio vale até o fim do dia mostrado ao cliente, no horário da loja. Por isso só
 * está vencido o que tem data anterior ao começo do dia de hoje (`dayStart`).
 */
async function rewardClock(client: LoyaltyTx | ReturnType<typeof getDb>, storeId: string) {
  const [clock] = await client.$queryRaw<Array<{ now: Date; timeZone: string | null }>>(
    Prisma.sql`SELECT CURRENT_TIMESTAMP AS "now",
      (SELECT "timeZone" FROM "stores" WHERE "id" = ${storeId}) AS "timeZone"`,
  );
  const now = clock?.now ?? new Date();
  const timeZone = clock?.timeZone ?? DEFAULT_TIME_ZONE;
  return { now, timeZone, dayStart: getStoreDayStart(now, timeZone) };
}

export async function expireAvailableLoyaltyRewards(
  client: LoyaltyTx | ReturnType<typeof getDb>,
  input: { tenantId: string; storeId: string; consumerIdentityId?: string },
) {
  const { now, timeZone, dayStart } = await rewardClock(client, input.storeId);
  const expired = await client.loyaltyReward.updateMany({
    where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      consumerIdentityId: input.consumerIdentityId,
      status: 'AVAILABLE',
      expiresAt: { lt: dayStart },
    },
    data: { status: 'EXPIRED', expiredAt: now },
  });
  return { count: expired.count, now, timeZone, dayStart };
}

function rewardSnapshot(input: {
  rewardType: LoyaltyRewardType;
  rewardValue: number | null;
  percentageBasisPoints: number | null;
  maximumDiscountValue: number | null;
  freeProductId: string | null;
  freeProductNameSnapshot: string | null;
  freeProductBaseValue: number | null;
}) {
  return {
    rewardType: input.rewardType,
    rewardValue: input.rewardType === 'FIXED_DISCOUNT' ? input.rewardValue : null,
    percentageBasisPoints:
      input.rewardType === 'PERCENT_DISCOUNT' ? input.percentageBasisPoints : null,
    maximumDiscountValue:
      input.rewardType === 'PERCENT_DISCOUNT' ? input.maximumDiscountValue : null,
    freeProductId: input.rewardType === 'FREE_PRODUCT' ? input.freeProductId : null,
    freeProductNameSnapshot:
      input.rewardType === 'FREE_PRODUCT' ? input.freeProductNameSnapshot : null,
    freeProductBaseValue: input.rewardType === 'FREE_PRODUCT' ? input.freeProductBaseValue : null,
  };
}

/** Valor médio dos itens por pedido concluído e pago, para estimar quanto o prêmio custa. */
async function averageOrderItemsValue(tenantId: string, storeId: string) {
  const db = getDb();
  const now = await databaseNow(db);
  const recent = await db.order.aggregate({
    where: {
      tenantId,
      storeId,
      status: 'DELIVERED',
      paymentStatus: 'PAID',
      createdAt: { gte: new Date(now.getTime() - AVERAGE_ORDER_DAYS * DAY_MS) },
    },
    _avg: { subtotal: true },
    _count: { _all: true },
  });
  const average = Math.round(recent._avg.subtotal ?? 0);
  return recent._count._all >= AVERAGE_ORDER_MINIMUM_COUNT && average > 0 ? average : null;
}

export async function getLoyaltyDashboard() {
  const context = await requireLoyaltyContext(Permission.VIEW_LOYALTY);
  await expireAvailableLoyaltyRewards(getDb(), {
    tenantId: context.session.tenantId,
    storeId: context.store.id,
  });
  const canEdit = context.session.tenantRole === 'OWNER';
  const [program, participating, earned, used, available, expired, value, averageOrderValue] =
    await Promise.all([
      getDb().loyaltyProgram.findFirst({
        where: { tenantId: context.session.tenantId, storeId: context.store.id },
        orderBy: [{ version: 'desc' }],
      }),
      getDb().loyaltyCycle.groupBy({
        by: ['consumerIdentityId'],
        where: { tenantId: context.session.tenantId, storeId: context.store.id },
      }),
      // Prêmio suspenso por reembolso não conta: se voltar, volta como outro prêmio.
      getDb().loyaltyReward.count({
        where: {
          tenantId: context.session.tenantId,
          storeId: context.store.id,
          status: { not: 'CANCELLED' },
        },
      }),
      getDb().loyaltyReward.count({
        where: {
          tenantId: context.session.tenantId,
          storeId: context.store.id,
          status: 'REDEEMED',
        },
      }),
      getDb().loyaltyReward.count({
        where: {
          tenantId: context.session.tenantId,
          storeId: context.store.id,
          status: 'AVAILABLE',
        },
      }),
      getDb().loyaltyReward.count({
        where: {
          tenantId: context.session.tenantId,
          storeId: context.store.id,
          status: 'EXPIRED',
        },
      }),
      getDb().orderPriceAdjustment.aggregate({
        where: {
          tenantId: context.session.tenantId,
          storeId: context.store.id,
          adjustmentType: 'LOYALTY',
          // Pedido cancelado ou reembolsado devolve o prêmio: o desconto não custou nada.
          order: { status: { not: 'CANCELLED' }, paymentStatus: { not: 'REFUNDED' } },
        },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      canEdit ? averageOrderItemsValue(context.session.tenantId, context.store.id) : null,
    ]);
  const products = context.store.entitlement?.loyaltyAdvancedRewardsEnabled
    ? await getDb().product.findMany({
        where: {
          tenantId: context.session.tenantId,
          storeId: context.store.id,
          archivedAt: null,
          isAvailable: true,
          category: { archivedAt: null, isActive: true },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, basePrice: true, isSoldOut: true },
      })
    : [];
  return {
    store: { id: context.store.id, name: context.store.name },
    program,
    products,
    advancedEnabled: Boolean(context.store.entitlement?.loyaltyAdvancedRewardsEnabled),
    canEdit,
    posEnabled: Boolean(context.store.entitlement?.posEnabled),
    tableOrdersEnabled: Boolean(context.store.entitlement?.dineInQrEnabled),
    averageOrderValue,
    metrics: {
      participating: participating.length,
      earned,
      used,
      available,
      expired,
      ordersUsing: value._count._all,
      benefitValueUsed: value._sum.amount ?? 0,
    },
  };
}

function parseProgramInput(rawInput: LoyaltyProgramInput) {
  const parsed = loyaltyProgramInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      'Revise as informações da fidelidade.',
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  return parsed.data;
}

/** Só a regra, sem os dados de registro: serve para repetir uma versão. */
function programTerms(program: LoyaltyProgram) {
  return {
    requiredOrders: program.requiredOrders,
    rewardType: program.rewardType,
    rewardValue: program.rewardValue,
    percentageBasisPoints: program.percentageBasisPoints,
    maximumDiscountValue: program.maximumDiscountValue,
    freeProductId: program.freeProductId,
    freeProductNameSnapshot: program.freeProductNameSnapshot,
    freeProductBaseValue: program.freeProductBaseValue,
    validityDays: program.validityDays,
    minimumOrderValue: program.minimumOrderValue,
    minimumEarningValue: program.minimumEarningValue,
    counterRedemptionEnabled: program.counterRedemptionEnabled,
    dineInEarningEnabled: program.dineInEarningEnabled,
  };
}

async function requireLoyaltyOwner() {
  const context = await requireLoyaltyContext(Permission.EDIT_STORE_OPERATIONS);
  if (context.session.tenantRole !== 'OWNER') {
    throw new AuthorizationError('Somente o proprietário pode alterar a fidelidade.');
  }
  return context;
}

export async function saveLoyaltyProgram(rawInput: LoyaltyProgramInput) {
  const context = await requireLoyaltyOwner();
  const input = parseProgramInput(rawInput);
  return publishLoyaltyProgram(context, () => input);
}

/**
 * Liga ou pausa a regra que já existe, sem depender do que está na tela. Pausar sempre
 * funciona, mesmo com o produto do prêmio esgotado; ligar confere a regra de novo.
 */
export async function setLoyaltyProgramActive(isActive: boolean) {
  const context = await requireLoyaltyOwner();
  return publishLoyaltyProgram(context, (latest) => {
    if (!latest) throw new ValidationError('Escolha o prêmio antes de ligar a fidelidade.');
    if (latest.isActive === isActive) return 'unchanged';
    if (!isActive) return 'pause';
    return parseProgramInput({
      requiredOrders: latest.requiredOrders,
      rewardType: latest.rewardType,
      rewardValue: latest.rewardValue,
      percentageBasisPoints: latest.percentageBasisPoints,
      maximumDiscountValue: latest.maximumDiscountValue,
      freeProductId: latest.freeProductId,
      validityDays: latest.validityDays as LoyaltyProgramInput['validityDays'],
      minimumOrderValue: latest.minimumOrderValue,
      minimumEarningValue: latest.minimumEarningValue,
      counterRedemptionEnabled: latest.counterRedemptionEnabled,
      dineInEarningEnabled: latest.dineInEarningEnabled,
      isActive: true,
    });
  });
}

type StoreContext = Awaited<ReturnType<typeof requireLoyaltyContext>>;

/** Toda mudança vira uma versão nova: as anteriores ficam como estavam. */
async function publishLoyaltyProgram(
  context: StoreContext,
  decide: (latest: LoyaltyProgram | null) => ParsedLoyaltyProgramInput | 'pause' | 'unchanged',
) {
  return getDb().$transaction(async (tx) => {
    await tx.$executeRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`loyalty-program:${context.store.id}`}, 0))`,
    );
    const latest = await tx.loyaltyProgram.findFirst({
      where: { tenantId: context.session.tenantId, storeId: context.store.id },
      orderBy: { version: 'desc' },
    });
    const decision = decide(latest);
    if (latest && decision === 'unchanged') return latest;
    const terms =
      latest && typeof decision === 'string'
        ? { ...programTerms(latest), isActive: false }
        : await resolveProgramTerms(tx, context, decision as ParsedLoyaltyProgramInput);
    await tx.loyaltyProgram.updateMany({
      where: {
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        isActive: true,
      },
      data: { isActive: false },
    });
    const program = await tx.loyaltyProgram.create({
      data: {
        ...terms,
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        version: (latest?.version ?? 0) + 1,
        createdById: context.session.userId,
      },
    });
    await tx.auditLog.create({
      data: {
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        userId: context.session.userId,
        action: 'UPDATE',
        entity: 'LoyaltyProgram',
        entityId: program.id,
        metadata: {
          version: program.version,
          requiredOrders: program.requiredOrders,
          rewardValue: program.rewardValue,
          rewardType: program.rewardType,
          percentageBasisPoints: program.percentageBasisPoints,
          maximumDiscountValue: program.maximumDiscountValue,
          freeProductId: program.freeProductId,
          freeProductNameSnapshot: program.freeProductNameSnapshot,
          freeProductBaseValue: program.freeProductBaseValue,
          validityDays: program.validityDays,
          minimumOrderValue: program.minimumOrderValue,
          minimumEarningValue: program.minimumEarningValue,
          counterRedemptionEnabled: program.counterRedemptionEnabled,
          dineInEarningEnabled: program.dineInEarningEnabled,
          isActive: program.isActive,
        },
      },
    });
    console.info(
      JSON.stringify({
        event: program.isActive ? 'loyalty_program_enabled' : 'loyalty_program_disabled',
        storeId: context.store.id,
      }),
    );
    return program;
  });
}

async function resolveProgramTerms(
  tx: LoyaltyTx,
  context: StoreContext,
  input: ParsedLoyaltyProgramInput,
) {
  const entitlement = await tx.storeEntitlement.findFirst({
    where: {
      tenantId: context.session.tenantId,
      storeId: context.store.id,
      loyaltyEnabled: true,
      consumerIdentityEnabled: true,
    },
    select: { id: true, loyaltyAdvancedRewardsEnabled: true },
  });
  if (!entitlement) throw new NotFoundError('Página');
  if (!entitlement.loyaltyAdvancedRewardsEnabled && input.rewardType !== 'FIXED_DISCOUNT') {
    throw new AuthorizationError('Este tipo de prêmio não está disponível nesta loja.');
  }
  let freeProduct: { id: string; name: string; basePrice: number } | null = null;
  if (input.rewardType === 'FREE_PRODUCT') {
    freeProduct = await tx.product.findFirst({
      where: {
        id: input.freeProductId ?? undefined,
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        archivedAt: null,
        isAvailable: true,
        isSoldOut: false,
        category: { archivedAt: null, isActive: true },
      },
      select: { id: true, name: true, basePrice: true },
    });
    if (!freeProduct) {
      throw new ValidationError('Escolha um produto disponível desta loja.', [
        { field: 'freeProductId', message: 'Escolha um produto disponível agora.' },
      ]);
    }
  }
  return {
    requiredOrders: input.requiredOrders,
    rewardType: input.rewardType,
    rewardValue: input.rewardType === 'FIXED_DISCOUNT' ? (input.rewardValue ?? null) : null,
    percentageBasisPoints:
      input.rewardType === 'PERCENT_DISCOUNT' ? (input.percentageBasisPoints ?? null) : null,
    maximumDiscountValue:
      input.rewardType === 'PERCENT_DISCOUNT' ? (input.maximumDiscountValue ?? null) : null,
    freeProductId: freeProduct?.id ?? null,
    freeProductNameSnapshot: freeProduct?.name ?? null,
    freeProductBaseValue: freeProduct?.basePrice ?? null,
    validityDays: entitlement.loyaltyAdvancedRewardsEnabled ? input.validityDays : null,
    minimumOrderValue: input.minimumOrderValue,
    minimumEarningValue: input.minimumEarningValue,
    counterRedemptionEnabled: input.counterRedemptionEnabled,
    dineInEarningEnabled: input.dineInEarningEnabled,
    isActive: input.isActive,
  };
}

async function verifiedIdentityForOrder(
  tx: LoyaltyTx,
  tenantId: string,
  storeId: string,
  orderId: string,
) {
  const order = await tx.order.findFirst({
    // Pedido de mesa pode ser servido antes de pago: só conta para a fidelidade depois de pago.
    where: { id: orderId, tenantId, storeId, status: 'DELIVERED', paymentStatus: 'PAID' },
    select: {
      id: true,
      origin: true,
      diningTableSessionId: true,
      subtotal: true,
      createdAt: true,
      deliveredAt: true,
      statusChangedAt: true,
      customer: {
        select: {
          consumerIdentity: {
            select: { id: true, emailVerifiedAt: true, phoneVerifiedAt: true },
          },
        },
      },
    },
  });
  const identity = order?.customer?.consumerIdentity;
  return order && identity && (identity.emailVerifiedAt || identity.phoneVerifiedAt)
    ? {
        ...identity,
        itemsValue: order.subtotal,
        fromTableQr: order.origin === 'DINE_IN_QR',
        visitId: order.diningTableSessionId,
        orderedAt: order.createdAt,
        completedAt: order.deliveredAt ?? order.statusChangedAt ?? new Date(),
      }
    : null;
}

type ReversalPlan = {
  outcome: LoyaltyReversalOutcome;
  cycleId?: string;
  suspendedRewardId?: string;
};

/**
 * Reembolso desfaz a compra: o prêmio usado nela volta e ela deixa de valer ponto.
 * A contribuição original fica guardada e o estorno entra como novo lançamento, uma
 * vez por pedido.
 */
async function settleLoyaltyForRefundedOrder(
  tx: LoyaltyTx,
  input: { tenantId: string; storeId: string; orderId: string },
) {
  const scope = { tenantId: input.tenantId, storeId: input.storeId };
  const pending = {
    ...scope,
    orderId: input.orderId,
    reversal: null,
    order: { paymentStatus: 'REFUNDED' as const },
  };
  // O pedido fica ligado ao prêmio só enquanto é ele que o usa: aviso repetido não
  // devolve um prêmio que já foi para outro pedido.
  const usedReward = await tx.loyaltyReward.findFirst({
    where: { ...scope, orderId: input.orderId, order: { paymentStatus: 'REFUNDED' } },
    select: { consumerIdentityId: true },
  });
  const found =
    usedReward ??
    (await tx.loyaltyContribution.findFirst({
      where: pending,
      select: { consumerIdentityId: true },
    })) ??
    (await findRefundedVisitOwner(tx, input));
  if (!found) return;
  await tx.$executeRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`loyalty:${input.storeId}:${found.consumerIdentityId}`}, 0))`,
  );
  if (usedReward) await restoreLoyaltyRewardForCancelledOrder(tx, input);
  // Relê com a trava: outro processamento do mesmo evento pode ter estornado antes.
  const select = {
    id: true,
    consumerIdentityId: true,
    cycleId: true,
    cycle: { select: { minimumEarningValue: true } },
    order: { select: { diningTableSessionId: true } },
  } as const;
  const visitId = 'visitId' in found ? found.visitId : null;
  const contribution = await tx.loyaltyContribution.findFirst({
    where: visitId
      ? {
          ...scope,
          consumerIdentityId: found.consumerIdentityId,
          reversal: null,
          order: { diningTableSessionId: visitId },
        }
      : pending,
    select,
  });
  if (!contribution) return;
  if (await visitStillEarns(tx, scope, contribution)) return;
  const plan = await planLoyaltyReversal(tx, scope, contribution);
  await tx.loyaltyContributionReversal.create({
    data: { ...scope, contributionId: contribution.id, ...plan },
  });
  console.info(
    JSON.stringify({
      event: 'loyalty_point_reversed',
      storeId: input.storeId,
      outcome: plan.outcome,
    }),
  );
}

/** Rodada reembolsada sem ponto próprio: o ponto da visita pode estar em outra rodada. */
async function findRefundedVisitOwner(
  tx: LoyaltyTx,
  input: { tenantId: string; storeId: string; orderId: string },
) {
  const order = await tx.order.findFirst({
    where: {
      id: input.orderId,
      tenantId: input.tenantId,
      storeId: input.storeId,
      paymentStatus: 'REFUNDED',
      diningTableSessionId: { not: null },
      loyaltyContribution: null,
    },
    select: {
      diningTableSessionId: true,
      customer: { select: { consumerIdentityId: true } },
    },
  });
  const consumerIdentityId = order?.customer?.consumerIdentityId;
  return consumerIdentityId && order.diningTableSessionId
    ? { consumerIdentityId, visitId: order.diningTableSessionId }
    : null;
}

/** Itens já concluídos e pagos do cliente na visita, fora os que valem ponto por conta própria. */
async function getVisitItems(
  tx: LoyaltyTx,
  scope: { tenantId: string; storeId: string },
  input: { visitId: string; consumerIdentityId: string; contributionId?: string },
) {
  const orders = await tx.order.findMany({
    where: {
      ...scope,
      diningTableSessionId: input.visitId,
      status: 'DELIVERED',
      paymentStatus: 'PAID',
      customer: { consumerIdentityId: input.consumerIdentityId },
      OR: [
        { loyaltyContribution: null },
        ...(input.contributionId ? [{ loyaltyContribution: { id: input.contributionId } }] : []),
      ],
    },
    select: { subtotal: true },
  });
  return { count: orders.length, value: orders.reduce((sum, order) => sum + order.subtotal, 0) };
}

/** Reembolsar uma rodada não tira o ponto enquanto o resto da visita ainda o garante. */
async function visitStillEarns(
  tx: LoyaltyTx,
  scope: { tenantId: string; storeId: string },
  contribution: {
    id: string;
    consumerIdentityId: string;
    cycle?: { minimumEarningValue: number };
    order?: { diningTableSessionId: string | null };
  },
) {
  const visitId = contribution.order?.diningTableSessionId;
  if (!visitId) return false;
  const rest = await getVisitItems(tx, scope, {
    visitId,
    consumerIdentityId: contribution.consumerIdentityId,
    contributionId: contribution.id,
  });
  return rest.count > 0 && rest.value >= (contribution.cycle?.minimumEarningValue ?? 0);
}

async function planLoyaltyReversal(
  tx: LoyaltyTx,
  scope: { tenantId: string; storeId: string },
  contribution: { consumerIdentityId: string; cycleId: string },
): Promise<ReversalPlan> {
  const { now, dayStart } = await rewardClock(tx, scope.storeId);
  const owner = { ...scope, consumerIdentityId: contribution.consumerIdentityId };

  // Prêmio já suspenso: o saldo do ponto está na cartela que o recebeu.
  let ownCycleId = contribution.cycleId;
  let ownReward = await tx.loyaltyReward.findFirst({ where: { ...owner, cycleId: ownCycleId } });
  while (ownReward?.status === 'CANCELLED') {
    const moved = await tx.loyaltyContributionReversal.findFirst({
      where: { ...scope, suspendedRewardId: ownReward.id },
      select: { cycleId: true },
    });
    if (!moved?.cycleId) return { outcome: 'KEPT' };
    ownCycleId = moved.cycleId;
    ownReward = await tx.loyaltyReward.findFirst({ where: { ...owner, cycleId: ownCycleId } });
  }

  // Prêmio usado não é cobrado de volta; vencido não tem o que devolver.
  const stillValid = (reward: { status: string; expiresAt: Date | null }) =>
    reward.status === 'AVAILABLE' && (!reward.expiresAt || reward.expiresAt >= dayStart);
  if (ownReward && !stillValid(ownReward)) return { outcome: 'KEPT' };

  const active = await tx.loyaltyCycle.findFirst({ where: { ...owner, status: 'ACTIVE' } });
  if (active && active.progress > 0) {
    await tx.loyaltyCycle.update({
      where: { id: active.id },
      data: { progress: { decrement: 1 } },
    });
    return { outcome: 'POINT_REMOVED', cycleId: active.id };
  }

  // Sem ponto em aberto: suspende um prêmio ganho com pedidos. O prêmio de campanha
  // de retorno não veio de pedidos e fica fora.
  const reward =
    ownReward ??
    (await tx.loyaltyReward.findFirst({
      where: {
        ...owner,
        status: 'AVAILABLE',
        OR: [{ expiresAt: null }, { expiresAt: { gte: dayStart } }],
        cycle: { contributions: { some: {} } },
      },
      orderBy: { createdAt: 'desc' },
    }));
  if (!reward) return { outcome: 'KEPT' };
  const suspended = await tx.loyaltyReward.updateMany({
    where: { id: reward.id, ...owner, status: 'AVAILABLE' },
    data: { status: 'CANCELLED', cancelledAt: now },
  });
  // Um pedido usou o prêmio neste instante: vale a regra do prêmio usado.
  if (suspended.count !== 1) return { outcome: 'KEPT' };

  // O saldo volta com a mesma promessa que o cliente tinha cumprido.
  const earned = await tx.loyaltyCycle.findUniqueOrThrow({ where: { id: reward.cycleId } });
  const balance = {
    programId: earned.programId,
    programVersion: earned.programVersion,
    requiredOrders: earned.requiredOrders,
    rewardType: earned.rewardType,
    rewardValue: earned.rewardValue,
    percentageBasisPoints: earned.percentageBasisPoints,
    maximumDiscountValue: earned.maximumDiscountValue,
    freeProductId: earned.freeProductId,
    freeProductNameSnapshot: earned.freeProductNameSnapshot,
    freeProductBaseValue: earned.freeProductBaseValue,
    validityDays: earned.validityDays,
    minimumOrderValue: earned.minimumOrderValue,
    minimumEarningValue: earned.minimumEarningValue,
    progress: earned.requiredOrders - 1,
  };
  const cycle = active
    ? await tx.loyaltyCycle.update({ where: { id: active.id }, data: balance })
    : await tx.loyaltyCycle.create({ data: { ...owner, ...balance } });
  return { outcome: 'REWARD_SUSPENDED', cycleId: cycle.id, suspendedRewardId: reward.id };
}

export async function processLoyaltyForOrder(
  tx: LoyaltyTx,
  input: { tenantId: string; storeId: string; orderId: string },
) {
  const identity = await verifiedIdentityForOrder(tx, input.tenantId, input.storeId, input.orderId);
  if (!identity) {
    // O reembolso chega pelo mesmo evento de pagamento que credita a mesa paga depois.
    await settleLoyaltyForRefundedOrder(tx, input);
    return { credited: false as const, reason: 'identity_not_verified' as const };
  }
  await tx.$executeRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`loyalty:${input.storeId}:${identity.id}`}, 0))`,
  );
  const existing = await tx.loyaltyContribution.findFirst({
    where: { tenantId: input.tenantId, storeId: input.storeId, orderId: input.orderId },
    select: { id: true },
  });
  if (existing) return { credited: false as const, reason: 'already_credited' as const };
  const entitlement = await tx.storeEntitlement.findFirst({
    where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      loyaltyEnabled: true,
      consumerIdentityEnabled: true,
    },
    select: { id: true, loyaltyAdvancedRewardsEnabled: true },
  });
  if (!entitlement) return { credited: false as const, reason: 'disabled' as const };
  // Versão ligada naquele momento: já criada e ainda não substituída nem pausada.
  const programAt = (moment: Date) =>
    tx.loyaltyProgram.findFirst({
      where: {
        tenantId: input.tenantId,
        storeId: input.storeId,
        createdAt: { lte: moment },
        OR: [{ isActive: true }, { updatedAt: { gte: moment } }],
      },
      orderBy: { version: 'desc' },
    });
  const program = await programAt(identity.completedAt);
  if (!program) return { credited: false as const, reason: 'inactive' as const };
  // Quem comprou com a Fidelidade desligada não ganha ponto por concluir depois. Basta
  // haver uma versão ligada: trocar a regra no meio do caminho não tira o ponto.
  if (!(await programAt(identity.orderedAt))) {
    return { credited: false as const, reason: 'ordered_while_inactive' as const };
  }
  // Benefício avançado (desconto % ou brinde) fora do plano: não acumula para
  // um prêmio que a loja não pode mais oferecer.
  if (program.rewardType !== 'FIXED_DISCOUNT' && !entitlement.loyaltyAdvancedRewardsEnabled) {
    return { credited: false as const, reason: 'disabled' as const };
  }
  // Na mesa, cada visita vale um pedido: as rodadas somam e só uma leva o ponto. Pedido de
  // mesa lançado pela equipe segue contando um a um enquanto a loja não liga a opção.
  let itemsValue = identity.itemsValue;
  if (identity.visitId) {
    const scope = { tenantId: input.tenantId, storeId: input.storeId };
    const perVisit = program.dineInEarningEnabled || identity.fromTableQr;
    const credited = await tx.loyaltyContribution.findFirst({
      where: {
        ...scope,
        consumerIdentityId: identity.id,
        reversal: null,
        order: {
          diningTableSessionId: identity.visitId,
          ...(perVisit ? {} : { origin: 'DINE_IN_QR' }),
        },
      },
      select: { id: true },
    });
    if (credited) return { credited: false as const, reason: 'visit_already_credited' as const };
    if (perVisit) {
      const visit = await getVisitItems(tx, scope, {
        visitId: identity.visitId,
        consumerIdentityId: identity.id,
      });
      itemsValue = visit.value;
    }
  }
  let cycle = await tx.loyaltyCycle.findFirst({
    where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      consumerIdentityId: identity.id,
      status: 'ACTIVE',
    },
    orderBy: { startedAt: 'asc' },
  });
  // Vale a regra da cartela aberta; a nova só entra na próxima. O valor é o dos itens,
  // sem entrega e antes de descontos: usar um prêmio não tira o ponto do pedido.
  if (itemsValue < (cycle ?? program).minimumEarningValue) {
    return { credited: false as const, reason: 'below_minimum' as const };
  }
  if (!cycle) {
    cycle = await tx.loyaltyCycle.create({
      data: {
        tenantId: input.tenantId,
        storeId: input.storeId,
        consumerIdentityId: identity.id,
        programId: program.id,
        programVersion: program.version,
        requiredOrders: program.requiredOrders,
        ...rewardSnapshot(program),
        validityDays: program.validityDays,
        minimumOrderValue: program.minimumOrderValue,
        minimumEarningValue: program.minimumEarningValue,
      },
    });
  }
  await tx.loyaltyContribution.create({
    data: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      consumerIdentityId: identity.id,
      cycleId: cycle.id,
      orderId: input.orderId,
    },
  });
  const nextProgress = cycle.progress + 1;
  if (nextProgress < cycle.requiredOrders) {
    await tx.loyaltyCycle.update({ where: { id: cycle.id }, data: { progress: nextProgress } });
    return { credited: true as const, rewardCreated: false as const, progress: nextProgress };
  }
  const completedAt = new Date();
  await tx.loyaltyCycle.update({
    where: { id: cycle.id },
    data: { progress: cycle.requiredOrders, status: 'COMPLETED', completedAt },
  });
  const reward = await tx.loyaltyReward.create({
    data: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      consumerIdentityId: identity.id,
      cycleId: cycle.id,
      rewardType: cycle.rewardType,
      value: cycle.rewardType === 'FIXED_DISCOUNT' ? cycle.rewardValue : null,
      percentageBasisPoints: cycle.percentageBasisPoints,
      maximumDiscountValue: cycle.maximumDiscountValue,
      freeProductId: cycle.freeProductId,
      freeProductNameSnapshot: cycle.freeProductNameSnapshot,
      freeProductBaseValue: cycle.freeProductBaseValue,
      minimumOrderValue: cycle.minimumOrderValue,
      expiresAt: cycle.validityDays
        ? new Date(completedAt.getTime() + cycle.validityDays * DAY_MS)
        : null,
    },
  });
  await createLoyaltyNotificationEvent(tx, {
    tenantId: input.tenantId,
    storeId: input.storeId,
    consumerIdentityId: identity.id,
    rewardId: reward.id,
    eventType: 'LOYALTY_REWARD_EARNED',
    occurredAt: completedAt,
    expiresAt: reward.expiresAt,
  });
  console.info(JSON.stringify({ event: 'loyalty_cycle_completed', storeId: input.storeId }));
  console.info(JSON.stringify({ event: 'loyalty_reward_created', storeId: input.storeId }));
  return { credited: true as const, rewardCreated: true as const, rewardId: reward.id };
}

export async function queueExpiringLoyaltyNotifications(
  client: LoyaltyTx | ReturnType<typeof getDb>,
  input: { daysBeforeExpiry?: number; batchSize?: number } = {},
) {
  const now = await databaseNow(client);
  const zones = await client.store.findMany({
    where: { loyaltyRewards: { some: { status: 'AVAILABLE', expiresAt: { lte: now } } } },
    distinct: ['timeZone'],
    select: { timeZone: true },
  });
  for (const { timeZone } of zones) {
    await client.loyaltyReward.updateMany({
      where: {
        status: 'AVAILABLE',
        expiresAt: { lt: getStoreDayStart(now, timeZone) },
        store: { timeZone },
      },
      data: { status: 'EXPIRED', expiredAt: now },
    });
  }
  const daysBeforeExpiry = input.daysBeforeExpiry ?? 3;
  const until = new Date(now.getTime() + daysBeforeExpiry * DAY_MS);
  const rewards = await client.loyaltyReward.findMany({
    where: {
      status: 'AVAILABLE',
      expiresAt: { lte: until },
      // Recompensas emitidas valem mesmo com a Fidelidade fora do plano.
      store: { entitlement: { consumerIdentityEnabled: true } },
    },
    orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
    take: Math.min(1_000, Math.max(1, input.batchSize ?? 500)),
    select: {
      id: true,
      tenantId: true,
      storeId: true,
      consumerIdentityId: true,
      expiresAt: true,
      consumerIdentity: {
        select: {
          communicationPreferences: {
            select: { storeId: true, benefitExpiringEnabled: true },
          },
        },
      },
    },
  });
  const eligibleRewards = rewards.filter((reward) => {
    const preference = reward.consumerIdentity.communicationPreferences.find(
      (candidate) => candidate.storeId === reward.storeId,
    );
    return preference?.benefitExpiringEnabled !== false;
  });
  if (eligibleRewards.length === 0) return { queued: 0, now };
  const result = await client.operationalOutboxEvent.createMany({
    data: eligibleRewards.map((reward) => ({
      tenantId: reward.tenantId,
      storeId: reward.storeId,
      aggregateType: 'LOYALTY_REWARD',
      aggregateId: reward.id,
      eventType: 'LOYALTY_REWARD_EXPIRING' as const,
      aggregateVersion: 1,
      schemaVersion: 1,
      occurredAt: now,
      payload: {
        consumerIdentityId: reward.consumerIdentityId,
        rewardId: reward.id,
        occurredAt: now.toISOString(),
        expiresAt: reward.expiresAt?.toISOString() ?? null,
      },
    })),
    skipDuplicates: true,
  });
  return { queued: result.count, now };
}

export async function processClaimedDeliveredOrders(
  tx: LoyaltyTx,
  input: { tenantId: string; storeId: string; customerId: string },
) {
  const orders = await tx.order.findMany({
    where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      customerId: input.customerId,
      status: 'DELIVERED',
      loyaltyContribution: null,
    },
    orderBy: [{ deliveredAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
  for (const order of orders) {
    await processLoyaltyForOrder(tx, { ...input, orderId: order.id });
  }
}

/**
 * Pedido cancelado ou reembolsado devolve o prêmio que usou. Se o prazo acabou no meio
 * do caminho, ele volta com alguns dias a mais. A exceção é o pagamento online que nunca
 * foi feito: ali a loja não desfez nada, e o prazo extra poderia ser renovado sem fim.
 */
export async function restoreLoyaltyRewardForCancelledOrder(
  tx: LoyaltyTx,
  input: { tenantId: string; storeId: string; orderId: string },
) {
  const { now, dayStart } = await rewardClock(tx, input.storeId);
  const expired = await tx.loyaltyReward.updateMany({
    where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      orderId: input.orderId,
      status: { in: ['RESERVED', 'REDEEMED'] },
      expiresAt: { lt: dayStart },
      order: { payment: { is: { provider: { not: null }, paidAt: null } } },
    },
    data: {
      status: 'EXPIRED',
      expiredAt: now,
      orderId: null,
      reservedAt: null,
      redeemedAt: null,
      cancelledAt: null,
    },
  });
  const extended = await tx.loyaltyReward.updateMany({
    where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      orderId: input.orderId,
      status: { in: ['RESERVED', 'REDEEMED'] },
      expiresAt: { lt: dayStart },
    },
    data: {
      status: 'AVAILABLE',
      expiresAt: new Date(now.getTime() + RETURNED_REWARD_GRACE_DAYS * DAY_MS),
      expiredAt: null,
      orderId: null,
      reservedAt: null,
      redeemedAt: null,
      cancelledAt: null,
    },
  });
  const restored = await tx.loyaltyReward.updateMany({
    where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      orderId: input.orderId,
      status: { in: ['RESERVED', 'REDEEMED'] },
      OR: [{ expiresAt: null }, { expiresAt: { gte: dayStart } }],
    },
    data: {
      status: 'AVAILABLE',
      expiredAt: null,
      orderId: null,
      reservedAt: null,
      redeemedAt: null,
      cancelledAt: null,
    },
  });
  const returned = restored.count + extended.count + expired.count;
  if (returned > 0) {
    console.info(JSON.stringify({ event: 'loyalty_reward_restored', storeId: input.storeId }));
  }
  return returned;
}

type PrizeProductFields = Pick<
  AuthorizedLoyaltyReward,
  'rewardType' | 'value' | 'freeProductId' | 'freeProductNameSnapshot' | 'freeProductBaseValue'
>;

/**
 * Confere o produto de cada prêmio. Se ele saiu do cardápio, o prêmio passa a valer como
 * desconto do valor guardado nele, que já era o máximo que o cliente receberia. O registro
 * do prêmio não muda: se o produto voltar antes do uso, o prêmio volta a ser o produto.
 */
async function withCurrentPrizeProduct<T extends PrizeProductFields>(
  client: LoyaltyTx | ReturnType<typeof getDb>,
  scope: { tenantId: string; storeId: string },
  rewards: T[],
) {
  const productIds = rewards.flatMap((reward) =>
    reward.freeProductId ? [reward.freeProductId] : [],
  );
  const products = productIds.length
    ? await client.product.findMany({
        where: { id: { in: productIds }, tenantId: scope.tenantId, storeId: scope.storeId },
        select: {
          id: true,
          isAvailable: true,
          isSoldOut: true,
          archivedAt: true,
          category: { select: { isActive: true, archivedAt: true } },
        },
      })
    : [];
  const productById = new Map(products.map((product) => [product.id, product]));
  return rewards.map((reward) => {
    if (reward.rewardType !== 'FREE_PRODUCT') {
      return { ...reward, freeProductState: undefined, replacedProductName: null };
    }
    const product = reward.freeProductId ? productById.get(reward.freeProductId) : null;
    if (!product || product.archivedAt || product.category.archivedAt) {
      if (!reward.freeProductBaseValue) {
        return { ...reward, freeProductState: 'ARCHIVED' as const, replacedProductName: null };
      }
      return {
        ...reward,
        rewardType: 'FIXED_DISCOUNT' as const,
        value: reward.freeProductBaseValue,
        freeProductId: null,
        freeProductState: undefined,
        replacedProductName: reward.freeProductNameSnapshot ?? 'um produto',
      };
    }
    const freeProductState =
      product.isSoldOut || !product.isAvailable || !product.category.isActive
        ? ('SOLD_OUT' as const)
        : ('AVAILABLE' as const);
    return { ...reward, freeProductState, replacedProductName: null };
  });
}

export async function getCheckoutLoyaltyRewards(
  tx: LoyaltyTx,
  input: { tenantId: string; storeId: string; consumerIdentityId: string },
): Promise<AuthorizedLoyaltyReward[]> {
  // Recompensa já emitida vale até ser usada ou vencer, mesmo com a
  // Fidelidade fora do plano; só a Conta do cliente é necessária.
  const entitlement = await tx.storeEntitlement.findFirst({
    where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      consumerIdentityEnabled: true,
    },
    select: { id: true },
  });
  if (!entitlement) return [];
  const { timeZone, dayStart } = await expireAvailableLoyaltyRewards(tx, input);
  const rewards = await tx.loyaltyReward.findMany({
    where: {
      ...input,
      status: 'AVAILABLE',
      OR: [{ expiresAt: null }, { expiresAt: { gte: dayStart } }],
    },
    orderBy: [{ expiresAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      rewardType: true,
      value: true,
      percentageBasisPoints: true,
      maximumDiscountValue: true,
      freeProductId: true,
      freeProductNameSnapshot: true,
      freeProductBaseValue: true,
      minimumOrderValue: true,
      expiresAt: true,
      createdAt: true,
    },
  });
  const currentRewards = await withCurrentPrizeProduct(tx, input, rewards);
  return currentRewards.map((reward) => {
    // A sacola compara com a hora atual, então recebe o fim do dia do vencimento.
    const expiresAt = reward.expiresAt
      ? new Date(
          getStoreDayRangeUtc(
            getStoreLocalDate(reward.expiresAt, timeZone),
            timeZone,
          ).end.getTime() - 1,
        )
      : null;
    return { ...reward, expiresAt };
  });
}

export async function getConsumerLoyaltyState(input: {
  tenantId: string;
  storeId: string;
  consumerIdentityId?: string | null;
}) {
  const db = getDb();
  const entitlement = await db.storeEntitlement.findFirst({
    where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      consumerIdentityEnabled: true,
    },
    select: {
      id: true,
      loyaltyEnabled: true,
      loyaltyAdvancedRewardsEnabled: true,
      dineInQrEnabled: true,
    },
  });
  if (!entitlement) return null;
  // Fidelidade fora do plano: sem programa nem progresso, só as recompensas
  // já emitidas (que valem até vencer).
  if (!entitlement.loyaltyEnabled && !input.consumerIdentityId) return null;
  if (input.consumerIdentityId) {
    await expireAvailableLoyaltyRewards(db, {
      tenantId: input.tenantId,
      storeId: input.storeId,
      consumerIdentityId: input.consumerIdentityId,
    });
  }
  const activeProgram = entitlement.loyaltyEnabled
    ? await db.loyaltyProgram.findFirst({
        where: {
          tenantId: input.tenantId,
          storeId: input.storeId,
          isActive: true,
        },
        orderBy: { version: 'desc' },
      })
    : null;
  if (!input.consumerIdentityId) {
    return activeProgram
      ? {
          program: activeProgram,
          programActive: true,
          paused: false,
          tableOrdersEnabled: entitlement.dineInQrEnabled,
          tableOrdersCount: activeProgram.dineInEarningEnabled,
          advancedEnabled: entitlement.loyaltyAdvancedRewardsEnabled,
          cycle: null,
          rewardOnHold: false,
          rewards: [],
        }
      : null;
  }
  const [cycle, rewards] = await Promise.all([
    db.loyaltyCycle.findFirst({
      where: {
        tenantId: input.tenantId,
        storeId: input.storeId,
        consumerIdentityId: input.consumerIdentityId,
        status: 'ACTIVE',
      },
      orderBy: { startedAt: 'asc' },
      include: {
        reversals: { where: { outcome: 'REWARD_SUSPENDED' }, take: 1, select: { id: true } },
      },
    }),
    db.loyaltyReward.findMany({
      where: {
        tenantId: input.tenantId,
        storeId: input.storeId,
        consumerIdentityId: input.consumerIdentityId,
        status: 'AVAILABLE',
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        rewardType: true,
        value: true,
        percentageBasisPoints: true,
        maximumDiscountValue: true,
        freeProductId: true,
        freeProductNameSnapshot: true,
        freeProductBaseValue: true,
        minimumOrderValue: true,
        expiresAt: true,
        createdAt: true,
      },
    }),
  ]);
  // Pausada pela loja, e não fora do plano: o que o cliente juntou continua à vista.
  const paused = entitlement.loyaltyEnabled && !activeProgram;
  const savedCycle = paused && cycle && cycle.progress > 0 ? cycle : null;
  if (!activeProgram && !savedCycle && rewards.length === 0) return null;
  const program =
    activeProgram ??
    (await db.loyaltyProgram.findFirst({
      where: { tenantId: input.tenantId, storeId: input.storeId },
      orderBy: { version: 'desc' },
    }));
  if (!program) return null;
  return {
    program,
    programActive: Boolean(activeProgram),
    paused,
    tableOrdersEnabled: entitlement.dineInQrEnabled,
    tableOrdersCount: Boolean(activeProgram?.dineInEarningEnabled),
    advancedEnabled: entitlement.loyaltyAdvancedRewardsEnabled,
    cycle: activeProgram ? cycle : savedCycle,
    /** Um reembolso suspendeu o prêmio e o saldo dele está nesta cartela. */
    rewardOnHold: Boolean(activeProgram && cycle?.reversals.length),
    rewards: await withCurrentPrizeProduct(db, input, rewards),
  };
}

export async function getConsumerLoyaltySummaryState(input: {
  tenantId: string;
  storeId: string;
  consumerIdentityId?: string | null;
}) {
  const db = getDb();
  const entitlement = await db.storeEntitlement.findFirst({
    where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      consumerIdentityEnabled: true,
    },
    select: { id: true, loyaltyEnabled: true },
  });
  if (!entitlement) return null;
  if (!entitlement.loyaltyEnabled && !input.consumerIdentityId) return null;
  if (input.consumerIdentityId) {
    await expireAvailableLoyaltyRewards(db, {
      tenantId: input.tenantId,
      storeId: input.storeId,
      consumerIdentityId: input.consumerIdentityId,
    });
  }
  const [program, cycle, availableRewards, nearestReward] = await Promise.all([
    !entitlement.loyaltyEnabled
      ? null
      : db.loyaltyProgram.findFirst({
          where: { tenantId: input.tenantId, storeId: input.storeId, isActive: true },
          orderBy: { version: 'desc' },
          select: {
            requiredOrders: true,
            rewardType: true,
            rewardValue: true,
            percentageBasisPoints: true,
            maximumDiscountValue: true,
            freeProductNameSnapshot: true,
            minimumEarningValue: true,
          },
        }),
    !entitlement.loyaltyEnabled
      ? null
      : input.consumerIdentityId
        ? db.loyaltyCycle.findFirst({
            where: {
              tenantId: input.tenantId,
              storeId: input.storeId,
              consumerIdentityId: input.consumerIdentityId,
              status: 'ACTIVE',
            },
            orderBy: { startedAt: 'asc' },
            select: {
              progress: true,
              requiredOrders: true,
              rewardType: true,
              rewardValue: true,
              percentageBasisPoints: true,
              maximumDiscountValue: true,
              freeProductNameSnapshot: true,
              minimumEarningValue: true,
            },
          })
        : null,
    input.consumerIdentityId
      ? db.loyaltyReward.count({
          where: {
            tenantId: input.tenantId,
            storeId: input.storeId,
            consumerIdentityId: input.consumerIdentityId,
            status: 'AVAILABLE',
          },
        })
      : 0,
    input.consumerIdentityId
      ? db.loyaltyReward.findFirst({
          where: {
            tenantId: input.tenantId,
            storeId: input.storeId,
            consumerIdentityId: input.consumerIdentityId,
            status: 'AVAILABLE',
            expiresAt: { not: null },
          },
          orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
          select: { expiresAt: true },
        })
      : null,
  ]);
  const paused = entitlement.loyaltyEnabled && !program;
  const visibleCycle = paused && !cycle?.progress ? null : cycle;
  if (!program && !visibleCycle && availableRewards === 0) return null;
  return {
    program,
    paused,
    cycle: visibleCycle,
    availableRewards,
    nearestExpiry: nearestReward?.expiresAt ?? null,
  };
}

export async function getCustomerLoyaltySummary(input: {
  tenantId: string;
  storeId: string;
  consumerIdentityId?: string | null;
}) {
  if (!input.consumerIdentityId) return null;
  const consumerIdentityId = input.consumerIdentityId;
  await expireAvailableLoyaltyRewards(getDb(), {
    tenantId: input.tenantId,
    storeId: input.storeId,
    consumerIdentityId,
  });
  const [cycle, availableRewards, usedRewards] = await Promise.all([
    getDb().loyaltyCycle.findFirst({
      where: {
        tenantId: input.tenantId,
        storeId: input.storeId,
        consumerIdentityId,
        status: 'ACTIVE',
      },
      orderBy: { startedAt: 'asc' },
      select: { progress: true, requiredOrders: true },
    }),
    getDb().loyaltyReward.count({
      where: {
        tenantId: input.tenantId,
        storeId: input.storeId,
        consumerIdentityId,
        status: 'AVAILABLE',
      },
    }),
    getDb().loyaltyReward.count({
      where: {
        tenantId: input.tenantId,
        storeId: input.storeId,
        consumerIdentityId,
        status: 'REDEEMED',
      },
    }),
  ]);
  return { cycle, availableRewards, usedRewards };
}
