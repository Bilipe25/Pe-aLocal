import 'server-only';

import { Prisma } from '@prisma/client';

import {
  getCustomerRelationshipThresholds,
  relationshipDaysSince,
  type CustomerRelationshipSegment,
} from '@/domain/customers/relationship';
import { isCustomerListIncluded } from '@/domain/entitlements/store-features';
import { normalizePhone, validateBrazilianPhone } from '@/lib/brazil';
import {
  customerRelationshipFilterSchema,
  customerRelationshipSortSchema,
} from '@/schemas/customer-relationship';
import { getDb } from '@/server/database/client';
import { isCustomerBlockCheckReady } from '@/server/services/customer-block.service';
import { createAuditLog } from '@/server/repositories/audit-log.repository';
import { BusinessRuleError, NotFoundError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import { getCustomerRepurchaseShortcuts } from '@/server/services/consumer-repurchase.service';
import {
  getCustomerLoyaltySummary,
  processClaimedDeliveredOrders,
} from '@/server/services/loyalty.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export type CustomerClassification = CustomerRelationshipSegment | 'LAPSED' | null;

export type CustomerListFilters = {
  /** Último pedido concluído nos últimos N dias. */
  periodDays?: number | null;
  neighborhood?: string | null;
  paymentMethod?: 'PIX' | 'CASH' | 'CARD_ON_DELIVERY' | 'CARD_IN_PERSON' | null;
  /** Pedido médio mínimo, em centavos. */
  minAverageTicket?: number | null;
  /** Comprou um produto cujo nome contém este texto. */
  product?: string | null;
};

type CustomerListInput = {
  search?: string;
  page?: number;
  segment?: string;
  sort?: string;
  filters?: CustomerListFilters;
};

const PAYMENT_METHODS = ['PIX', 'CASH', 'CARD_ON_DELIVERY', 'CARD_IN_PERSON'] as const;
const PERIOD_DAYS = [7, 30, 90, 180, 365] as const;

/** Lê os filtros da URL sem confiar em nada do navegador. */
export function parseCustomerListFilters(
  raw: Record<string, string | undefined>,
): CustomerListFilters {
  const period = Number.parseInt(raw.periodo ?? '', 10);
  const ticket = Number.parseFloat((raw.ticket ?? '').replace(',', '.'));
  const payment = raw.pagamento as (typeof PAYMENT_METHODS)[number] | undefined;
  return {
    periodDays: (PERIOD_DAYS as readonly number[]).includes(period) ? period : null,
    neighborhood: raw.bairro?.trim().slice(0, 80) || null,
    paymentMethod: payment && PAYMENT_METHODS.includes(payment) ? payment : null,
    minAverageTicket: Number.isFinite(ticket) && ticket > 0 ? Math.round(ticket * 100) : null,
    product: raw.produto?.trim().slice(0, 80) || null,
  };
}

export function hasCustomerListFilters(filters: CustomerListFilters) {
  return Object.values(filters).some((value) => value != null && value !== '');
}

async function requireCustomersContext() {
  const context = await requireActiveStoreContext(Permission.VIEW_CUSTOMERS);
  if (!isCustomerListIncluded(context.store.entitlement ?? {})) throw new NotFoundError('Página');
  return context;
}

/** Busca literal: `%` e `_` digitados não viram curinga. */
function escapeLike(value: string) {
  return value.replace(/[\\%_]/gu, (character) => `\\${character}`);
}

async function listCustomersLegacy(
  context: Awaited<ReturnType<typeof requireCustomersContext>>,
  input: CustomerListInput,
) {
  const page = Math.max(1, input.page ?? 1);
  const search = input.search?.trim().slice(0, 80) ?? '';
  const classifiedRows = await queryClassifiedCustomers(context, {
    search,
    segment: 'ALL',
    sort: input.sort === 'SPENT' ? 'SPENT' : 'RECENT',
    filters: input.filters ?? {},
    limit: 25,
    offset: (page - 1) * 25,
  });
  // Sem o recurso de relacionamento, só três rótulos: novo, recorrente, sumido.
  const legacyClassification = (segment: CustomerRelationshipSegment | null) =>
    segment === null
      ? null
      : segment === 'NEW'
        ? 'NEW'
        : segment === 'COOLING' || segment === 'INACTIVE'
          ? 'LAPSED'
          : 'RECURRING';
  const summaryRows = await getDb().$queryRaw<
    Array<{ total: bigint; recurring: bigint; lapsed: bigint; returnedThisMonth: bigint }>
  >(Prisma.sql`
    WITH completed AS (
      SELECT customer."id", COUNT(order_row."id")::bigint AS count,
        MAX(COALESCE(order_row."deliveredAt", order_row."statusChangedAt")) AS "lastOrderAt"
      FROM customers customer
      LEFT JOIN orders order_row ON order_row."customerId" = customer."id"
        AND order_row."tenantId" = customer."tenantId" AND order_row."storeId" = ${context.store.id}
        AND order_row."status" = 'DELIVERED'::"OrderStatus" AND order_row."paymentStatus" = 'PAID'::"PaymentStatus"
      WHERE customer."tenantId" = ${context.session.tenantId}
        AND EXISTS (
          SELECT 1 FROM orders store_order
          WHERE store_order."customerId" = customer."id"
            AND store_order."tenantId" = customer."tenantId"
            AND store_order."storeId" = ${context.store.id}
        )
      GROUP BY customer."id"
    ), returned AS (
      SELECT DISTINCT recent."customerId"
      FROM orders recent
      WHERE recent."tenantId" = ${context.session.tenantId}
        AND recent."storeId" = ${context.store.id}
        AND recent.status = 'DELIVERED'::"OrderStatus"
        AND recent."paymentStatus" = 'PAID'::"PaymentStatus"
        AND COALESCE(recent."deliveredAt", recent."statusChangedAt") >=
          (date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE ${context.store.timeZone}) AT TIME ZONE ${context.store.timeZone})
        AND EXISTS (
          SELECT 1 FROM orders previous
          WHERE previous."tenantId" = recent."tenantId"
            AND previous."storeId" = recent."storeId"
            AND previous."customerId" = recent."customerId"
            AND previous.status = 'DELIVERED'::"OrderStatus"
            AND previous."paymentStatus" = 'PAID'::"PaymentStatus"
            AND COALESCE(previous."deliveredAt", previous."statusChangedAt") <
              (date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE ${context.store.timeZone}) AT TIME ZONE ${context.store.timeZone})
        )
    ) SELECT COUNT(*)::bigint AS total,
      COUNT(*) FILTER (WHERE count >= 2 AND "lastOrderAt" >= CURRENT_TIMESTAMP - INTERVAL '60 days')::bigint AS recurring,
      COUNT(*) FILTER (WHERE count >= 2 AND "lastOrderAt" < CURRENT_TIMESTAMP - INTERVAL '60 days')::bigint AS lapsed,
      (SELECT COUNT(*)::bigint FROM returned) AS "returnedThisMonth"
    FROM completed
  `);
  return {
    store: { id: context.store.id, name: context.store.name, slug: context.store.slug },
    items: classifiedRows.map((row) => {
      const completedOrders = Number(row.completedOrders);
      const totalSpent = Number(row.totalSpent);
      return {
        id: row.id,
        name: row.name,
        phone: row.phone,
        totalOrders: completedOrders,
        completedOrders,
        lastOrderAt: row.lastOrderAt,
        totalSpent,
        averageTicket: completedOrders > 0 ? Math.round(totalSpent / completedOrders) : 0,
        classification: legacyClassification(row.segment) as CustomerClassification,
        averageDaysBetweenOrders: null,
        lastOrderDaysAgo: row.lastOrderAt ? relationshipDaysSince(row.lastOrderAt) : null,
      };
    }),
    total: Number(classifiedRows[0]?.totalRows ?? 0),
    page,
    summary: {
      total: Number(summaryRows[0]?.total ?? 0),
      recurring: Number(summaryRows[0]?.recurring ?? 0),
      lapsed: Number(summaryRows[0]?.lapsed ?? 0),
      returnedThisMonth: Number(summaryRows[0]?.returnedThisMonth ?? 0),
      new: 0,
      frequent: 0,
      cooling: 0,
      inactive: 0,
      recovered: 0,
    },
    v2Enabled: Boolean(context.store.entitlement?.consumerConvenienceV2Enabled),
    relationshipEnabled: false,
    loyaltyEnabled: Boolean(context.store.entitlement?.loyaltyEnabled),
    segment: 'ALL' as const,
    sort: input.sort === 'SPENT' ? ('SPENT' as const) : ('RECENT' as const),
  };
}

type RelationshipRow = {
  id: string;
  name: string;
  completedOrders: bigint;
  lastOrderAt: Date | null;
  totalSpent: bigint;
  averageDaysBetweenOrders: number | null;
  segment: CustomerRelationshipSegment | null;
  totalRows: bigint;
};

type CustomersContext = Awaited<ReturnType<typeof requireCustomersContext>>;

/** Métricas e grupo de cada cliente da loja, calculados a partir dos pedidos. */
function classifiedCustomersSql(context: CustomersContext) {
  // customer."phone" entra para a exportação.
  return Prisma.sql`
    WITH metrics AS (
      SELECT
        customer."id",
        customer."name",
        customer."phoneNormalized",
        customer."phone",
        COUNT(order_row."id") FILTER (WHERE order_row."status" = 'DELIVERED'::"OrderStatus" AND order_row."paymentStatus" = 'PAID'::"PaymentStatus")::bigint AS "completedOrders",
        MIN(COALESCE(order_row."deliveredAt", order_row."statusChangedAt")) FILTER (WHERE order_row."status" = 'DELIVERED'::"OrderStatus" AND order_row."paymentStatus" = 'PAID'::"PaymentStatus") AS "firstOrderAt",
        MAX(COALESCE(order_row."deliveredAt", order_row."statusChangedAt")) FILTER (WHERE order_row."status" = 'DELIVERED'::"OrderStatus" AND order_row."paymentStatus" = 'PAID'::"PaymentStatus") AS "lastOrderAt",
        COALESCE(SUM(order_row."total") FILTER (WHERE order_row."status" = 'DELIVERED'::"OrderStatus" AND order_row."paymentStatus" = 'PAID'::"PaymentStatus"), 0)::bigint AS "totalSpent",
        (
          SELECT MAX(snapshot."recoveredAt")
          FROM customer_relationship_snapshots snapshot
          WHERE snapshot."tenantId" = customer."tenantId"
            AND snapshot."storeId" = ${context.store.id}
            AND snapshot."customerId" = customer."id"
        ) AS "recoveredAt"
      FROM customers customer
      INNER JOIN orders order_row
        ON order_row."customerId" = customer."id"
        AND order_row."tenantId" = customer."tenantId"
        AND order_row."storeId" = ${context.store.id}
      WHERE customer."tenantId" = ${context.session.tenantId}
      GROUP BY customer."id"
    ), rhythm AS (
      SELECT metrics.*,
        CASE WHEN metrics."completedOrders" > 1
          THEN EXTRACT(EPOCH FROM (metrics."lastOrderAt" - metrics."firstOrderAt")) / 86400 / (metrics."completedOrders" - 1)
        END AS "averageDaysBetweenOrders",
        floor(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - metrics."lastOrderAt")) / 86400) AS "daysSince"
      FROM metrics
    ), classified AS (
      SELECT rhythm.*,
        CASE
          WHEN rhythm."completedOrders" = 0 THEN NULL
          WHEN rhythm."recoveredAt" IS NOT NULL
            AND rhythm."recoveredAt" > CURRENT_TIMESTAMP - INTERVAL '30 days'
            THEN 'RECOVERED'
          WHEN rhythm."daysSince" >=
            CASE
              WHEN rhythm."completedOrders" >= 3 AND rhythm."averageDaysBetweenOrders" > 0
                THEN GREATEST(14, CEIL(rhythm."averageDaysBetweenOrders" * 2.5))
              ELSE 30
            END
            THEN 'INACTIVE'
          WHEN rhythm."daysSince" >=
            CASE
              WHEN rhythm."completedOrders" >= 3 AND rhythm."averageDaysBetweenOrders" > 0
                THEN GREATEST(7, CEIL(rhythm."averageDaysBetweenOrders" * 1.5))
              ELSE 21
            END
            THEN 'COOLING'
          WHEN rhythm."completedOrders" = 1 THEN 'NEW'
          WHEN rhythm."completedOrders" = 2 THEN 'RETURNING'
          WHEN rhythm."completedOrders" >= 5 AND rhythm."averageDaysBetweenOrders" <= 14 THEN 'FREQUENT'
          ELSE 'RECURRING'
        END AS segment
      FROM rhythm
    )`;
}

function customerFilterSql(
  context: CustomersContext,
  input: { search: string; segment: string; filters: CustomerListFilters },
) {
  const conditions: Prisma.Sql[] = [];
  if (input.segment !== 'ALL') conditions.push(Prisma.sql`classified.segment = ${input.segment}`);
  if (input.search) {
    const phoneSearch = normalizePhone(input.search);
    const likeSearch = `${escapeLike(input.search)}%`;
    conditions.push(
      phoneSearch
        ? Prisma.sql`(lower(classified."name") LIKE lower(${likeSearch}) ESCAPE '\\' OR classified."phoneNormalized" LIKE ${`${escapeLike(phoneSearch)}%`} ESCAPE '\\')`
        : Prisma.sql`lower(classified."name") LIKE lower(${likeSearch}) ESCAPE '\\'`,
    );
  }
  const { filters } = input;
  if (filters.periodDays) {
    conditions.push(
      Prisma.sql`classified."lastOrderAt" >= CURRENT_TIMESTAMP - make_interval(days => ${filters.periodDays}::int)`,
    );
  }
  if (filters.minAverageTicket) {
    conditions.push(
      Prisma.sql`classified."completedOrders" > 0 AND classified."totalSpent" / classified."completedOrders" >= ${filters.minAverageTicket}`,
    );
  }
  // Bairro, pagamento e produto olham os pedidos concluídos da pessoa nesta loja.
  const orderConditions: Prisma.Sql[] = [];
  if (filters.neighborhood) {
    orderConditions.push(
      Prisma.sql`lower(filter_order."deliveryNeighborhood") LIKE lower(${`%${escapeLike(filters.neighborhood)}%`}) ESCAPE '\\'`,
    );
  }
  if (filters.paymentMethod) {
    orderConditions.push(
      Prisma.sql`filter_order."paymentMethod" = ${filters.paymentMethod}::"PaymentMethodType"`,
    );
  }
  if (filters.product) {
    orderConditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM order_items filter_item
      WHERE filter_item."orderId" = filter_order.id
        AND lower(filter_item."productName") LIKE lower(${`%${escapeLike(filters.product)}%`}) ESCAPE '\\'
    )`);
  }
  if (orderConditions.length) {
    conditions.push(Prisma.sql`EXISTS (
      SELECT 1 FROM orders filter_order
      WHERE filter_order."customerId" = classified."id"
        AND filter_order."tenantId" = ${context.session.tenantId}
        AND filter_order."storeId" = ${context.store.id}
        AND filter_order.status = 'DELIVERED'::"OrderStatus"
        AND ${Prisma.join(orderConditions, ' AND ')}
    )`);
  }
  return conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;
}

function customerOrderBySql(sort: string) {
  if (sort === 'FREQUENT') {
    return Prisma.sql`classified."completedOrders" DESC, classified."lastOrderAt" DESC NULLS LAST, classified."id" ASC`;
  }
  if (sort === 'ATTENTION')
    return Prisma.sql`classified."lastOrderAt" ASC NULLS LAST, classified."id" ASC`;
  if (sort === 'SPENT') {
    return Prisma.sql`classified."totalSpent" DESC, classified."lastOrderAt" DESC NULLS LAST, classified."id" ASC`;
  }
  return Prisma.sql`classified."lastOrderAt" DESC NULLS LAST, classified."name" ASC, classified."id" ASC`;
}

type ClassifiedCustomerRow = RelationshipRow & { phone: string };

async function queryClassifiedCustomers(
  context: CustomersContext,
  input: {
    search: string;
    segment: string;
    sort: string;
    filters: CustomerListFilters;
    limit: number;
    offset: number;
  },
) {
  return getDb().$queryRaw<ClassifiedCustomerRow[]>(Prisma.sql`
    ${classifiedCustomersSql(context)}
    SELECT classified."id", classified."name", classified."phone", classified."completedOrders",
      classified."lastOrderAt", classified."totalSpent",
      classified."averageDaysBetweenOrders"::float8 AS "averageDaysBetweenOrders",
      classified.segment, COUNT(*) OVER()::bigint AS "totalRows"
    FROM classified
    ${customerFilterSql(context, input)}
    ORDER BY ${customerOrderBySql(input.sort)}
    LIMIT ${input.limit} OFFSET ${input.offset}
  `);
}

/**
 * Lista de clientes a partir dos pedidos da loja: quem compra aparece, com ou
 * sem conta. O grupo (novo, frequente, sumindo…) é calculado com a mesma regra
 * de `refreshCustomerRelationshipSegments`; "Voltaram" usa o registro da conta
 * quando existe, porque depende do histórico de grupos.
 */
async function listCustomersRelationship(
  context: Awaited<ReturnType<typeof requireCustomersContext>>,
  input: CustomerListInput,
) {
  const page = Math.max(1, input.page ?? 1);
  const search = input.search?.trim().slice(0, 80) ?? '';
  const parsedSegment = customerRelationshipFilterSchema.safeParse(input.segment);
  const parsedSort = customerRelationshipSortSchema.safeParse(input.sort);
  const segment = parsedSegment.success ? parsedSegment.data : 'ALL';
  const sort = parsedSort.success ? parsedSort.data : 'RECENT';
  const storeId = context.store.id;

  const filters = input.filters ?? {};
  const [rows, groups] = await Promise.all([
    queryClassifiedCustomers(context, {
      search,
      segment,
      sort,
      filters,
      limit: 25,
      offset: (page - 1) * 25,
    }),
    getDb().$queryRaw<
      Array<{ segment: CustomerRelationshipSegment | null; count: bigint }>
    >(Prisma.sql`
      ${classifiedCustomersSql(context)}
      SELECT classified.segment, COUNT(*)::bigint AS count FROM classified GROUP BY classified.segment
    `),
  ]);
  const counts = Object.fromEntries(
    groups.filter((group) => group.segment).map((group) => [group.segment, Number(group.count)]),
  ) as Partial<Record<CustomerRelationshipSegment, number>>;
  return {
    store: { id: storeId, name: context.store.name, slug: context.store.slug },
    items: rows.map((row) => {
      const completedOrders = Number(row.completedOrders);
      const totalSpent = Number(row.totalSpent);
      return {
        id: row.id,
        name: row.name,
        phone: row.phone,
        totalOrders: completedOrders,
        completedOrders,
        lastOrderAt: row.lastOrderAt,
        totalSpent,
        averageTicket: completedOrders > 0 ? Math.round(totalSpent / completedOrders) : 0,
        classification: row.segment as CustomerClassification,
        averageDaysBetweenOrders: row.averageDaysBetweenOrders,
        lastOrderDaysAgo: row.lastOrderAt ? relationshipDaysSince(row.lastOrderAt) : null,
      };
    }),
    total: Number(rows[0]?.totalRows ?? 0),
    page,
    summary: {
      total: groups.reduce((sum, group) => sum + Number(group.count), 0),
      recurring: (counts.RETURNING ?? 0) + (counts.RECURRING ?? 0) + (counts.FREQUENT ?? 0),
      lapsed: (counts.COOLING ?? 0) + (counts.INACTIVE ?? 0),
      returnedThisMonth: counts.RECOVERED ?? 0,
      new: counts.NEW ?? 0,
      frequent: counts.FREQUENT ?? 0,
      cooling: counts.COOLING ?? 0,
      inactive: counts.INACTIVE ?? 0,
      recovered: counts.RECOVERED ?? 0,
    },
    v2Enabled: Boolean(context.store.entitlement?.consumerConvenienceV2Enabled),
    relationshipEnabled: true,
    loyaltyEnabled: Boolean(context.store.entitlement?.loyaltyEnabled),
    segment,
    sort,
  };
}

export async function listCustomersV1(input: CustomerListInput = {}) {
  const context = await requireCustomersContext();
  return context.store.entitlement?.customerRelationshipEnabled
    ? listCustomersRelationship(context, input)
    : listCustomersLegacy(context, input);
}

const PROFILE_ORDERS_PAGE = 10;

export async function getCustomerProfileV1(
  customerId: string,
  options: { orderLimit?: number } = {},
) {
  const orderLimit = Math.min(
    Math.max(options.orderLimit ?? PROFILE_ORDERS_PAGE, PROFILE_ORDERS_PAGE),
    200,
  );
  const context = await requireCustomersContext();
  const customer = await getDb().customer.findFirst({
    where: {
      id: customerId,
      tenantId: context.session.tenantId,
      orders: { some: { tenantId: context.session.tenantId, storeId: context.store.id } },
    },
    select: {
      id: true,
      name: true,
      phone: true,
      phoneNormalized: true,
      consumerIdentityId: true,
      consumerIdentityLinkedAt: true,
      consumerIdentityLinkProof: true,
    },
  });
  if (!customer) throw new NotFoundError('Cliente');
  const result = await listCustomersV1({ search: customer.phoneNormalized, page: 1 });
  const metrics = result.items.find((item) => item.id === customer.id);
  const orders = await getDb().order.findMany({
    where: {
      tenantId: context.session.tenantId,
      storeId: context.store.id,
      customerId: customer.id,
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: orderLimit + 1,
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      total: true,
      createdAt: true,
    },
  });
  const hasMoreOrders = orders.length > orderLimit;
  const profilesReady = await isCustomerBlockCheckReady();
  const staffProfile = profilesReady
    ? await getDb().customerProfile.findUnique({
        where: { customerId: customer.id },
        select: { note: true, tags: true, blockedAt: true, blockedReason: true },
      })
    : null;
  const addresses = await getDb().customerAddress.findMany({
    where: { tenantId: context.session.tenantId, customerId: customer.id },
    orderBy: [{ isDefault: 'desc' }, { lastUsedAt: { sort: 'desc', nulls: 'last' } }],
    take: 10,
    select: {
      id: true,
      label: true,
      street: true,
      number: true,
      complement: true,
      neighborhood: true,
      city: true,
      reference: true,
      isDefault: true,
    },
  });
  let mostOrdered: { productName: string; orderCount: number } | null = null;
  let repurchase: Awaited<ReturnType<typeof getCustomerRepurchaseShortcuts>> | null = null;
  if (context.store.entitlement?.consumerConvenienceV2Enabled) {
    const [mostOrderedRows, shortcuts] = await Promise.all([
      getDb().$queryRaw<Array<{ productName: string; orderCount: bigint }>>(Prisma.sql`
        SELECT item."productName", COUNT(DISTINCT item."orderId")::bigint AS "orderCount"
        FROM order_items item
        INNER JOIN orders order_row ON order_row.id = item."orderId"
        WHERE order_row."tenantId" = ${context.session.tenantId}
          AND order_row."storeId" = ${context.store.id}
          AND order_row."customerId" = ${customer.id}
          AND order_row.status = 'DELIVERED'::"OrderStatus"
          AND order_row."paymentStatus" = 'PAID'::"PaymentStatus"
        GROUP BY item."productId", item."productName"
        ORDER BY "orderCount" DESC, item."productName" ASC, item."productId" ASC
        LIMIT 1
      `),
      getCustomerRepurchaseShortcuts({
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        customerId: customer.id,
      }),
    ]);
    const row = mostOrderedRows[0];
    if (row) mostOrdered = { productName: row.productName, orderCount: Number(row.orderCount) };
    repurchase = shortcuts;
  }
  const loyalty = context.store.entitlement?.loyaltyEnabled
    ? await getCustomerLoyaltySummary({
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        consumerIdentityId: customer.consumerIdentityId,
      })
    : null;
  const relationship =
    context.store.entitlement?.customerRelationshipEnabled && customer.consumerIdentityId
      ? await getDb().customerRelationshipSnapshot.findFirst({
          where: {
            tenantId: context.session.tenantId,
            storeId: context.store.id,
            customerId: customer.id,
            consumerIdentityId: customer.consumerIdentityId,
          },
        })
      : null;
  return {
    customer,
    metrics: metrics ?? null,
    orders: orders.slice(0, orderLimit),
    hasMoreOrders,
    orderLimit,
    addresses,
    timeZone: context.store.timeZone,
    storeName: context.store.name,
    storeSlug: context.store.slug,
    profilesReady,
    staffProfile: staffProfile
      ? {
          note: staffProfile.note,
          tags: staffProfile.tags,
          blockedAt: staffProfile.blockedAt?.toISOString() ?? null,
          blockedReason: staffProfile.blockedReason,
        }
      : null,
    mostOrdered,
    repurchase,
    loyalty,
    relationship: relationship
      ? {
          ...relationship,
          lastOrderDaysAgo: relationshipDaysSince(relationship.lastCompletedOrderAt),
          thresholds: getCustomerRelationshipThresholds({
            completedOrderCount: relationship.completedOrderCount,
            averageDaysBetweenOrders: relationship.averageDaysBetweenOrders,
          }),
        }
      : null,
    relationshipEnabled: Boolean(context.store.entitlement?.customerRelationshipEnabled),
  };
}

/**
 * Desfaz a ligação entre a ficha e uma conta (por exemplo, quando o cliente diz
 * que não foi ele quem ligou). A conta perde acesso aos pedidos e endereços da
 * ficha; os pedidos continuam na loja. O cliente pode ligar de novo depois.
 */
export async function unlinkCustomerConsumerIdentity(customerId: string) {
  const context = await requireCustomersContext();
  await getDb().$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({
      where: {
        id: customerId,
        tenantId: context.session.tenantId,
        orders: { some: { tenantId: context.session.tenantId, storeId: context.store.id } },
      },
      select: { id: true, consumerIdentityId: true, consumerIdentityLinkProof: true },
    });
    if (!customer) throw new NotFoundError('Cliente');
    if (!customer.consumerIdentityId) return;
    await tx.customer.update({
      where: { id: customer.id },
      data: {
        consumerIdentityId: null,
        consumerIdentityLinkedAt: null,
        consumerIdentityLinkProof: null,
      },
    });
    await createAuditLog(
      {
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        userId: context.session.userId,
        action: 'UPDATE',
        entity: 'Customer',
        entityId: customer.id,
        metadata: {
          change: 'consumer_identity_unlinked',
          proof: customer.consumerIdentityLinkProof ?? null,
        },
      },
      tx,
    );
  });
}

export const ANONYMIZED_CUSTOMER_NAME = 'Cliente removido';

/**
 * Atende um pedido de exclusão (LGPD): troca nome e telefone por marcadores,
 * apaga endereços e reconhecimentos de aparelho, desliga a conta e limpa os
 * dados pessoais dos pedidos. Os pedidos continuam para o caixa e relatórios.
 */
export async function anonymizeCustomer(customerId: string) {
  const context = await requireCustomersContext();
  const tenantId = context.session.tenantId;
  const profilesReady = await isCustomerBlockCheckReady();
  await getDb().$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({
      where: {
        id: customerId,
        tenantId,
        orders: { some: { tenantId, storeId: context.store.id } },
      },
      select: { id: true, name: true },
    });
    if (!customer) throw new NotFoundError('Cliente');
    if (customer.name === ANONYMIZED_CUSTOMER_NAME) return;
    const activeOrders = await tx.order.count({
      where: { tenantId, customerId: customer.id, status: { notIn: ['DELIVERED', 'CANCELLED'] } },
    });
    if (activeOrders > 0) {
      throw new BusinessRuleError(
        'Este cliente tem pedido em andamento. Conclua ou cancele antes de remover os dados.',
      );
    }
    const marker = `x${customer.id.replace(/-/gu, '').slice(0, 12)}`;
    // A anotação da equipe também pode ter dado pessoal (ex.: saúde).
    if (profilesReady) {
      await tx.customerProfile.deleteMany({ where: { tenantId, customerId: customer.id } });
    }
    await tx.customerAddress.deleteMany({ where: { tenantId, customerId: customer.id } });
    await tx.customerDeviceRecognition.deleteMany({ where: { tenantId, customerId: customer.id } });
    await tx.checkoutRecognitionSession.updateMany({
      where: { tenantId, customerId: customer.id },
      data: { customerId: null },
    });
    await tx.order.updateMany({
      where: { tenantId, customerId: customer.id },
      data: {
        customerName: ANONYMIZED_CUSTOMER_NAME,
        customerPhone: null,
        customerPhoneNormalized: null,
        deliveryAddress: null,
        deliveryStreet: null,
        deliveryNumber: null,
        deliveryComplement: null,
        deliveryReference: null,
      },
    });
    await tx.customer.update({
      where: { id: customer.id },
      data: {
        name: ANONYMIZED_CUSTOMER_NAME,
        phone: marker,
        phoneNormalized: marker,
        recognitionEnabled: false,
        consumerIdentityId: null,
        consumerIdentityLinkedAt: null,
        consumerIdentityLinkProof: null,
      },
    });
    await createAuditLog(
      {
        tenantId,
        storeId: context.store.id,
        userId: context.session.userId,
        action: 'UPDATE',
        entity: 'Customer',
        entityId: customer.id,
        metadata: { change: 'customer_anonymized' },
      },
      tx,
    );
  });
}

// ---------------------------------------------------------------------------
// Ficha do cliente: anotação, marcadores, bloqueio, edição e junção.
// ---------------------------------------------------------------------------

const MAX_TAGS = 8;
const MAX_TAG_LENGTH = 24;

export function normalizeCustomerTags(tags: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const tag = raw.replace(/\s+/gu, ' ').trim().slice(0, MAX_TAG_LENGTH);
    const key = tag.toLocaleLowerCase('pt-BR');
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    result.push(tag);
    if (result.length >= MAX_TAGS) break;
  }
  return result;
}

async function findStoreCustomer(
  client: Prisma.TransactionClient,
  context: Awaited<ReturnType<typeof requireCustomersContext>>,
  customerId: string,
) {
  const customer = await client.customer.findFirst({
    where: {
      id: customerId,
      tenantId: context.session.tenantId,
      orders: { some: { tenantId: context.session.tenantId, storeId: context.store.id } },
    },
    select: { id: true, name: true, phone: true, phoneNormalized: true, consumerIdentityId: true },
  });
  if (!customer) throw new NotFoundError('Cliente');
  return customer;
}

export async function updateCustomerNotes(
  customerId: string,
  input: { note: string; tags: string[] },
) {
  const context = await requireCustomersContext();
  const note = input.note.trim().slice(0, 500) || null;
  const tags = normalizeCustomerTags(input.tags);
  await getDb().$transaction(async (tx) => {
    const customer = await findStoreCustomer(tx, context, customerId);
    await tx.customerProfile.upsert({
      where: { customerId: customer.id },
      create: {
        tenantId: context.session.tenantId,
        customerId: customer.id,
        note,
        tags,
        updatedById: context.session.userId,
      },
      update: { note, tags, updatedById: context.session.userId },
    });
    await createAuditLog(
      {
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        userId: context.session.userId,
        action: 'UPDATE',
        entity: 'Customer',
        entityId: customer.id,
        metadata: {
          change: 'customer_notes_updated',
          tagCount: tags.length,
          hasNote: Boolean(note),
        },
      },
      tx,
    );
  });
}

/** Bloqueio vale para a empresa toda: pedidos online com esse telefone são recusados. */
export async function setCustomerBlocked(
  customerId: string,
  input: { blocked: boolean; reason?: string },
) {
  const context = await requireCustomersContext();
  const reason = input.blocked ? input.reason?.trim().slice(0, 200) || null : null;
  await getDb().$transaction(async (tx) => {
    const customer = await findStoreCustomer(tx, context, customerId);
    const blockData = {
      blockedAt: input.blocked ? new Date() : null,
      blockedReason: reason,
      blockedById: input.blocked ? context.session.userId : null,
    };
    await tx.customerProfile.upsert({
      where: { customerId: customer.id },
      create: { tenantId: context.session.tenantId, customerId: customer.id, ...blockData },
      update: blockData,
    });
    await createAuditLog(
      {
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        userId: context.session.userId,
        action: 'UPDATE',
        entity: 'Customer',
        entityId: customer.id,
        metadata: { change: input.blocked ? 'customer_blocked' : 'customer_unblocked' },
      },
      tx,
    );
  });
}

export async function updateCustomerContact(
  customerId: string,
  input: { name: string; phone: string },
) {
  const context = await requireCustomersContext();
  const name = input.name.replace(/\s+/gu, ' ').trim();
  if (name.length < 2 || name.length > 120)
    throw new BusinessRuleError('Informe o nome do cliente.');
  if (!validateBrazilianPhone(input.phone)) {
    throw new BusinessRuleError('Informe um telefone com DDD, por exemplo (11) 99999-9999.');
  }
  const phoneNormalized = normalizePhone(input.phone);
  await getDb().$transaction(async (tx) => {
    const customer = await findStoreCustomer(tx, context, customerId);
    if (customer.name === ANONYMIZED_CUSTOMER_NAME) {
      throw new BusinessRuleError('Os dados deste cliente foram removidos.');
    }
    if (phoneNormalized !== customer.phoneNormalized) {
      const other = await tx.customer.findFirst({
        where: { tenantId: context.session.tenantId, phoneNormalized, id: { not: customer.id } },
        select: { id: true },
      });
      if (other) {
        throw new BusinessRuleError(
          'Já existe outra ficha com este telefone. Use "Juntar fichas" para unir as duas.',
        );
      }
      // Telefone novo: a conta ligada foi confirmada para o número antigo.
      if (customer.consumerIdentityId) {
        throw new BusinessRuleError(
          'Este cliente tem conta ligada ao telefone atual. Desligue a conta antes de trocar o número.',
        );
      }
    }
    await tx.customer.update({
      where: { id: customer.id },
      data: { name, phone: input.phone.trim(), phoneNormalized },
    });
    await createAuditLog(
      {
        tenantId: context.session.tenantId,
        storeId: context.store.id,
        userId: context.session.userId,
        action: 'UPDATE',
        entity: 'Customer',
        entityId: customer.id,
        metadata: {
          change: 'customer_contact_updated',
          nameChanged: name !== customer.name,
          phoneChanged: phoneNormalized !== customer.phoneNormalized,
        },
      },
      tx,
    );
  });
}

/**
 * Candidatos para juntar: sem busca, fichas com o mesmo nome; com busca, por
 * nome ou telefone (para o caso de a pessoa ter se cadastrado com outro nome).
 */
export async function findCustomerMergeCandidates(customerId: string, search = '') {
  const context = await requireCustomersContext();
  const customer = await findStoreCustomer(getDb(), context, customerId);
  const term = search.trim().slice(0, 80);
  const digits = term.replace(/\D/gu, '');
  const matchSql =
    term.length >= 2
      ? digits.length >= 4
        ? Prisma.sql`customer."phoneNormalized" LIKE ${`%${digits}%`}`
        : Prisma.sql`customer.name ILIKE ${`%${escapeLike(term)}%`} ESCAPE '\'`
      : Prisma.sql`lower(btrim(customer.name)) = lower(btrim(${customer.name}))`;
  const rows = await getDb().$queryRaw<
    Array<{ id: string; name: string; phone: string; orderCount: bigint }>
  >(Prisma.sql`
    SELECT customer.id, customer.name, customer.phone, COUNT(order_row.id)::bigint AS "orderCount"
    FROM customers customer
    INNER JOIN orders order_row ON order_row."customerId" = customer.id
      AND order_row."tenantId" = customer."tenantId" AND order_row."storeId" = ${context.store.id}
    WHERE customer."tenantId" = ${context.session.tenantId}
      AND customer.id <> ${customer.id}
      AND customer.name <> ${ANONYMIZED_CUSTOMER_NAME}
      AND ${matchSql}
    GROUP BY customer.id
    ORDER BY "orderCount" DESC
    LIMIT 5
  `);
  return rows.map((row) => ({ ...row, orderCount: Number(row.orderCount) }));
}

/**
 * Junta a ficha `sourceId` dentro de `targetId`: pedidos, endereços, conta
 * ligada e anotações passam para a ficha que fica; a outra é apagada.
 */
export async function mergeCustomers(targetId: string, sourceId: string) {
  if (targetId === sourceId) throw new BusinessRuleError('Escolha duas fichas diferentes.');
  const context = await requireCustomersContext();
  const tenantId = context.session.tenantId;
  const profilesReady = await isCustomerBlockCheckReady();
  await getDb().$transaction(
    async (tx) => {
      for (const id of [targetId, sourceId].sort()) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`customer-merge:${tenantId}:${id}`}, 0))`;
      }
      const target = await findStoreCustomer(tx, context, targetId);
      const source = await findStoreCustomer(tx, context, sourceId);
      if ([target.name, source.name].includes(ANONYMIZED_CUSTOMER_NAME)) {
        throw new BusinessRuleError('Não dá para juntar uma ficha com dados removidos.');
      }
      if (
        target.consumerIdentityId &&
        source.consumerIdentityId &&
        target.consumerIdentityId !== source.consumerIdentityId
      ) {
        throw new BusinessRuleError(
          'As duas fichas têm contas diferentes. Desligue a conta de uma delas antes de juntar.',
        );
      }

      await tx.order.updateMany({
        where: { tenantId, customerId: source.id },
        data: { customerId: target.id },
      });

      const targetFingerprints = new Set(
        (
          await tx.customerAddress.findMany({
            where: { tenantId, customerId: target.id },
            select: { addressFingerprint: true },
          })
        ).map((row) => row.addressFingerprint),
      );
      const sourceAddresses = await tx.customerAddress.findMany({
        where: { tenantId, customerId: source.id },
        select: { id: true, addressFingerprint: true },
      });
      const duplicated = sourceAddresses.filter((row) =>
        targetFingerprints.has(row.addressFingerprint),
      );
      if (duplicated.length) {
        await tx.customerAddress.deleteMany({
          where: { id: { in: duplicated.map((row) => row.id) } },
        });
      }
      await tx.customerAddress.updateMany({
        where: { tenantId, customerId: source.id },
        data: { customerId: target.id, isDefault: false },
      });

      await tx.customerDeviceRecognition.deleteMany({ where: { tenantId, customerId: source.id } });
      await tx.checkoutRecognitionSession.updateMany({
        where: { tenantId, customerId: source.id },
        data: { customerId: null },
      });
      await tx.consumerVerificationChallenge.updateMany({
        where: { tenantId, claimCustomerId: source.id },
        data: { claimCustomerId: null },
      });
      await tx.customerReturnCampaignRecipient.updateMany({
        where: { tenantId, customerId: source.id },
        data: { customerId: target.id },
      });
      // Os grupos são recalculados a partir dos pedidos; o retrato antigo sai.
      await tx.customerRelationshipSnapshot.deleteMany({
        where: { tenantId, customerId: { in: [source.id, target.id] } },
      });

      const profiles = profilesReady
        ? await tx.customerProfile.findMany({
            where: { customerId: { in: [source.id, target.id] } },
          })
        : [];
      const targetProfile = profiles.find((row) => row.customerId === target.id);
      const sourceProfile = profiles.find((row) => row.customerId === source.id);
      if (sourceProfile) {
        const note =
          [targetProfile?.note, sourceProfile.note].filter(Boolean).join('\n').slice(0, 500) ||
          null;
        const tags = normalizeCustomerTags([...(targetProfile?.tags ?? []), ...sourceProfile.tags]);
        const blocked = targetProfile?.blockedAt ?? sourceProfile.blockedAt;
        await tx.customerProfile.delete({ where: { customerId: source.id } });
        await tx.customerProfile.upsert({
          where: { customerId: target.id },
          create: {
            tenantId,
            customerId: target.id,
            note,
            tags,
            blockedAt: blocked,
            blockedReason: targetProfile?.blockedReason ?? sourceProfile.blockedReason,
            updatedById: context.session.userId,
          },
          update: {
            note,
            tags,
            blockedAt: blocked,
            blockedReason: targetProfile?.blockedReason ?? sourceProfile.blockedReason,
            updatedById: context.session.userId,
          },
        });
      }

      const moveIdentity = !target.consumerIdentityId && source.consumerIdentityId;
      const sourceLink = moveIdentity
        ? await tx.customer.findUnique({
            where: { id: source.id },
            select: { consumerIdentityLinkedAt: true, consumerIdentityLinkProof: true },
          })
        : null;
      await tx.customer.delete({ where: { id: source.id } });
      const lastOrder = await tx.order.findFirst({
        where: { tenantId, customerId: target.id },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      await tx.customer.update({
        where: { id: target.id },
        data: {
          lastOrderAt: lastOrder?.createdAt ?? null,
          ...(moveIdentity
            ? {
                consumerIdentityId: source.consumerIdentityId,
                consumerIdentityLinkedAt: sourceLink?.consumerIdentityLinkedAt ?? new Date(),
                consumerIdentityLinkProof: sourceLink?.consumerIdentityLinkProof ?? null,
              }
            : {}),
        },
      });
      await createAuditLog(
        {
          tenantId,
          storeId: context.store.id,
          userId: context.session.userId,
          action: 'UPDATE',
          entity: 'Customer',
          entityId: target.id,
          metadata: { change: 'customers_merged', mergedCustomerId: source.id },
        },
        tx,
      );
    },
    { timeout: 20_000 },
  );
  await creditMergedOrders(tenantId, targetId);
}

/**
 * Pedidos que vieram da outra ficha passam a valer ponto, na cartela de cada loja. As
 * fichas já estão juntas: uma falha aqui não desfaz isso, e a próxima entrada do cliente
 * na conta conta o que faltou.
 */
async function creditMergedOrders(tenantId: string, customerId: string) {
  try {
    const stores = await getDb().order.findMany({
      where: {
        tenantId,
        customerId,
        status: 'DELIVERED',
        loyaltyContribution: null,
        customer: { consumerIdentityId: { not: null } },
      },
      distinct: ['storeId'],
      select: { storeId: true },
    });
    for (const { storeId } of stores) {
      await getDb().$transaction(
        (tx) => processClaimedDeliveredOrders(tx, { tenantId, storeId, customerId }),
        { timeout: 20_000 },
      );
    }
  } catch (error) {
    console.error('[LOYALTY_MERGE_CREDIT_FAILED]', {
      tenantId,
      error: error instanceof Error ? error.message.slice(0, 500) : 'unknown',
    });
  }
}

const EXPORT_LIMIT = 5000;

const segmentLabels: Record<string, string> = {
  NEW: 'Novo',
  RETURNING: 'Voltou a pedir',
  RECURRING: 'Recorrente',
  FREQUENT: 'Frequente',
  COOLING: 'Está sumindo',
  INACTIVE: 'Não pede há tempo',
  RECOVERED: 'Voltou',
};

/** Exporta a lista (com os filtros da tela) e registra quem exportou. */
export async function exportCustomersCsvRows(input: CustomerListInput = {}) {
  const context = await requireCustomersContext();
  const parsedSegment = customerRelationshipFilterSchema.safeParse(input.segment);
  const parsedSort = customerRelationshipSortSchema.safeParse(input.sort);
  const relationshipEnabled = Boolean(context.store.entitlement?.customerRelationshipEnabled);
  const filters = input.filters ?? {};
  const rows = await queryClassifiedCustomers(context, {
    search: input.search?.trim().slice(0, 80) ?? '',
    segment: relationshipEnabled && parsedSegment.success ? parsedSegment.data : 'ALL',
    sort: parsedSort.success ? parsedSort.data : 'RECENT',
    filters,
    limit: EXPORT_LIMIT,
    offset: 0,
  });
  await createAuditLog({
    tenantId: context.session.tenantId,
    storeId: context.store.id,
    userId: context.session.userId,
    action: 'DATA_EXPORTED',
    entity: 'Customer',
    entityId: context.store.id,
    metadata: {
      export: 'customers_csv',
      rows: rows.length,
      filtered: hasCustomerListFilters(filters) || Boolean(input.search),
    },
  });
  return {
    total: Number(rows[0]?.totalRows ?? 0),
    rows: rows.map((row) => {
      const completedOrders = Number(row.completedOrders);
      const totalSpent = Number(row.totalSpent);
      return {
        name: row.name,
        phone: row.phone,
        completedOrders,
        totalSpent,
        averageTicket: completedOrders > 0 ? Math.round(totalSpent / completedOrders) : 0,
        lastOrderAt: row.lastOrderAt,
        segment: row.segment ? (segmentLabels[row.segment] ?? row.segment) : '',
      };
    }),
    timeZone: context.store.timeZone,
  };
}
