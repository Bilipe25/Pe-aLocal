-- Cobrança do PedidoLocal para as lojas: configuração, planos, faturas e histórico.
-- Só acrescenta. Toda assinatura que já existe fica isenta (padrão da coluna),
-- e as criadas pelo aplicativo antigo durante o deploy também.
-- Aplicar ANTES do deploy.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE TYPE "StoreBillingSituation" AS ENUM ('EXEMPT', 'TRIAL', 'ACTIVE');
CREATE TYPE "StoreInvoiceKind" AS ENUM ('MONTHLY', 'EXTRA');
CREATE TYPE "StoreInvoiceStatus" AS ENUM ('PENDING', 'IN_REVIEW', 'PAID', 'CANCELLED');
CREATE TYPE "StoreInvoicePaymentMethod" AS ENUM ('PIX_MANUAL', 'OTHER');

CREATE TABLE "platform_billing_settings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "pixKeyType" "PixKeyType",
  "pixKey" VARCHAR(140),
  "pixRecipientName" VARCHAR(120),
  "trialDays" INTEGER NOT NULL DEFAULT 30,
  "firstInvoiceDays" INTEGER NOT NULL DEFAULT 3,
  "overdueDaysToPause" INTEGER NOT NULL DEFAULT 7,
  "invoiceLeadDays" INTEGER NOT NULL DEFAULT 7,
  "autoPauseEnabled" BOOLEAN NOT NULL DEFAULT false,
  "autoPauseEnabledOn" DATE,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "platform_billing_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "platform_billing_settings_single_row_check" CHECK ("id" = 'default'),
  CONSTRAINT "platform_billing_settings_days_check" CHECK (
    "trialDays" BETWEEN 0 AND 365
    AND "firstInvoiceDays" BETWEEN 0 AND 60
    AND "overdueDaysToPause" BETWEEN 1 AND 90
    AND "invoiceLeadDays" BETWEEN 0 AND 27
  ),
  CONSTRAINT "platform_billing_settings_auto_pause_check" CHECK (
    NOT "autoPauseEnabled" OR "autoPauseEnabledOn" IS NOT NULL
  )
);

CREATE TABLE "platform_plans" (
  "id" TEXT NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "monthlyPriceCents" INTEGER,
  "featurePlanKey" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "platform_plans_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "platform_plans_price_check" CHECK ("monthlyPriceCents" > 0),
  CONSTRAINT "platform_plans_feature_plan_check" CHECK (
    "featurePlanKey" IN ('ESSENTIAL', 'PROFESSIONAL', 'COMPLETE')
  )
);

-- No máximo um plano padrão.
CREATE UNIQUE INDEX "platform_plans_single_default_key"
  ON "platform_plans"("isDefault") WHERE "isDefault";

-- Valor e chave Pix ficam vazios de propósito: quem preenche é o Super Admin.
INSERT INTO "platform_billing_settings" ("id", "updatedAt") VALUES ('default', CURRENT_TIMESTAMP);
INSERT INTO "platform_plans" ("id", "name", "isDefault", "updatedAt")
VALUES ('monthly', 'Mensal', true, CURRENT_TIMESTAMP);

ALTER TABLE "store_subscriptions"
  ADD COLUMN "billingSituation" "StoreBillingSituation" NOT NULL DEFAULT 'EXEMPT',
  ADD COLUMN "planId" TEXT,
  ADD COLUMN "agreedPriceCents" INTEGER,
  ADD COLUMN "trialStartsOn" DATE,
  ADD COLUMN "trialEndsOn" DATE,
  ADD COLUMN "billingDay" SMALLINT,
  ADD COLUMN "nextDueOn" DATE,
  ADD COLUMN "pausesOn" DATE,
  ADD CONSTRAINT "store_subscriptions_agreed_price_check" CHECK ("agreedPriceCents" > 0),
  ADD CONSTRAINT "store_subscriptions_billing_day_check" CHECK ("billingDay" BETWEEN 1 AND 31),
  ADD CONSTRAINT "store_subscriptions_trial_check" CHECK ("trialEndsOn" >= "trialStartsOn"),
  -- Quem é cobrado precisa ter as datas; quem é isento nunca tem data de pausa.
  ADD CONSTRAINT "store_subscriptions_situation_check" CHECK (
    CASE "billingSituation"
      WHEN 'EXEMPT' THEN "pausesOn" IS NULL
      WHEN 'TRIAL' THEN "trialStartsOn" IS NOT NULL AND "trialEndsOn" IS NOT NULL
        AND "billingDay" IS NOT NULL AND "nextDueOn" IS NOT NULL
      ELSE "billingDay" IS NOT NULL AND "nextDueOn" IS NOT NULL
    END
  );

CREATE INDEX "store_subscriptions_planId_idx" ON "store_subscriptions"("planId");
CREATE INDEX "store_subscriptions_billingSituation_nextDueOn_idx"
  ON "store_subscriptions"("billingSituation", "nextDueOn");
