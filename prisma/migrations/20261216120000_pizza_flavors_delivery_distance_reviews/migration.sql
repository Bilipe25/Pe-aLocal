-- Aditivo: valores padrão mantêm o comportamento atual (adicionais somados,
-- taxa por região de CEP). Sem backfill.
BEGIN;

-- Pizza de sabores: como o grupo de opções entra no preço.
CREATE TYPE "OptionGroupPricingMode" AS ENUM ('SUM', 'AVERAGE', 'HIGHEST');
ALTER TABLE "product_option_groups"
  ADD COLUMN "pricingMode" "OptionGroupPricingMode" NOT NULL DEFAULT 'SUM';

-- Taxa de entrega fixa ou por km.
CREATE TYPE "DeliveryFeeMode" AS ENUM ('ZONES', 'FIXED', 'DISTANCE');
ALTER TABLE "store_settings"
  ADD COLUMN "deliveryFeeMode" "DeliveryFeeMode" NOT NULL DEFAULT 'ZONES',
  ADD COLUMN "deliveryFixedFee" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveryBaseFee" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveryFeePerKm" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveryMaxDistanceMeters" INTEGER;
ALTER TABLE "store_settings"
  ADD CONSTRAINT "store_settings_delivery_fees_check"
    CHECK ("deliveryFixedFee" >= 0 AND "deliveryBaseFee" >= 0 AND "deliveryFeePerKm" >= 0),
  ADD CONSTRAINT "store_settings_delivery_max_distance_check"
    CHECK ("deliveryMaxDistanceMeters" IS NULL OR "deliveryMaxDistanceMeters" BETWEEN 100 AND 200000);

ALTER TABLE "store_addresses"
  ADD COLUMN "latitude" DOUBLE PRECISION,
  ADD COLUMN "longitude" DOUBLE PRECISION;

ALTER TABLE "customer_address_store_uses" ALTER COLUMN "deliveryZoneId" DROP NOT NULL;

ALTER TABLE "orders" ADD COLUMN "deliveryDistanceMeters" INTEGER;

CREATE TABLE "postal_code_geocodes" (
  "postalCode" CHAR(8) NOT NULL,
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "source" VARCHAR(40) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "postal_code_geocodes_pkey" PRIMARY KEY ("postalCode")
);

-- Avaliação do pedido.
CREATE TABLE "order_reviews" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "rating" INTEGER NOT NULL,
  "comment" VARCHAR(500),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_reviews_rating_check" CHECK ("rating" BETWEEN 1 AND 5)
);
CREATE UNIQUE INDEX "order_reviews_orderId_key" ON "order_reviews"("orderId");
CREATE INDEX "order_reviews_storeId_createdAt_idx" ON "order_reviews"("storeId", "createdAt");
ALTER TABLE "order_reviews"
  ADD CONSTRAINT "order_reviews_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tabelas de servidor: o navegador nunca lê nem grava direto.
ALTER TABLE "postal_code_geocodes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_reviews" ENABLE ROW LEVEL SECURITY;

COMMIT;
