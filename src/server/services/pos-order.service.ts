import 'server-only';

import { Prisma } from '@prisma/client';

import { isBlockedByStock, isOptionOutToday } from '@/domain/catalog/option-stock';
import { storeAssetUrl } from '@/features/assets/urls';
import { normalizePhone } from '@/lib/brazil';
import { buildOrderCompositionSignature } from '@/server/services/consumer-repurchase.service';
import type { PosOrderInput, PosQuoteInput } from '@/schemas/pos';
import { getDb } from '@/server/database/client';
import { getStaffCustomerProfiles } from '@/server/services/customer-block.service';
import { AuthorizationError, BusinessRuleError, CheckoutError } from '@/server/errors';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { createOrder } from '@/server/repositories/order.repository';
import { getPublicDeliveryZones, getPublicOffers } from '@/server/queries/public-store';
import {
  calculateCheckoutQuote,
  applyAuthorizedPosManualDiscount,
  toPublicCheckoutQuote,
  type ResolvedSavedCheckoutAddress,
} from '@/server/services/checkout-quote.service';
import { getEffectiveStoreAvailabilityForTenant } from '@/server/services/store-availability.service';
import { requirePosContext, type PosContext } from '@/server/services/pos-context.service';
import { rebuildPosOrderInputFromDraft } from '@/server/services/pos-draft.service';
import {
  attachPosLoyaltyBenefits,
  getPosLoyaltyRewards,
  isCounterRedemptionEnabled,
} from '@/server/services/pos-loyalty.service';
import { getPosOperationalOverview } from '@/server/services/pos-operations.service';
import { isDayClosingEnabled } from '@/server/services/store-day.service';

async function resolveQuoteAddress(context: PosContext, input: PosQuoteInput) {
  const addressId = input.deliveryAddress?.customerAddressId;
  if (!addressId) return null;
  if (!input.customerId) {
    throw new CheckoutError(
      'CART_INVALID',
      'Selecione o cliente vinculado ao endereço salvo.',
      422,
    );
  }
  const address = await getDb().customerAddress.findFirst({
    where: {
      id: addressId,
      tenantId: context.session.tenantId,
      ...(input.customerId ? { customerId: input.customerId } : {}),
    },
    select: {
      id: true,
      addressFingerprint: true,
      updatedAt: true,
      street: true,
      number: true,
      complement: true,
      neighborhood: true,
      city: true,
      state: true,
      zipCode: true,
      reference: true,
      storeUses: {
        where: { storeId: context.store.id },
        take: 1,
        select: { deliveryZoneId: true },
      },
    },
  });
  if (!address) throw new CheckoutError('CART_INVALID', 'O endereço selecionado não existe.', 422);
  return {
    id: address.id,
    addressFingerprint: address.addressFingerprint,
    updatedAt: address.updatedAt,
    street: address.street,
    number: address.number,
    complement: address.complement,
    neighborhood: address.neighborhood,
    city: address.city,
    state: address.state,
    zipCode: address.zipCode,
    reference: address.reference,
    mappedDeliveryZoneId:
      address.storeUses[0]?.deliveryZoneId ?? input.deliveryAddress?.deliveryZoneId ?? null,
  } satisfies ResolvedSavedCheckoutAddress;
}

async function resolveQuoteTable(context: PosContext, input: PosQuoteInput) {
  if (input.modality !== 'DINE_IN' || !input.diningTableId) return null;
  if (!context.store.entitlement?.dineInQrEnabled) {
    throw new BusinessRuleError('Para vender em mesa, o Salão precisa estar ligado.');
  }
  const table = await getDb().storeDiningTable.findFirst({
    where: {
      id: input.diningTableId,
      tenantId: context.session.tenantId,
      storeId: context.store.id,
    },
    select: { id: true, tenantId: true, storeId: true, label: true, version: true, isActive: true },
  });
  if (!table?.isActive) throw new BusinessRuleError('A mesa selecionada não está ativa.');
  return table;
}

