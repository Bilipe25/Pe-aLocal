-- Impressão automática de comandas: configuração por loja e uma linha por via
-- impressa. Só cria tabelas novas e liga o recurso nos planos que o incluem.
-- Aplicar ANTES do deploy: o aplicativo atual ignora as tabelas novas.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TYPE "OrderPrintCopy" AS ENUM ('KITCHEN', 'COURIER');
CREATE TYPE "OrderPrintStatus" AS ENUM ('CLAIMED', 'PRINTED', 'FAILED', 'DISMISSED');

CREATE TABLE "store_print_settings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "autoPrintEnabled" BOOLEAN NOT NULL DEFAULT false,
    "kitchenCopy" BOOLEAN NOT NULL DEFAULT true,
    "courierCopy" BOOLEAN NOT NULL DEFAULT true,
    "paperWidthMm" INTEGER NOT NULL DEFAULT 80,
    "autoPrintSince" TIMESTAMP(3),
    "stationId" TEXT,
    "stationName" VARCHAR(60),
    "stationSeenAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_print_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "store_print_settings_paper_check" CHECK ("paperWidthMm" IN (58, 80)),
    CONSTRAINT "store_print_settings_copy_check" CHECK ("kitchenCopy" OR "courierCopy"),
    CONSTRAINT "store_print_settings_since_check" CHECK (
      NOT "autoPrintEnabled" OR "autoPrintSince" IS NOT NULL
    )
);

CREATE UNIQUE INDEX "store_print_settings_storeId_key" ON "store_print_settings"("storeId");
CREATE UNIQUE INDEX "store_print_settings_storeId_tenantId_key"
  ON "store_print_settings"("storeId", "tenantId");

ALTER TABLE "store_print_settings" ADD CONSTRAINT "store_print_settings_storeId_tenantId_fkey"
  FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "order_print_jobs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "copy" "OrderPrintCopy" NOT NULL,
    "status" "OrderPrintStatus" NOT NULL DEFAULT 'CLAIMED',
    "stationId" TEXT,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "printedAt" TIMESTAMP(3),

    CONSTRAINT "order_print_jobs_pkey" PRIMARY KEY ("id")
);

-- A mesma via do mesmo pedido só pode ser reservada uma vez.
CREATE UNIQUE INDEX "order_print_jobs_orderId_copy_key" ON "order_print_jobs"("orderId", "copy");
CREATE INDEX "order_print_jobs_tenantId_storeId_status_claimedAt_idx"
  ON "order_print_jobs"("tenantId", "storeId", "status", "claimedAt");

ALTER TABLE "order_print_jobs" ADD CONSTRAINT "order_print_jobs_orderId_tenantId_storeId_fkey"
  FOREIGN KEY ("orderId", "tenantId", "storeId") REFERENCES "orders"("id", "tenantId", "storeId")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Mesmo padrão das outras tabelas privadas: só o servidor acessa.
ALTER TABLE "store_print_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_print_jobs" ENABLE ROW LEVEL SECURITY;

-- O recurso entrou no Profissional e no Completo. Sem isto, essas lojas passariam
-- a aparecer como "Personalizado" até alguém reaplicar o plano.
UPDATE "store_entitlements"
SET "orderPrintingEnabled" = true
WHERE "orderPrintingEnabled" = false
  AND "posEnabled"
  AND "kdsEnabled"
  AND "dineInQrEnabled"
  AND "combosPromotionsEnabled"
  AND "advancedReportsEnabled"
  AND "operationalSlaEnabled";

COMMIT;
