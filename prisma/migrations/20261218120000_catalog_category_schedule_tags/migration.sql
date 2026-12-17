-- Aditivo: foto e horário da categoria, etiquetas e "serve N pessoas" no
-- produto. Valores padrão mantêm o comportamento atual. Sem backfill.
BEGIN;

ALTER TABLE "categories"
  ADD COLUMN "imageAssetId" TEXT,
  ADD COLUMN "availableWeekdays" "DayOfWeek"[] NOT NULL DEFAULT ARRAY[]::"DayOfWeek"[],
  ADD COLUMN "availableStartMinute" INTEGER,
  ADD COLUMN "availableEndMinuteExclusive" INTEGER;
ALTER TABLE "categories"
  ADD CONSTRAINT "categories_available_window_check" CHECK (
    ("availableStartMinute" IS NULL AND "availableEndMinuteExclusive" IS NULL)
    OR (
      "availableStartMinute" BETWEEN 0 AND 1439
      AND "availableEndMinuteExclusive" BETWEEN 0 AND 1439
      AND "availableStartMinute" <> "availableEndMinuteExclusive"
    )
  ),
  ADD CONSTRAINT "categories_imageAssetId_fkey"
    FOREIGN KEY ("imageAssetId") REFERENCES "store_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "categories_imageAssetId_idx" ON "categories"("imageAssetId");

CREATE TYPE "ProductTag" AS ENUM ('VEGAN', 'VEGETARIAN', 'GLUTEN_FREE', 'LACTOSE_FREE', 'SPICY');
ALTER TABLE "products"
  ADD COLUMN "tags" "ProductTag"[] NOT NULL DEFAULT ARRAY[]::"ProductTag"[],
  ADD COLUMN "servesPeople" INTEGER;
ALTER TABLE "products"
  ADD CONSTRAINT "products_serves_people_check"
    CHECK ("servesPeople" IS NULL OR "servesPeople" BETWEEN 1 AND 50);

COMMIT;