async function resolveQuoteLoyalty(context: PosContext, input: PosQuoteInput) {
  const customerId = input.customerId;
  if (!customerId || input.modality === 'DINE_IN') return null;
  if (!hasTenantPermission(context.session, Permission.VIEW_CUSTOMER_CONTACT)) return null;
  const scope = { tenantId: context.session.tenantId, storeId: context.store.id };
  if (!(await isCounterRedemptionEnabled(getDb(), scope))) return null;
  return getDb().$transaction((tx) => getPosLoyaltyRewards(tx, { ...scope, customerId }));
}

export async function calculatePosQuote(input: PosQuoteInput) {
  const context = await requirePosContext();
  if (
    input.manualDiscount &&
    !hasTenantPermission(context.session, Permission.APPLY_POS_MANUAL_DISCOUNT)
  ) {
    throw new AuthorizationError('Seu perfil não pode aplicar desconto manual.');
  }
  const [savedAddress, diningTable, availability] = await Promise.all([
    resolveQuoteAddress(context, input),
    resolveQuoteTable(context, input),
    getEffectiveStoreAvailabilityForTenant(context.session.tenantId, context.store.id),
  ]);
  const quoteInput =
    input.modality === 'DINE_IN'
      ? { modality: 'DINE_IN' as const, items: input.items, couponCode: input.couponCode }
      : {
          modality: input.modality,
          items: input.items,
          couponCode: input.couponCode,
          deliveryZoneId: input.deliveryAddress?.deliveryZoneId,
          deliveryPostalCode: input.deliveryAddress?.postalCode,
          deliveryAddress: input.deliveryAddress
            ? {
                postalCode: input.deliveryAddress.postalCode,
                street: input.deliveryAddress.street,
                number: input.deliveryAddress.number,
                complement: input.deliveryAddress.complement,
                reference: input.deliveryAddress.reference,
              }
            : undefined,
        };
  const baseQuote = await calculateCheckoutQuote(context.store.slug, quoteInput, {
    channel: 'POS',
    savedAddress,
    diningTable,
  });
  if (!baseQuote) throw new BusinessRuleError('A loja ativa não está disponível.');
  const manualQuote = applyAuthorizedPosManualDiscount(baseQuote, input.manualDiscount);
  const loyalty = await resolveQuoteLoyalty(context, input);
  const quote = loyalty
    ? attachPosLoyaltyBenefits(manualQuote, loyalty.rewards, input.loyaltyRewardId)
    : manualQuote;
  return {
    quote: toPublicCheckoutQuote(quote),
    availabilityWarning:
      availability.state === 'CLOSED_BY_SCHEDULE' || availability.state === 'MANUALLY_CLOSED'
        ? availability.reason
        : null,
  };
}

export async function createPosOrder(input: PosOrderInput) {
  const context = await requirePosContext();
  const orderInput = await rebuildPosOrderInputFromDraft(context, input);
  if (
    orderInput.manualDiscount &&
    !hasTenantPermission(context.session, Permission.APPLY_POS_MANUAL_DISCOUNT)
  ) {
    throw new AuthorizationError('Seu perfil não pode aplicar desconto manual.');
  }
  if (
    orderInput.loyaltyRewardId &&
    !hasTenantPermission(context.session, Permission.VIEW_CUSTOMER_CONTACT)
  ) {
    throw new AuthorizationError('Seu perfil não pode usar o prêmio de um cliente.');
  }
  if (
    orderInput.modality === 'DINE_IN' &&
    (!context.store.entitlement?.dineInQrEnabled ||
      !hasTenantPermission(context.session, Permission.OPERATE_DINING_ROOM))
  ) {
    throw new AuthorizationError('Seu perfil não pode criar pedidos para mesas.');
  }
  if (
    orderInput.paidNow &&
    !hasTenantPermission(context.session, Permission.CONFIRM_MANUAL_PAYMENT)
  ) {
    throw new AuthorizationError('Seu perfil não pode confirmar pagamentos manuais.');
  }
  if (
    orderInput.modality === 'DELIVERY' &&
    orderInput.paidNow &&
    orderInput.paymentMethod !== 'PIX'
  ) {
    throw new BusinessRuleError('Na entrega, só o Pix pode ser marcado como pago agora.');
  }

  console.info('[POS_ORDER_CREATE_STARTED]', {
    storeId: context.store.id,
    userId: context.session.userId,
    modality: orderInput.modality,
    itemCount: orderInput.items.length,
  });
  try {
    const result = await createOrder({
      input: orderInput,
      pos: {
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        userId: context.session.userId,
        userName: context.session.name,
        canConfirmPayment: hasTenantPermission(context.session, Permission.CONFIRM_MANUAL_PAYMENT),
        canRefundPayment: false,
      },
    });
    console.info('[POS_ORDER_CREATED]', {
      storeId: context.store.id,
      orderId: result.id,
      orderNumber: result.orderNumber,
      created: result.created,
    });
    return result;
  } catch (error) {
    console.error('[POS_ORDER_CREATE_FAILED]', {
      storeId: context.store.id,
      userId: context.session.userId,
      error: error instanceof Error ? error.name : 'unknown',
    });
    throw error;
  }
}

