import { Prisma } from '@prisma/client';

import { getDb } from '@/server/database/client';
import {
  IS_CANCELLED,
  IS_SALE,
  placedIn,
  type SalesWindow,
} from '@/server/repositories/store-sales.repository';

export interface ReportsQueryScope extends SalesWindow {
  timeZone: string;
}

export interface HourSeriesRow {
  key: string;
  orderCount: number;
  salesCents: bigint | number;
}

/** Hora do relógio da loja em que o pedido foi feito. */
function localTime(timeZone: string) {
  return Prisma.sql`(orders."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone})`;
}

/** Vendas de um dia da loja, hora a hora. */
export async function getReportsHourSeries(scope: ReportsQueryScope) {
  return getDb().$queryRaw<HourSeriesRow[]>(Prisma.sql`
    SELECT
      to_char(${localTime(scope.timeZone)}, 'YYYY-MM-DD"T"HH24:00') AS "key",
      COUNT(*)::integer AS "orderCount",
      COALESCE(SUM(orders."total"), 0)::bigint AS "salesCents"
    FROM "orders" AS orders
    WHERE ${placedIn(scope)} AND ${IS_SALE}
    GROUP BY 1
    ORDER BY 1 ASC
  `);
}

export interface ProductTrendRow {
  productId: string;
  name: string;
  currentQuantity: number;
  previousQuantity: number;
  currentCents: bigint | number;
}

export async function getReportsProductTrends(
  current: ReportsQueryScope,
  previous: ReportsQueryScope,
  limit = 25,
  ranking?: 'mais' | 'menos',
) {
  return getDb().$queryRaw<ProductTrendRow[]>(Prisma.sql`
    WITH scoped_items AS (
      SELECT
        items."productId" AS "productId",
        items."productName" AS "productName",
        items."quantity" AS "quantity",
        items."itemTotal" AS "itemTotal",
        orders."createdAt" AS "createdAt",
        CASE
          WHEN orders."createdAt" >= ${current.start}
            AND orders."createdAt" < ${current.end}
          THEN 'current'
          ELSE 'previous'
        END AS "period"
      FROM "order_items" AS items
      INNER JOIN "orders" AS orders ON orders."id" = items."orderId"
      WHERE orders."tenantId" = ${current.tenantId}
        AND orders."storeId" = ${current.storeId}
        AND (
          (orders."createdAt" >= ${current.start}
            AND orders."createdAt" < ${current.end})
          OR
          (orders."createdAt" >= ${previous.start}
            AND orders."createdAt" < ${previous.end})
        )
        AND ${IS_SALE}
    ), aggregated AS (
      SELECT
        "productId",
        (ARRAY_AGG(
          "productName"
          ORDER BY ("period" = 'current') DESC, "createdAt" DESC
        ))[1] AS "name",
        COALESCE(SUM("quantity") FILTER (WHERE "period" = 'current'), 0)::integer AS "currentQuantity",
        COALESCE(SUM("quantity") FILTER (WHERE "period" = 'previous'), 0)::integer AS "previousQuantity",
        COALESCE(SUM("itemTotal") FILTER (WHERE "period" = 'current'), 0)::bigint AS "currentCents"
      FROM scoped_items
      GROUP BY "productId"
    )
    SELECT "productId", "name", "currentQuantity", "previousQuantity", "currentCents"
    FROM aggregated
    ORDER BY ${ranking === 'menos' ? Prisma.sql`"currentQuantity" ASC` : ranking === 'mais' ? Prisma.sql`"currentQuantity" DESC` : Prisma.sql`GREATEST("currentQuantity","previousQuantity") DESC`}, "productId" ASC
    LIMIT ${limit}
  `);
}

/** Como estão no Catálogo os produtos que pararam de vender. Os arquivados não voltam. */
export async function getCatalogStatus(
  { tenantId, storeId }: Pick<ReportsQueryScope, 'tenantId' | 'storeId'>,
  productIds: string[],
) {
  return getDb().product.findMany({
    where: { tenantId, storeId, id: { in: productIds }, archivedAt: null },
    select: { id: true, isAvailable: true, isSoldOut: true },
  });
}

export interface NamedSalesRow {
  name: string;
  quantity: number;
  salesCents: bigint | number;
}

/**
 * Adicionais pagos mais vendidos. Cada produto tem a própria cópia do adicional, então a
 * soma é pelo nome. Tamanho e sabor são o próprio produto e ficam fora.
 */
