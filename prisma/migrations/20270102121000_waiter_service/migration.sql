-- Atendimento pelo garçom. Só acrescenta colunas opcionais (ou com padrão) e duas tabelas vazias.
-- Mesas abertas continuam abertas: só ficam sem número de pessoas e sem responsável.
-- As chaves da loja começam desligadas.
-- Aplicar ANTES do deploy: o aplicativo atual ignora o que é novo.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE TYPE "DiningSessionPaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED');

ALTER TABLE "store_settings" ADD COLUMN "serviceFeeBasisPoints" INTEGER NOT NULL DEFAULT 1000,
ADD COLUMN "serviceFeeEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "waiterCanReceivePayments" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "dining_table_sessions" ADD COLUMN "guestCount" INTEGER,
ADD COLUMN "mergedIntoSessionId" TEXT,
ADD COLUMN "openedById" TEXT,
ADD COLUMN "serviceFeeBasisPoints" INTEGER,
ADD COLUMN "serviceFeeCents" INTEGER,
ADD COLUMN "serviceFeeWaivedAt" TIMESTAMP(3),
ADD COLUMN "serviceFeeWaivedById" TEXT,
ADD COLUMN "splitCount" INTEGER,
ADD COLUMN "splitSettledCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "waiterId" TEXT;

ALTER TABLE "dining_table_service_requests" ADD COLUMN "requestedById" TEXT;

ALTER TABLE "order_items" ADD COLUMN "servedAt" TIMESTAMP(3),
ADD COLUMN "servedById" TEXT;

CREATE TABLE "dining_session_payments" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "diningTableSessionId" TEXT NOT NULL,
    "personNumber" INTEGER NOT NULL,
    "method" "PaymentMethodType" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "DiningSessionPaymentStatus" NOT NULL,
    "idempotencyKey" VARCHAR(80) NOT NULL,
    "createdById" TEXT,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dining_session_payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_item_cancellations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "itemTotal" INTEGER NOT NULL,
    "notes" TEXT,
    "options" JSONB NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "printClaimedAt" TIMESTAMP(3),

    CONSTRAINT "order_item_cancellations_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "dining_session_payments_tenantId_storeId_status_createdAt_idx" ON "dining_session_payments"("tenantId", "storeId", "status", "createdAt");