/** Escapa `%`, `_` e `\\` para LIKE: o termo digitado é literal. */
function escapeLikeTerm(term: string) {
  return term.replace(/[\\%_]/gu, (char) => `\\${char}`);
}

/**
 * Busca de clientes do PDV. Primeiro filtra os clientes da loja que batem com
 * o nome ou telefone (no máximo 20); só então agrega pedidos e o produto
 * favorito desses poucos, sem varrer todos os pedidos da loja a cada tecla.
 */
export function buildPosCustomerSearchSql(input: {
  tenantId: string;
  storeId: string;
  term: string;
  phoneNormalized: string;
}) {
  const namePrefix = `${escapeLikeTerm(input.term.toLowerCase())}%`;
  const wordPrefix = `% ${escapeLikeTerm(input.term.toLowerCase())}%`;
  const phonePrefix = `${escapeLikeTerm(input.phoneNormalized)}%`;
  const delivered = Prisma.sql`order_row.status = 'DELIVERED'::"OrderStatus" AND order_row."paymentStatus" = 'PAID'::"PaymentStatus"`;
  return Prisma.sql`
    WITH matched AS (
      SELECT customer.id, customer.name, customer.phone
      FROM customers customer
      WHERE customer."tenantId" = ${input.tenantId}
        AND (
          lower(customer.name) LIKE ${namePrefix} ESCAPE '\\'
          OR lower(customer.name) LIKE ${wordPrefix} ESCAPE '\\'
          OR (${input.phoneNormalized !== ''} AND customer."phoneNormalized" LIKE ${phonePrefix} ESCAPE '\\')
        )
        AND EXISTS (
          SELECT 1 FROM orders store_order
          WHERE store_order."customerId" = customer.id
            AND store_order."tenantId" = customer."tenantId"
            AND store_order."storeId" = ${input.storeId}
        )
      LIMIT 20
    ), product_counts AS (
      SELECT order_row."customerId", item."productId", item."productName",
        COUNT(DISTINCT order_row.id)::bigint AS "orderCount"
      FROM orders order_row
      INNER JOIN order_items item ON item."orderId" = order_row.id
      WHERE order_row."tenantId" = ${input.tenantId}
        AND order_row."storeId" = ${input.storeId}
        AND order_row."customerId" IN (SELECT id FROM matched)
        AND ${delivered}
      GROUP BY order_row."customerId", item."productId", item."productName"
    ), top_product AS (
      SELECT DISTINCT ON ("customerId") "customerId", "productName", "orderCount"
      FROM product_counts
      ORDER BY "customerId", "orderCount" DESC, "productName" ASC, "productId" ASC
    )
    SELECT customer.id, customer.name, customer.phone,
      COUNT(order_row.id) FILTER (WHERE ${delivered})::bigint AS "completedOrders",
      COALESCE(SUM(order_row.total) FILTER (WHERE ${delivered}), 0)::bigint AS "totalSpent",
      MAX(COALESCE(order_row."deliveredAt", order_row."statusChangedAt")) FILTER (WHERE ${delivered}) AS "lastOrderAt",
      CASE
        WHEN COUNT(order_row.id) FILTER (WHERE ${delivered}) = 1 THEN 'NEW'
        WHEN COUNT(order_row.id) FILTER (WHERE ${delivered}) >= 2 AND MAX(COALESCE(order_row."deliveredAt", order_row."statusChangedAt")) FILTER (WHERE ${delivered}) >= CURRENT_TIMESTAMP - INTERVAL '60 days' THEN 'RECURRING'
        WHEN COUNT(order_row.id) FILTER (WHERE ${delivered}) >= 2 THEN 'LAPSED'
        ELSE NULL
      END AS classification,
      top_product."productName" AS "mostOrderedProductName",
      top_product."orderCount" AS "mostOrderedCount"
    FROM matched customer
    LEFT JOIN orders order_row ON order_row."customerId" = customer.id
      AND order_row."tenantId" = ${input.tenantId}
      AND order_row."storeId" = ${input.storeId}
    LEFT JOIN top_product ON top_product."customerId" = customer.id
    GROUP BY customer.id, customer.name, customer.phone, top_product."productName", top_product."orderCount"
    ORDER BY "lastOrderAt" DESC NULLS LAST, customer.name ASC
    LIMIT 5
  `;
}

