import { Prisma, type StoreAssetType } from '@prisma/client';

import { PUBLIC_TENANT_STATUSES } from '@/domain/tenants/public-visibility';
import { getDb } from '@/server/database/client';

const assetSelect = {
  id: true,
  tenantId: true,
  storeId: true,
  assetType: true,
  objectKey: true,
  mimeType: true,
  width: true,
  height: true,
  sizeBytes: true,
  altText: true,
  status: true,
  createdAt: true,
  deletedAt: true,
} satisfies Prisma.StoreAssetSelect;

export function listActiveStoreAssets(tenantId: string, storeId: string) {
  return getDb().storeAsset.findMany({
    where: { tenantId, storeId, status: 'ACTIVE', deletedAt: null },
    orderBy: [{ assetType: 'asc' }, { createdAt: 'desc' }],
    select: assetSelect,
  });
}

export function findScopedStoreAsset(tenantId: string, storeId: string, assetId: string) {
  return getDb().storeAsset.findFirst({
    where: { id: assetId, tenantId, storeId },
    select: assetSelect,
  });
}

/** Ids das imagens da loja, para limpar o cache público quando a loja muda de status. */
export async function listStoreAssetIds(storeId: string) {
  const assets = await getDb().storeAsset.findMany({
    where: { storeId, deletedAt: null },
    select: { id: true },
  });
  return assets.map((asset) => asset.id);
}

export function findPublicStoreAsset(assetId: string) {
  return getDb().storeAsset.findFirst({
    where: {
      id: assetId,
      status: 'ACTIVE',
      deletedAt: null,
      store: { isActive: true, tenant: { status: { in: [...PUBLIC_TENANT_STATUSES] } } },
    },
    select: {
      id: true,
      storeId: true,
      objectKey: true,
      mimeType: true,
      width: true,
      height: true,
      sizeBytes: true,
    },
  });
}

export async function isStoreAssetReferenced(
  tenantId: string,
  storeId: string,
  assetId: string,
): Promise<boolean> {
  const rows = await getDb().$queryRaw<{ referenced: boolean }[]>(Prisma.sql`
    SELECT EXISTS (
      SELECT 1
      FROM "store_customizations" customization
      WHERE customization."tenantId" = ${tenantId}
        AND customization."storeId" = ${storeId}
        AND (
          customization."publishedConfig"->'identity'->>'logoAssetId' = ${assetId}
          OR customization."publishedConfig"->'identity'->>'logoDarkAssetId' = ${assetId}
          OR customization."publishedConfig"->'identity'->>'coverAssetId' = ${assetId}
          OR customization."publishedConfig"->'identity'->>'faviconAssetId' = ${assetId}
          OR customization."publishedConfig"->'identity'->>'socialImageAssetId' = ${assetId}
          OR customization."publishedConfig" @> jsonb_build_object(
            'categoryImages', jsonb_build_array(jsonb_build_object('assetId', ${assetId}))
          )
          OR customization."draftConfig"->'identity'->>'logoAssetId' = ${assetId}
          OR customization."draftConfig"->'identity'->>'logoDarkAssetId' = ${assetId}
          OR customization."draftConfig"->'identity'->>'coverAssetId' = ${assetId}
          OR customization."draftConfig"->'identity'->>'faviconAssetId' = ${assetId}
          OR customization."draftConfig"->'identity'->>'socialImageAssetId' = ${assetId}
          OR customization."draftConfig" @> jsonb_build_object(
            'categoryImages', jsonb_build_array(jsonb_build_object('assetId', ${assetId}))
          )
        )
      UNION ALL
      SELECT 1
      FROM "store_customization_revisions" revision
      WHERE revision."tenantId" = ${tenantId}
        AND revision."storeId" = ${storeId}
        AND (
          revision."snapshot"->'identity'->>'logoAssetId' = ${assetId}
          OR revision."snapshot"->'identity'->>'logoDarkAssetId' = ${assetId}
          OR revision."snapshot"->'identity'->>'coverAssetId' = ${assetId}
          OR revision."snapshot"->'identity'->>'faviconAssetId' = ${assetId}
          OR revision."snapshot"->'identity'->>'socialImageAssetId' = ${assetId}
          OR revision."snapshot" @> jsonb_build_object(
            'categoryImages', jsonb_build_array(jsonb_build_object('assetId', ${assetId}))
          )
        )
      UNION ALL
      SELECT 1
      FROM "store_banners" banner
      WHERE banner."tenantId" = ${tenantId}
        AND banner."storeId" = ${storeId}
        AND banner."assetId" = ${assetId}
      UNION ALL
      SELECT 1
      FROM "products" product
      WHERE product."tenantId" = ${tenantId}
        AND product."storeId" = ${storeId}
        AND product."imageAssetId" = ${assetId}
      UNION ALL
      SELECT 1
      FROM "categories" category
      WHERE category."tenantId" = ${tenantId}
        AND category."storeId" = ${storeId}
        AND category."imageAssetId" = ${assetId}
      UNION ALL
      SELECT 1
      FROM "order_items" item
      INNER JOIN "orders" purchase_order
        ON purchase_order."id" = item."orderId"
      WHERE purchase_order."tenantId" = ${tenantId}
        AND purchase_order."storeId" = ${storeId}
        AND item."imageAssetId" = ${assetId}
      UNION ALL
      SELECT 1
      FROM "product_options" opt
      INNER JOIN "product_option_groups" opt_group ON opt_group."id" = opt."groupId"
      INNER JOIN "products" opt_product ON opt_product."id" = opt_group."productId"
      WHERE opt_product."tenantId" = ${tenantId}
        AND opt_product."storeId" = ${storeId}
        AND opt."imageAssetId" = ${assetId}
      UNION ALL
      SELECT 1 FROM "store_offers" offer
      WHERE offer."tenantId" = ${tenantId} AND offer."storeId" = ${storeId} AND offer."imageAssetId" = ${assetId}
    ) AS "referenced"
  `);
  return rows[0]?.referenced ?? false;
}

export function listGarbageCollectableAssets(before: Date, take: number) {
  return getDb().storeAsset.findMany({
    where: { status: 'DELETED', deletedAt: { lte: before } },
    orderBy: [{ deletedAt: 'asc' }, { id: 'asc' }],
    take,
    select: { id: true, tenantId: true, storeId: true, objectKey: true },
  });
}

export function hardDeleteStoreAsset(assetId: string) {
  return getDb().storeAsset.deleteMany({ where: { id: assetId, status: 'DELETED' } });
}

export type StoreAssetCreateInput = {
  id: string;
  tenantId: string;
  storeId: string;
  assetType: StoreAssetType;
  objectKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  altText: string;
  createdById: string;
};

export { assetSelect };
