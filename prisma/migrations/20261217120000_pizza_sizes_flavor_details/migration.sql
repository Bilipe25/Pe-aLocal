-- Aditivo: tamanho da pizza, preço do sabor por tamanho, ingredientes e foto
-- do sabor. Valores padrão mantêm o comportamento atual. Sem backfill.
BEGIN;

CREATE TYPE "OptionGroupKind" AS ENUM ('STANDARD', 'SIZE');
ALTER TABLE "product_option_groups"
  ADD COLUMN "kind" "OptionGroupKind" NOT NULL DEFAULT 'STANDARD';

ALTER TABLE "product_options"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "imageAssetId" TEXT,
  ADD COLUMN "maxFlavors" INTEGER;
ALTER TABLE "product_options"
  ADD CONSTRAINT "product_options_max_flavors_check"
    CHECK ("maxFlavors" IS NULL OR "maxFlavors" BETWEEN 1 AND 8),
  ADD CONSTRAINT "product_options_imageAssetId_fkey"
    FOREIGN KEY ("imageAssetId") REFERENCES "store_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "product_options_imageAssetId_idx" ON "product_options"("imageAssetId");

CREATE TABLE "product_option_size_prices" (
  "id" TEXT NOT NULL,
  "optionId" TEXT NOT NULL,
  "sizeOptionId" TEXT NOT NULL,
  "price" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "product_option_size_prices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_option_size_prices_price_check" CHECK ("price" >= 0),
  CONSTRAINT "product_option_size_prices_optionId_fkey"
    FOREIGN KEY ("optionId") REFERENCES "product_options"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "product_option_size_prices_sizeOptionId_fkey"
    FOREIGN KEY ("sizeOptionId") REFERENCES "product_options"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "product_option_size_prices_optionId_sizeOptionId_key"
  ON "product_option_size_prices"("optionId", "sizeOptionId");
CREATE INDEX "product_option_size_prices_sizeOptionId_idx"
  ON "product_option_size_prices"("sizeOptionId");

-- Acesso só pelo servidor (mesma regra das demais tabelas).
ALTER TABLE "product_option_size_prices" ENABLE ROW LEVEL SECURITY;

COMMIT;