export async function getReportsAddOns(scope: ReportsQueryScope, limit: number) {
  return getDb().$queryRaw<NamedSalesRow[]>(Prisma.sql`
    SELECT
      (ARRAY_AGG(options."optionName" ORDER BY orders."createdAt" DESC, options."id"))[1] AS "name",
      SUM(items."quantity")::integer AS "quantity",
      SUM(options."optionPrice"::bigint * items."quantity")::bigint AS "salesCents"
    FROM "orders" AS orders
    INNER JOIN "order_items" AS items ON items."orderId" = orders."id"
    INNER JOIN "order_item_options" AS options ON options."orderItemId" = items."id"
    LEFT JOIN "product_option_groups" AS groups ON groups."id" = options."groupId"
    WHERE ${placedIn(scope)} AND ${IS_SALE}
      AND options."optionPrice" > 0
      AND COALESCE(groups."kind", 'STANDARD') = 'STANDARD'
      AND COALESCE(groups."pricingMode", 'SUM') = 'SUM'
    GROUP BY LOWER(BTRIM(options."optionName"))
    ORDER BY "quantity" DESC, "salesCents" DESC, "name" ASC
    LIMIT ${limit}
  `);
}

/** Combos mais vendidos, pelo preço cobrado: itens e adicionais menos o desconto do combo. */
export async function getReportsCombos(scope: ReportsQueryScope, limit: number) {
  return getDb().$queryRaw<NamedSalesRow[]>(Prisma.sql`
    SELECT
      (ARRAY_AGG(combos."nameSnapshot" ORDER BY orders."createdAt" DESC, combos."id"))[1] AS "name",
      SUM(combos."quantity")::integer AS "quantity",
      SUM(contents."total" - combos."discountAmount")::bigint AS "salesCents"
    FROM "orders" AS orders
    INNER JOIN "order_offer_groups" AS combos ON combos."orderId" = orders."id"
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(items."itemTotal"), 0)::bigint AS "total"
      FROM "order_items" AS items
      WHERE items."offerGroupId" = combos."id"
    ) AS contents
    WHERE ${placedIn(scope)} AND ${IS_SALE}
    GROUP BY combos."sourceOfferIdSnapshot"
    ORDER BY "quantity" DESC, "salesCents" DESC, "name" ASC
    LIMIT ${limit}
  `);
}

export interface HourDistributionRow {
  hour: number;
  orderCount: number;
}

export async function getReportsHourDistribution(scope: ReportsQueryScope) {
  return getDb().$queryRaw<HourDistributionRow[]>(Prisma.sql`
    SELECT
      EXTRACT(HOUR FROM ${localTime(scope.timeZone)})::integer AS "hour",
      COUNT(*)::integer AS "orderCount"
    FROM "orders" AS orders
    WHERE ${placedIn(scope)} AND ${IS_SALE}
    GROUP BY 1
    ORDER BY "hour" ASC
  `);
}

export interface DurationRow {
  averageAcceptanceSeconds: number | null;
  acceptanceSampleSize: number;
  averagePreparationSeconds: number | null;
  preparationSampleSize: number;
}

/**
 * Tempo de aceite só conta pedidos que esperaram a loja: agendados (aceitos
 * com horas de antecedência) e lançados no PDV (já nascem aceitos) distorcem a média.
 */
const STARTED_AT = Prisma.sql`COALESCE(orders."operationalStartedAt", orders."createdAt")`;
const ACCEPTANCE_SAMPLE = Prisma.sql`orders."acceptedAt" >= ${STARTED_AT}
          AND orders."scheduledFor" IS NULL
          AND (orders."origin" IS NULL OR orders."origin"::text <> 'POS')`;
const PREPARATION_SAMPLE = Prisma.sql`orders."readyAt" >= orders."preparingAt"`;
const DURATIONS = Prisma.sql`
      AVG(EXTRACT(EPOCH FROM (orders."acceptedAt" - ${STARTED_AT}))) FILTER (
        WHERE ${ACCEPTANCE_SAMPLE}
      )::double precision AS "averageAcceptanceSeconds",
      COUNT(*) FILTER (WHERE ${ACCEPTANCE_SAMPLE})::integer AS "acceptanceSampleSize",
      AVG(EXTRACT(EPOCH FROM (orders."readyAt" - orders."preparingAt"))) FILTER (
        WHERE ${PREPARATION_SAMPLE}
      )::double precision AS "averagePreparationSeconds",
      COUNT(*) FILTER (WHERE ${PREPARATION_SAMPLE})::integer AS "preparationSampleSize"`;

