-- Generated with Prisma migrate diff. Additive, tenant-scoped association.
BEGIN;
ALTER TABLE "store_offers" ADD COLUMN "imageAssetId" TEXT;
CREATE INDEX "store_offers_imageAssetId_tenantId_storeId_idx" ON "store_offers"("imageAssetId", "tenantId", "storeId");
ALTER TABLE "store_offers" ADD CONSTRAINT "store_offers_imageAssetId_tenantId_storeId_fkey"
  FOREIGN KEY ("imageAssetId", "tenantId", "storeId") REFERENCES "store_assets"("id", "tenantId", "storeId") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