export async function searchPosCustomers(search: string) {
  const context = await requirePosContext();
  if (!hasTenantPermission(context.session, Permission.VIEW_CUSTOMER_CONTACT)) {
    throw new AuthorizationError('Seu perfil não pode consultar dados de clientes.');
  }
  const term = search.trim().slice(0, 80);
  if (term.length < 2)
    throw new BusinessRuleError('Digite ao menos dois caracteres do nome ou telefone.');
  const phoneNormalized = normalizePhone(term);
  const customers = await getDb().$queryRaw<
    Array<{
      id: string;
      name: string;
      phone: string;
      completedOrders: bigint;
      totalSpent: bigint;
      lastOrderAt: Date | null;
      classification: 'NEW' | 'RECURRING' | 'LAPSED' | null;
      mostOrderedProductName: string | null;
      mostOrderedCount: bigint | null;
    }>
  >(
    buildPosCustomerSearchSql({
      tenantId: context.session.tenantId,
      storeId: context.store.id,
      term,
      phoneNormalized,
    }),
  );
  if (!customers.length) return [];
  const addresses = await getDb().customerAddress.findMany({
    where: {
      tenantId: context.session.tenantId,
      customerId: { in: customers.map((customer) => customer.id) },
      storeUses: { some: { tenantId: context.session.tenantId, storeId: context.store.id } },
    },
    orderBy: [{ isDefault: 'desc' }, { lastUsedAt: 'desc' }, { updatedAt: 'desc' }],
    select: {
      id: true,
      customerId: true,
      label: true,
      street: true,
      number: true,
      complement: true,
      neighborhood: true,
      city: true,
      state: true,
      zipCode: true,
      reference: true,
      storeUses: {
        where: { storeId: context.store.id },
        take: 1,
        select: { deliveryZoneId: true },
      },
    },
  });
  const usualByCustomer = new Map<
    string,
    { orderId: string; occurrences: number; summary: string }
  >();
  if (context.store.entitlement?.consumerConvenienceV2Enabled) {
    const since = new Date();
    since.setUTCMonth(since.getUTCMonth() - 12);
    const historicOrders = await getDb().order.findMany({
      where: {
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        customerId: { in: customers.map((customer) => customer.id) },
        status: 'DELIVERED',
        paymentStatus: 'PAID',
        createdAt: { gte: since },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 250,
      select: {
        id: true,
        customerId: true,
        createdAt: true,
        orderNumber: true,
        items: {
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
          select: {
            productId: true,
            productName: true,
            quantity: true,
            offerGroupId: true,
            options: { select: { optionId: true } },
          },
        },
      },
    });
    for (const customer of customers) {
      const groups = new Map<string, { count: number; order: (typeof historicOrders)[number] }>();
      for (const order of historicOrders
        .filter((candidate) => candidate.customerId === customer.id)
        .slice(0, 50)) {
        const signature = buildOrderCompositionSignature(order);
        if (!signature) continue;
        const current = groups.get(signature);
        if (current) current.count += 1;
        else groups.set(signature, { count: 1, order });
      }
      const usual = [...groups.values()].sort(
        (left, right) =>
          right.count - left.count ||
          right.order.createdAt.getTime() - left.order.createdAt.getTime(),
      )[0];
      if (usual && usual.count >= 3) {
        usualByCustomer.set(customer.id, {
          orderId: usual.order.id,
          occurrences: usual.count,
          summary: usual.order.items
            .slice(0, 3)
            .map((item) => `${item.quantity}× ${item.productName}`)
            .join(' + '),
        });
      }
    }
  }
  const staffProfiles = await getStaffCustomerProfiles(
    context.session.tenantId,
    customers.map((customer) => customer.id),
  );
  return customers.map((customer) => ({
    ...customer,
    profile: staffProfiles.get(customer.id) ?? null,
    completedOrders: Number(customer.completedOrders),
    totalSpent: Number(customer.totalSpent),
    mostOrderedCount: Number(customer.mostOrderedCount ?? 0),
    v2Enabled: Boolean(context.store.entitlement?.consumerConvenienceV2Enabled),
    usualOrder: usualByCustomer.get(customer.id) ?? null,
    addresses: addresses
      .filter((address) => address.customerId === customer.id)
      .slice(0, 5)
      .map(({ storeUses, ...address }) => ({
        ...address,
        deliveryZoneId: storeUses[0]?.deliveryZoneId ?? null,
      })),
  }));
}

/** Cardápio para a equipe montar pedidos: inclui o que está esgotado. */
export async function getStaffCatalog(scope: { tenantId: string; storeId: string }) {
  const [categories, products] = await Promise.all([
    getDb().category.findMany({
      where: {
        tenantId: scope.tenantId,
        storeId: scope.storeId,
        isActive: true,
        archivedAt: null,
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true },
    }),
    getDb().product.findMany({
      where: {
        tenantId: scope.tenantId,
        storeId: scope.storeId,
        archivedAt: null,
      },
      orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        categoryId: true,
        name: true,
        description: true,
        basePrice: true,
        imageUrl: true,
        imageAssetId: true,
        isAvailable: true,
        isSoldOut: true,
        allowNotes: true,
        optionGroups: {
          where: { isActive: true, archivedAt: null },
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            title: true,
            description: true,
            isRequired: true,
            isMultiple: true,
            minSelections: true,
            maxSelections: true,
            pricingMode: true,
            kind: true,
            options: {
              where: { isAvailable: true, archivedAt: null },
              orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
              select: {
                id: true,
                name: true,
                price: true,
                maxFlavors: true,
                unavailableUntil: true,
                sizePrices: { select: { sizeOptionId: true, price: true } },
              },
            },
          },
        },
      },
    }),
  ]);
  const now = new Date();
  return {
    categories,
    products: products.map((product) => ({
      ...product,
      isSoldOut: product.isSoldOut || isBlockedByStock(product.optionGroups, now),
      // A equipe continua vendo o adicional que acabou hoje, sem poder escolher.
      optionGroups: product.optionGroups.map((group) => ({
        ...group,
        options: group.options.map(({ unavailableUntil, ...option }) => ({
          ...option,
          outToday: isOptionOutToday({ unavailableUntil }, now),
        })),
      })),
      imageUrl: product.imageAssetId ? storeAssetUrl(product.imageAssetId, 384) : product.imageUrl,
    })),
  };
}