CREATE INDEX "dining_session_payments_createdById_idx" ON "dining_session_payments"("createdById");
CREATE INDEX "dining_session_payments_confirmedById_idx" ON "dining_session_payments"("confirmedById");
CREATE INDEX "dining_session_payments_cancelledById_idx" ON "dining_session_payments"("cancelledById");
CREATE UNIQUE INDEX "dining_session_payments_diningTableSessionId_idempotencyKey_key" ON "dining_session_payments"("diningTableSessionId", "idempotencyKey");
CREATE UNIQUE INDEX "order_item_cancellations_orderItemId_key" ON "order_item_cancellations"("orderItemId");
CREATE INDEX "order_item_cancellations_orderId_idx" ON "order_item_cancellations"("orderId");
CREATE INDEX "order_item_cancellations_tenantId_storeId_printClaimedAt_ca_idx" ON "order_item_cancellations"("tenantId", "storeId", "printClaimedAt", "cancelledAt");
CREATE INDEX "order_item_cancellations_cancelledById_idx" ON "order_item_cancellations"("cancelledById");
CREATE INDEX "dining_table_sessions_openedById_idx" ON "dining_table_sessions"("openedById");
CREATE INDEX "dining_table_sessions_waiterId_openedAt_idx" ON "dining_table_sessions"("waiterId", "openedAt");
CREATE INDEX "dining_table_sessions_mergedIntoSessionId_idx" ON "dining_table_sessions"("mergedIntoSessionId");
CREATE INDEX "dining_table_service_requests_requestedById_idx" ON "dining_table_service_requests"("requestedById");
ALTER TABLE "dining_table_sessions" ADD CONSTRAINT "dining_table_sessions_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dining_table_sessions" ADD CONSTRAINT "dining_table_sessions_waiterId_fkey" FOREIGN KEY ("waiterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dining_table_sessions" ADD CONSTRAINT "dining_table_sessions_serviceFeeWaivedById_fkey" FOREIGN KEY ("serviceFeeWaivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dining_table_sessions" ADD CONSTRAINT "dining_table_sessions_mergedIntoSessionId_fkey" FOREIGN KEY ("mergedIntoSessionId") REFERENCES "dining_table_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dining_session_payments" ADD CONSTRAINT "dining_session_payments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dining_session_payments" ADD CONSTRAINT "dining_session_payments_storeId_tenantId_fkey" FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dining_session_payments" ADD CONSTRAINT "dining_session_payments_diningTableSessionId_tenantId_stor_fkey" FOREIGN KEY ("diningTableSessionId", "tenantId", "storeId") REFERENCES "dining_table_sessions"("id", "tenantId", "storeId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dining_session_payments" ADD CONSTRAINT "dining_session_payments_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dining_session_payments" ADD CONSTRAINT "dining_session_payments_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dining_session_payments" ADD CONSTRAINT "dining_session_payments_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dining_table_service_requests" ADD CONSTRAINT "dining_table_service_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_servedById_fkey" FOREIGN KEY ("servedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "order_item_cancellations" ADD CONSTRAINT "order_item_cancellations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_item_cancellations" ADD CONSTRAINT "order_item_cancellations_storeId_tenantId_fkey" FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_item_cancellations" ADD CONSTRAINT "order_item_cancellations_orderId_tenantId_storeId_fkey" FOREIGN KEY ("orderId", "tenantId", "storeId") REFERENCES "orders"("id", "tenantId", "storeId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_item_cancellations" ADD CONSTRAINT "order_item_cancellations_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "store_settings" ADD CONSTRAINT "store_settings_service_fee_check"
  CHECK ("serviceFeeBasisPoints" BETWEEN 1 AND 3000);
ALTER TABLE "dining_table_sessions"
  ADD CONSTRAINT "dining_table_sessions_guest_count_check" CHECK ("guestCount" BETWEEN 1 AND 99),
  ADD CONSTRAINT "dining_table_sessions_split_count_check" CHECK ("splitCount" BETWEEN 1 AND 50),
  ADD CONSTRAINT "dining_table_sessions_service_fee_check" CHECK (
    ("serviceFeeBasisPoints" IS NULL OR "serviceFeeBasisPoints" BETWEEN 0 AND 3000)
    AND ("serviceFeeCents" IS NULL OR "serviceFeeCents" >= 0)
    AND "splitSettledCents" >= 0
  ),
  ADD CONSTRAINT "dining_table_sessions_merge_check" CHECK ("mergedIntoSessionId" <> "id");
ALTER TABLE "dining_session_payments"
  ADD CONSTRAINT "dining_session_payments_amount_check" CHECK ("amountCents" > 0),
  ADD CONSTRAINT "dining_session_payments_person_check" CHECK ("personNumber" BETWEEN 1 AND 99),
  ADD CONSTRAINT "dining_session_payments_method_check" CHECK ("method" IN ('PIX', 'CASH', 'CARD_IN_PERSON')),
  ADD CONSTRAINT "dining_session_payments_status_check" CHECK (
    ("status" <> 'CONFIRMED' OR "confirmedAt" IS NOT NULL)
    AND ("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL)
  );
ALTER TABLE "order_item_cancellations"
  ADD CONSTRAINT "order_item_cancellations_quantity_check" CHECK ("quantity" > 0),
  ADD CONSTRAINT "order_item_cancellations_reason_check" CHECK (length(btrim("reason")) >= 3);

-- Dois garçons nunca registram o pagamento da mesma pessoa.
CREATE UNIQUE INDEX "dining_session_payments_one_active_per_person"
  ON "dining_session_payments"("diningTableSessionId", "personNumber") WHERE "status" <> 'CANCELLED';

-- Mesmo padrão das outras tabelas privadas: só o servidor acessa.
ALTER TABLE "dining_session_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_item_cancellations" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "dining_session_payments", "order_item_cancellations" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "dining_session_payments", "order_item_cancellations" FROM authenticated;
  END IF;
END $$;

COMMIT;

-- Rollback: volte o aplicativo primeiro. As colunas e tabelas podem ficar, sem efeito.
