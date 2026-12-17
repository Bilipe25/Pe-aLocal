-- Assistente de IA: registro de cada chamada ao provedor (cota diária por
-- loja, teto de gasto da conta e custo). Não guarda o texto enviado.
BEGIN;

CREATE TYPE "AiUsageStatus" AS ENUM ('SUCCESS', 'ERROR');

CREATE TABLE "ai_usage_events" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "userId" TEXT,
    "feature" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" "AiUsageStatus" NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "neurons" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_usage_events_counts_check" CHECK (
      "inputTokens" >= 0 AND "outputTokens" >= 0 AND "neurons" >= 0
      AND "costMicroUsd" >= 0 AND "latencyMs" >= 0
    )
);

CREATE INDEX "ai_usage_events_storeId_createdAt_idx" ON "ai_usage_events"("storeId", "createdAt");
CREATE INDEX "ai_usage_events_createdAt_idx" ON "ai_usage_events"("createdAt");

ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_storeId_tenantId_fkey"
  FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Tabela de servidor: o navegador nunca lê nem grava direto.
ALTER TABLE "ai_usage_events" ENABLE ROW LEVEL SECURITY;

COMMIT;
