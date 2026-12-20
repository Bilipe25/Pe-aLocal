-- Clientes (painel): anotação interna, marcadores e bloqueio por ficha, e
-- o tipo de auditoria para exportação de dados.
-- Tabela nova e separada de "customers": nenhuma consulta existente muda.
BEGIN;

CREATE TABLE "customer_profiles" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "note" VARCHAR(500),
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "blockedAt" TIMESTAMP(3),
    "blockedReason" VARCHAR(200),
    "blockedById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_profiles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_profiles_tags_check" CHECK (cardinality("tags") <= 8)
);

CREATE UNIQUE INDEX "customer_profiles_customerId_key" ON "customer_profiles"("customerId");
CREATE UNIQUE INDEX "customer_profiles_customerId_tenantId_key" ON "customer_profiles"("customerId", "tenantId");
CREATE INDEX "customer_profiles_tenantId_blockedAt_idx" ON "customer_profiles"("tenantId", "blockedAt");

ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_customerId_tenantId_fkey"
  FOREIGN KEY ("customerId", "tenantId") REFERENCES "customers"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Registro de quem exportou dados (ex.: lista de clientes em CSV).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DATA_EXPORTED';

-- Mesmo padrão das outras tabelas privadas: só o servidor acessa.
ALTER TABLE "customer_profiles" ENABLE ROW LEVEL SECURITY;

COMMIT;