ALTER TABLE "store_subscriptions" ADD CONSTRAINT "store_subscriptions_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "platform_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "store_invoices" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "kind" "StoreInvoiceKind" NOT NULL,
  "periodKey" VARCHAR(7),
  "description" VARCHAR(200),
  "amountCents" INTEGER NOT NULL,
  "dueOn" DATE NOT NULL,
  "extendedUntil" DATE,
  "status" "StoreInvoiceStatus" NOT NULL DEFAULT 'PENDING',
  "reportedAt" TIMESTAMP(3),
  "reportedById" TEXT,
  "paymentMethod" "StoreInvoicePaymentMethod",
  "paidOn" DATE,
  "confirmedAt" TIMESTAMP(3),
  "confirmedById" TEXT,
  "externalProvider" VARCHAR(40),
  "externalPaymentId" VARCHAR(120),
  "cancelledAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "store_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "store_invoices_amount_check" CHECK ("amountCents" > 0),
  -- A mensal sempre tem mês; a avulsa nunca ocupa o mês da mensal.
  CONSTRAINT "store_invoices_period_check" CHECK (
    CASE "kind"
      WHEN 'MONTHLY' THEN "periodKey" IS NOT NULL
        AND "periodKey" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
      ELSE "periodKey" IS NULL
    END
  ),
  CONSTRAINT "store_invoices_status_check" CHECK (
    CASE "status"
      WHEN 'IN_REVIEW' THEN "reportedAt" IS NOT NULL
      WHEN 'PAID' THEN "paidOn" IS NOT NULL AND "confirmedAt" IS NOT NULL
        AND "paymentMethod" IS NOT NULL
      WHEN 'CANCELLED' THEN "cancelledAt" IS NOT NULL
      ELSE true
    END
  ),
  CONSTRAINT "store_invoices_external_payment_check" CHECK (
    ("externalProvider" IS NULL) = ("externalPaymentId" IS NULL)
  )
);

-- Uma fatura por loja e mês, contando a cancelada: a tarefa não recria o que foi cancelado.
CREATE UNIQUE INDEX "store_invoices_storeId_periodKey_key"
  ON "store_invoices"("storeId", "periodKey");
CREATE UNIQUE INDEX "store_invoices_externalProvider_externalPaymentId_key"
  ON "store_invoices"("externalProvider", "externalPaymentId");
CREATE UNIQUE INDEX "store_invoices_id_storeId_tenantId_key"
  ON "store_invoices"("id", "storeId", "tenantId");
CREATE INDEX "store_invoices_storeId_tenantId_dueOn_idx"
  ON "store_invoices"("storeId", "tenantId", "dueOn");
CREATE INDEX "store_invoices_status_dueOn_idx" ON "store_invoices"("status", "dueOn");
CREATE INDEX "store_invoices_reportedById_idx" ON "store_invoices"("reportedById");
CREATE INDEX "store_invoices_confirmedById_idx" ON "store_invoices"("confirmedById");

CREATE TABLE "store_billing_events" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "invoiceId" TEXT,
  "type" VARCHAR(60) NOT NULL,
  "actorId" TEXT,
  "metadata" JSONB,
  "dedupeKey" VARCHAR(160),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "store_billing_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "store_billing_events_dedupeKey_key" ON "store_billing_events"("dedupeKey");
CREATE INDEX "store_billing_events_storeId_tenantId_createdAt_idx"
  ON "store_billing_events"("storeId", "tenantId", "createdAt");
CREATE INDEX "store_billing_events_invoiceId_createdAt_idx"
  ON "store_billing_events"("invoiceId", "createdAt");
CREATE INDEX "store_billing_events_actorId_idx" ON "store_billing_events"("actorId");
CREATE INDEX "platform_billing_settings_updatedById_idx"
  ON "platform_billing_settings"("updatedById");

ALTER TABLE "platform_billing_settings" ADD CONSTRAINT "platform_billing_settings_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- RESTRICT: loja com fatura não pode ser apagada.
ALTER TABLE "store_invoices" ADD CONSTRAINT "store_invoices_storeId_tenantId_fkey"
  FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "store_invoices" ADD CONSTRAINT "store_invoices_reportedById_fkey"
  FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "store_invoices" ADD CONSTRAINT "store_invoices_confirmedById_fkey"
  FOREIGN KEY ("confirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "store_billing_events" ADD CONSTRAINT "store_billing_events_storeId_tenantId_fkey"
  FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "store_billing_events" ADD CONSTRAINT "store_billing_events_invoiceId_storeId_tenantId_fkey"
  FOREIGN KEY ("invoiceId", "storeId", "tenantId")
  REFERENCES "store_invoices"("id", "storeId", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "store_billing_events" ADD CONSTRAINT "store_billing_events_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Mesmo padrão das outras tabelas privadas: só o servidor acessa.
ALTER TABLE "platform_billing_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "platform_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_billing_events" ENABLE ROW LEVEL SECURITY;

COMMIT;
