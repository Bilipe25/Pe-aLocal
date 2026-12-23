import 'server-only';

import { Prisma } from '@prisma/client';

import { getDb } from '@/server/database/client';
import { NotFoundError } from '@/server/errors';
import { requireConsumerForStore } from '@/server/services/consumer-auth.service';
import {
  customerOrderSummarySelect,
  toCustomerOrderSummaries,
} from '@/server/services/customer-order-tracking.service';

const TERMINAL_STATUSES = ['DELIVERED', 'CANCELLED'] as const;
const orderSelect = {
  ...customerOrderSummarySelect,
  id: true,
  publicTokenExpiresAt: true,
} satisfies Prisma.OrderSelect;

export async function listConsumerOrders(input: {
  storeSlug: string;
  sessionToken?: string | null;
  page: number;
}) {
  const { scope, consumer } = await requireConsumerForStore(input);
  if (!consumer.customer) {
    return { linked: false, customerName: null, active: [], previous: [], hasMore: false };
  }
  const where = {
    tenantId: scope.tenantId,
    storeId: scope.id,
    customerId: consumer.customer.id,
  };
  const [active, previous] = await Promise.all([
    getDb().order.findMany({
      where: { ...where, status: { notIn: [...TERMINAL_STATUSES] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20,
      select: orderSelect,
    }),
    getDb().order.findMany({
      where: { ...where, status: { in: [...TERMINAL_STATUSES] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (input.page - 1) * 20,
      take: 21,
      select: orderSelect,
    }),
  ]);
  const now = new Date();
  // O link de acompanhamento vale 30 dias; depois disso o cartão não abre.
  const summarize = async (orders: typeof active) => {
    const summaries = await toCustomerOrderSummaries(orders, now);
    return orders.map((order, index) => ({
      ...summaries[index]!,
      id: order.id,
      trackingToken: order.publicTokenExpiresAt > now ? order.publicToken : null,
    }));
  };
  const [activeOrders, previousOrders] = await Promise.all([
    summarize(active),
    summarize(previous.slice(0, 20)),
  ]);
  return {
    linked: true,
    customerName: consumer.customer.name,
    active: activeOrders,
    previous: previousOrders,
    hasMore: previous.length > 20,
  };
}

export async function getConsumerOrderDetail(input: {
  storeSlug: string;
  sessionToken?: string | null;
  orderId: string;
}) {
  const { scope, consumer } = await requireConsumerForStore(input);
  if (!consumer.customer) throw new NotFoundError('Pedido');
  const order = await getDb().order.findFirst({
    where: {
      id: input.orderId,
      tenantId: scope.tenantId,
      storeId: scope.id,
      customerId: consumer.customer.id,
    },
    select: {
      ...orderSelect,
      deliveryAddress: true,
      notes: true,
      items: {
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          productName: true,
          quantity: true,
          unitPrice: true,
          itemTotal: true,
          options: { select: { id: true, optionName: true, optionPrice: true } },
        },
      },
    },
  });
  if (!order) throw new NotFoundError('Pedido');
  return order;
}

/**
 * "Excluir minha conta": a conta é global (vale em todas as lojas), então
 * apaga e-mail/telefone, sessões, favoritos e preferências e desliga as fichas
 * de todas as empresas. Pedidos continuam com cada loja (caixa e relatórios).
 * O registro da conta fica só como um id sem dados pessoais, porque a
 * fidelidade já usada aponta para ele.
 */
export async function deleteConsumerAccount(input: {
  storeSlug: string;
  sessionToken?: string | null;
}) {
  const { consumer } = await requireConsumerForStore(input);
  const identityId = consumer.identityId;
  const now = new Date();
  await getDb().$transaction(async (tx) => {
    await tx.$executeRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`consumer-email-change:${identityId}`}, 0))`,
    );
    await tx.customer.updateMany({
      where: { consumerIdentityId: identityId },
      data: {
        consumerIdentityId: null,
        consumerIdentityLinkedAt: null,
        consumerIdentityLinkProof: null,
      },
    });
    await tx.consumerFavorite.deleteMany({ where: { consumerIdentityId: identityId } });
    await tx.consumerCommunicationPreference.deleteMany({
      where: { consumerIdentityId: identityId },
    });
    await tx.consumerEmailChangeRequest.updateMany({
      where: { consumerIdentityId: identityId, status: { in: ['PENDING', 'CURRENT_VERIFIED'] } },
      data: { status: 'CANCELLED' },
    });
    await tx.consumerVerificationChallenge.updateMany({
      where: { consumerIdentityId: identityId, status: 'PENDING' },
      data: { status: 'FAILED' },
    });
    await tx.consumerSession.updateMany({
      where: { consumerIdentityId: identityId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.consumerIdentity.update({
      where: { id: identityId },
      data: {
        emailNormalized: null,
        emailVerifiedAt: null,
        phoneNormalized: null,
        phoneVerifiedAt: null,
      },
    });
  });
  return { success: true };
}
