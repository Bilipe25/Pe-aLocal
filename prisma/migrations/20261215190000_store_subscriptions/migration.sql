-- Aditivo, sem backfill: lojas existentes ficam sem assinatura (gestão manual)
-- e continuam recebendo pedidos como hoje.
BEGIN;
CREATE TABLE "store_subscriptions" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "planKey" TEXT NOT NULL,
  "monthlyPriceCents" INTEGER NOT NULL,
  "trialEndsAt" TIMESTAMP(3),
  "paidThrough" TIMESTAMP(3),
  "lastPaymentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "store_subscriptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "store_subscriptions_plan_key_check"
    CHECK ("planKey" IN ('ESSENTIAL', 'PROFESSIONAL', 'COMPLETE')),
  CONSTRAINT "store_subscriptions_price_check" CHECK ("monthlyPriceCents" >= 0)
);

CREATE UNIQUE INDEX "store_subscriptions_storeId_key" ON "store_subscriptions"("storeId");
CREATE UNIQUE INDEX "store_subscriptions_storeId_tenantId_key"
  ON "store_subscriptions"("storeId", "tenantId");
CREATE INDEX "store_subscriptions_tenantId_idx" ON "store_subscriptions"("tenantId");

ALTER TABLE "store_subscriptions"
  ADD CONSTRAINT "store_subscriptions_storeId_tenantId_fkey"
  FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Tabela de servidor: o navegador nunca lê nem grava direto.
ALTER TABLE "store_subscriptions" ENABLE ROW LEVEL SECURITY;
COMMIT;
