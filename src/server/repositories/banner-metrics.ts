import 'server-only';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { getDb } from '@/server/database/client';
import type { BannerScope } from './menu-banner.repository';

// Marca de atualização pública, sem expor a versão administrativa.
export function tapTag(id: string, version: number) {
  return createHash('sha256')
    .update(id + ':' + version)
    .digest('hex');
}

export function metricsEnabled() {
  return process.env.MENU_BANNER_METRICS_READY === 'true';
}

// A versão e o destino vêm do banner vigente. Um recibo por toque, sem sessão ou dados do comprador.
export async function saveTap(
  scope: BannerScope,
  bannerId: string,
  version: number,
  table: boolean,
) {
  const id = crypto.randomUUID();
  const inserted = await getDb().$executeRaw`
    INSERT INTO menu_banner_taps (id,"tenantId","storeId","bannerId",kind,"targetId",origin)
    SELECT ${id}::uuid,"tenantId","storeId",id,kind,
      CASE kind WHEN 'PRODUCT' THEN "productId" WHEN 'OFFER' THEN "offerId" WHEN 'COUPON' THEN "couponId" END,
      ${table ? 'DINE_IN_QR' : 'STOREFRONT'}::"OrderOrigin"
    FROM store_banners
    WHERE "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId} AND id=${bannerId}
      AND version=${version} AND "isActive" AND "archivedAt" IS NULL AND "endsAt">CURRENT_TIMESTAMP`;
  return inserted ? id : null;
}

export async function linkOrder(scope: BannerScope, receipts: string[], token: string) {
  if (!receipts.length) return;
  // O cliente envia só os recibos e o token já emitido pelo checkout. O banco verifica o pedido.
  await getDb().$executeRaw`
    WITH matches AS (
      SELECT DISTINCT ON (t."bannerId") t.id, o.id AS oid
      FROM menu_banner_taps t JOIN orders o ON o."tenantId"=t."tenantId" AND o."storeId"=t."storeId"
        AND o.origin=t.origin
      WHERE t."tenantId"=${scope.tenantId} AND t."storeId"=${scope.storeId}
        AND t.id IN (${Prisma.join(receipts.map((id) => Prisma.sql`${id}::uuid`))})
        AND t."orderId" IS NULL AND o."publicToken"=${token} AND o."publicTokenExpiresAt">CURRENT_TIMESTAMP
        AND o."createdAt" BETWEEN t."createdAt" AND t."createdAt"+interval '30 minutes'
        AND CURRENT_TIMESTAMP <= t."createdAt"+interval '30 minutes' + interval '1 minute'
        AND NOT EXISTS (SELECT 1 FROM menu_banner_taps prev WHERE prev."bannerId"=t."bannerId" AND prev."orderId"=o.id)
        AND (
          (t.kind='PRODUCT' AND EXISTS (SELECT 1 FROM order_items i WHERE i."orderId"=o.id AND i."productId"=t."targetId" AND i.quantity>0))
          OR EXISTS (SELECT 1 FROM order_price_adjustments a
            WHERE a."tenantId"=t."tenantId" AND a."storeId"=t."storeId" AND a."orderId"=o.id
              AND a."sourceIdSnapshot"=t."targetId" AND a.amount>0 AND
              ((t.kind='OFFER' AND a."adjustmentType"='PRODUCT_PROMOTION') OR
               (t.kind='COUPON' AND a."adjustmentType"='COUPON' AND o."couponId"=t."targetId")))
        )
      ORDER BY t."bannerId", t."createdAt" DESC
    )
    UPDATE menu_banner_taps t SET "orderId"=m.oid FROM matches m WHERE t.id=m.id AND t."orderId" IS NULL`;
}

export async function bannerMetrics(scope: BannerScope) {
  if (!metricsEnabled()) return null;
  try {
    const rows = await getDb().$queryRaw<{ bannerId: string; taps: number; orders: number }[]>`
      SELECT t."bannerId", count(*)::int AS taps,
        (count(o.id) FILTER (WHERE o.status='DELIVERED' AND o."paymentStatus"='PAID'))::int AS orders
      FROM menu_banner_taps t LEFT JOIN orders o
        ON o.id=t."orderId" AND o."tenantId"=t."tenantId" AND o."storeId"=t."storeId"
      WHERE t."tenantId"=${scope.tenantId} AND t."storeId"=${scope.storeId}
      GROUP BY t."bannerId"`;
    return new Map(rows.map(({ bannerId, taps, orders }) => [bannerId, { taps, orders }]));
  } catch {
    return null;
  }
}
