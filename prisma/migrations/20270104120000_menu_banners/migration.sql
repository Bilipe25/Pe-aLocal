-- Apenas adições. Nenhum banner antigo é convertido ou publicado.
CREATE TYPE "MenuBannerKind" AS ENUM ('OFFER', 'PRODUCT', 'COUPON', 'NOTICE');
ALTER TABLE "coupons" ADD COLUMN "isPublic" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "coupons_id_tenantId_storeId_key" ON "coupons" ("id", "tenantId", "storeId");

ALTER TABLE "store_banners"
  ADD COLUMN "kind" "MenuBannerKind",
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "archivedAt" TIMESTAMP(3),
  ADD COLUMN "badgeText" VARCHAR(24),
  ADD COLUMN "targetTenantId" TEXT,
  ADD COLUMN "targetStoreId" TEXT,
  ADD COLUMN "offerId" TEXT,
  ADD COLUMN "productId" TEXT,
  ADD COLUMN "couponId" TEXT,
  ADD CONSTRAINT "store_banners_menu_shape_check" CHECK (
    CASE WHEN "kind" IS NULL THEN
      num_nonnulls("offerId", "productId", "couponId", "targetTenantId", "targetStoreId", "badgeText") = 0
    ELSE
      "endsAt" IS NOT NULL AND "assetId" IS NULL AND "buttonText" IS NULL
      AND "destinationType" = 'NONE' AND "destinationValue" IS NULL
      AND ("archivedAt" IS NULL OR NOT "isActive")
      AND ("kind" = 'PRODUCT' OR "badgeText" IS NULL)
      AND ("kind" = 'OFFER' OR "offerId" IS NULL)
      AND ("kind" = 'COUPON' OR "couponId" IS NULL)
      AND ("kind" = 'PRODUCT' OR "productId" IS NULL)
      AND ("kind" <> 'NOTICE' OR (char_length("title") <= 60 AND "subtitle" IS NOT NULL
        AND char_length("subtitle") BETWEEN 1 AND 120))
      AND (
        -- Aviso ou referência removida por ON DELETE SET NULL.
        num_nonnulls("offerId", "productId", "couponId", "targetTenantId", "targetStoreId") = 0
        OR (num_nonnulls("offerId", "productId", "couponId") = 1
          AND "targetTenantId" IS NOT DISTINCT FROM "tenantId"
          AND "targetStoreId" IS NOT DISTINCT FROM "storeId")
      )
    END
  ),
  ADD CONSTRAINT "store_banners_offerId_targetTenantId_targetStoreId_fkey"
    FOREIGN KEY ("offerId", "targetTenantId", "targetStoreId")
    REFERENCES "store_offers" ("id", "tenantId", "storeId") ON DELETE SET NULL ON UPDATE NO ACTION,
  ADD CONSTRAINT "store_banners_productId_targetTenantId_targetStoreId_fkey"
    FOREIGN KEY ("productId", "targetTenantId", "targetStoreId")
    REFERENCES "products" ("id", "tenantId", "storeId") ON DELETE SET NULL ON UPDATE NO ACTION,
  ADD CONSTRAINT "store_banners_couponId_targetTenantId_targetStoreId_fkey"
    FOREIGN KEY ("couponId", "targetTenantId", "targetStoreId")
    REFERENCES "coupons" ("id", "tenantId", "storeId") ON DELETE SET NULL ON UPDATE NO ACTION;

CREATE INDEX "store_banners_offerId_idx" ON "store_banners" ("offerId");
CREATE INDEX "store_banners_productId_idx" ON "store_banners" ("productId");
CREATE INDEX "store_banners_couponId_idx" ON "store_banners" ("couponId");