export async function getPosWorkspace() {
  const context = await requirePosContext();
  const [
    catalog,
    offers,
    deliveryZones,
    tables,
    settings,
    availability,
    operations,
    storeAddress,
    dayClosing,
    counterRedemption,
  ] = await Promise.all([
    getStaffCatalog({ tenantId: context.session.tenantId, storeId: context.store.id }),
    getPublicOffers(context.store.id, context.session.tenantId, context.store.timeZone),
    getPublicDeliveryZones(context.store.id),
    context.store.entitlement?.dineInQrEnabled
      ? getDb().storeDiningTable.findMany({
          where: {
            tenantId: context.session.tenantId,
            storeId: context.store.id,
            isActive: true,
          },
          orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
          select: {
            id: true,
            label: true,
            sessions: {
              where: { status: 'OPEN' },
              take: 1,
              select: { id: true, openedAt: true },
            },
          },
        })
      : Promise.resolve([]),
    getDb().storeSettings.findUnique({
      where: { storeId: context.store.id },
      select: {
        deliveryEnabled: true,
        pickupEnabled: true,
        acceptsPix: true,
        pixKey: true,
        pixKeyType: true,
        pixRecipient: true,
        acceptsCash: true,
        acceptsCardOnDelivery: true,
        acceptsCardInPerson: true,
        deliveryFeeMode: true,
      },
    }),
    getEffectiveStoreAvailabilityForTenant(context.session.tenantId, context.store.id),
    getPosOperationalOverview(context),
    getDb().store.findFirst({
      where: { id: context.store.id, tenantId: context.session.tenantId },
      select: { address: { select: { city: true, state: true } } },
    }),
    hasTenantPermission(context.session, Permission.REGISTER_CASH_MOVEMENT)
      ? isDayClosingEnabled({ tenantId: context.session.tenantId, storeId: context.store.id })
      : false,
    context.store.entitlement?.consumerIdentityEnabled &&
    hasTenantPermission(context.session, Permission.VIEW_CUSTOMER_CONTACT)
      ? isCounterRedemptionEnabled(getDb(), {
          tenantId: context.session.tenantId,
          storeId: context.store.id,
        })
      : false,
  ]);

  return {
    // Separa o que o PDV guarda no aparelho por pessoa.
    userId: context.session.userId,
    store: {
      id: context.store.id,
      name: context.store.name,
      slug: context.store.slug,
      city: storeAddress?.address?.city ?? null,
      state: storeAddress?.address?.state ?? null,
    },
    capabilities: {
      canLookupCustomer: hasTenantPermission(context.session, Permission.VIEW_CUSTOMER_CONTACT),
      canUseLoyaltyReward: counterRedemption,
      canViewRecentOrders: hasTenantPermission(context.session, Permission.VIEW_ORDER_HISTORY),
      canConfirmPayment: hasTenantPermission(context.session, Permission.CONFIRM_MANUAL_PAYMENT),
      canUseDiningRoom: Boolean(
        context.store.entitlement?.dineInQrEnabled &&
        hasTenantPermission(context.session, Permission.OPERATE_DINING_ROOM),
      ),
      canRegisterCashMovement: dayClosing,
      canManagePosShortcuts: hasTenantPermission(context.session, Permission.MANAGE_POS_SHORTCUTS),
      canManagePosTerminals: hasTenantPermission(context.session, Permission.MANAGE_POS_TERMINALS),
      canApplyManualDiscount: hasTenantPermission(
        context.session,
        Permission.APPLY_POS_MANUAL_DISCOUNT,
      ),
    },
    availability: {
      state: availability.state,
      reason: availability.reason,
      blocksPos:
        !availability.acceptingOrders &&
        availability.state !== 'CLOSED_BY_SCHEDULE' &&
        availability.state !== 'MANUALLY_CLOSED',
    },
    ...catalog,
    offers,
    deliveryZones,
    tables: tables.map((table) => ({
      id: table.id,
      label: table.label,
      session: table.sessions[0] ?? null,
    })),
    settings,
    operations,
  };
}