export async function getReportsDurations(scope: ReportsQueryScope) {
  const rows = await getDb().$queryRaw<DurationRow[]>(Prisma.sql`
    SELECT ${DURATIONS}
    FROM "orders" AS orders
    WHERE ${placedIn(scope)}
  `);
  return (
    rows[0] ?? {
      averageAcceptanceSeconds: null,
      acceptanceSampleSize: 0,
      averagePreparationSeconds: null,
      preparationSampleSize: 0,
    }
  );
}

export interface HourDurationRow extends DurationRow {
  hour: number;
}

export async function getReportsDurationsByHour(scope: ReportsQueryScope) {
  return getDb().$queryRaw<HourDurationRow[]>(Prisma.sql`
    SELECT
      EXTRACT(HOUR FROM ${localTime(scope.timeZone)})::integer AS "hour",
      ${DURATIONS}
    FROM "orders" AS orders
    WHERE ${placedIn(scope)}
    GROUP BY 1
    ORDER BY "hour" ASC
  `);
}

export interface ModalityRow {
  modality: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  /** Para levar, lançado no PDV: a Cozinha também chama de Balcão. */
  counter: boolean;
  orderCount: number;
  cancelledOrders: number;
  salesCents: bigint | number;
}

export async function getReportsModalities(scope: ReportsQueryScope) {
  return getDb().$queryRaw<ModalityRow[]>(Prisma.sql`
    SELECT
      orders."modality",
      (orders."modality" = 'PICKUP' AND orders."origin" IS NOT DISTINCT FROM 'POS') AS "counter",
      COUNT(*) FILTER (WHERE ${IS_SALE})::integer AS "orderCount",
      COUNT(*) FILTER (WHERE ${IS_CANCELLED})::integer AS "cancelledOrders",
      COALESCE(SUM(orders."total") FILTER (WHERE ${IS_SALE}), 0)::bigint AS "salesCents"
    FROM "orders" AS orders
    WHERE ${placedIn(scope)}
    GROUP BY 1, 2
    ORDER BY 1, 2
  `);
}

export interface SlaCountsRow {
  attentionOrders: number;
  criticalOrders: number;
}

export async function getReportsSlaCounts(scope: ReportsQueryScope) {
  const rows = await getDb().$queryRaw<SlaCountsRow[]>(Prisma.sql`
    SELECT
      COUNT(DISTINCT alerts."orderId")::integer AS "attentionOrders",
      COUNT(DISTINCT alerts."orderId") FILTER (
        WHERE alerts."stage" = 'CRITICAL'
      )::integer AS "criticalOrders"
    FROM "order_operational_sla_alerts" AS alerts
    INNER JOIN "orders" AS orders
      ON orders."id" = alerts."orderId"
      AND orders."tenantId" = alerts."tenantId"
      AND orders."storeId" = alerts."storeId"
    WHERE alerts."tenantId" = ${scope.tenantId}
      AND alerts."storeId" = ${scope.storeId}
      AND orders."createdAt" >= ${scope.start}
      AND orders."createdAt" < ${scope.end}
  `);
  return rows[0] ?? { attentionOrders: 0, criticalOrders: 0 };
}

interface ProductSalesRow {
  quantity: number;
  revenueCents: bigint | number;
  orders: number;
}

/** Quantidade e valor vendido de um produto, nos mesmos pedidos que formam as Vendas. */
export async function getProductSales(scope: ReportsQueryScope, productId: string) {
  const rows = await getDb().$queryRaw<ProductSalesRow[]>(Prisma.sql`
    SELECT
      COALESCE(SUM(items."quantity"), 0)::integer AS "quantity",
      COALESCE(SUM(items."itemTotal"), 0)::bigint AS "revenueCents",
      COUNT(DISTINCT orders."id")::integer AS "orders"
    FROM "order_items" AS items
    INNER JOIN "orders" AS orders ON orders."id" = items."orderId"
    WHERE orders."tenantId" = ${scope.tenantId}
      AND orders."storeId" = ${scope.storeId}
      AND items."productId" = ${productId}
      AND orders."createdAt" >= ${scope.start}
      AND orders."createdAt" < ${scope.end}
      AND ${IS_SALE}
  `);
  const row = rows[0];
  return {
    quantity: Number(row?.quantity ?? 0),
    revenueCents: Number(row?.revenueCents ?? 0),
    orders: Number(row?.orders ?? 0),
  };
}
