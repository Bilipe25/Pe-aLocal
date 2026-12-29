-- Somente contagem. O recibo aleatório identifica uma interação, nunca um cliente.
CREATE TABLE "menu_banner_taps" (
  "id" UUID PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "bannerId" TEXT NOT NULL,
  "kind" "MenuBannerKind" NOT NULL,
  "targetId" TEXT,
  "origin" "OrderOrigin" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "orderId" TEXT,
  CHECK ("origin" IN ('STOREFRONT', 'DINE_IN_QR')),
  CHECK (("kind" = 'NOTICE') = ("targetId" IS NULL)),
  CHECK ("kind" <> 'NOTICE' OR "orderId" IS NULL),
  FOREIGN KEY ("bannerId","tenantId","storeId") REFERENCES "store_banners"("id","tenantId","storeId") ON DELETE CASCADE,
  FOREIGN KEY ("orderId","tenantId","storeId") REFERENCES "orders"("id","tenantId","storeId")
);
CREATE UNIQUE INDEX "menu_banner_taps_bannerId_orderId_key" ON "menu_banner_taps" ("bannerId","orderId");
CREATE INDEX "menu_banner_taps_tenantId_storeId_bannerId_idx" ON "menu_banner_taps" ("tenantId","storeId","bannerId");
CREATE INDEX "menu_banner_taps_orderId_idx" ON "menu_banner_taps" ("orderId");
