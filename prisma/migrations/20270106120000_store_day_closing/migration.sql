-- Fechamento do dia. Só acrescenta: tabelas novas e duas colunas em payments.
BEGIN;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "refundMethod" "PaymentMethodType",
ADD COLUMN     "splitSettled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "store_closing_settings" (
    "storeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMP(3),
    CONSTRAINT "store_closing_settings_pkey" PRIMARY KEY ("storeId")
);

-- CreateTable
CREATE TABLE "store_days" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "openingCents" INTEGER,
    "openingById" TEXT,
    "openingAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "totalCents" INTEGER,
    "expectedCents" INTEGER,
    "countedCents" INTEGER,
    "note" VARCHAR(500),
    "snapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "store_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_day_lines" (
    "id" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "source" VARCHAR(24) NOT NULL,
    "sourceId" TEXT NOT NULL,
    "form" VARCHAR(8),
    "amountCents" INTEGER NOT NULL,
    "courierCents" INTEGER NOT NULL DEFAULT 0,
    "refunded" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "store_day_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_cash_movements" (
    "id" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "direction" VARCHAR(3) NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "shiftId" TEXT,
    "reversesId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "store_cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_day_adjustments" (
    "id" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "target" VARCHAR(8) NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "store_day_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "store_closing_settings_tenantId_idx" ON "store_closing_settings"("tenantId");

-- CreateIndex
CREATE INDEX "store_days_tenantId_idx" ON "store_days"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "store_days_storeId_date_key" ON "store_days"("storeId", "date");

-- CreateIndex
CREATE INDEX "store_day_lines_dayId_source_idx" ON "store_day_lines"("dayId", "source");

-- CreateIndex
CREATE UNIQUE INDEX "store_day_lines_storeId_source_sourceId_key" ON "store_day_lines"("storeId", "source", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "store_cash_movements_reversesId_key" ON "store_cash_movements"("reversesId");

-- CreateIndex
CREATE INDEX "store_cash_movements_dayId_createdAt_idx" ON "store_cash_movements"("dayId", "createdAt");

-- CreateIndex
CREATE INDEX "store_cash_movements_shiftId_idx" ON "store_cash_movements"("shiftId");

-- CreateIndex
CREATE INDEX "store_day_adjustments_dayId_createdAt_idx" ON "store_day_adjustments"("dayId", "createdAt");

-- CreateIndex
CREATE INDEX "payments_paidAt_idx" ON "payments"("paidAt");

-- CreateIndex
CREATE INDEX "payments_refundedAt_idx" ON "payments"("refundedAt");

-- AddForeignKey
ALTER TABLE "store_closing_settings" ADD CONSTRAINT "store_closing_settings_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_days" ADD CONSTRAINT "store_days_storeId_tenantId_fkey" FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_day_lines" ADD CONSTRAINT "store_day_lines_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "store_days"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_cash_movements" ADD CONSTRAINT "store_cash_movements_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "store_days"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_day_adjustments" ADD CONSTRAINT "store_day_adjustments_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "store_days"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Pessoas citadas nos registros.
ALTER TABLE "store_days" ADD FOREIGN KEY ("openingById") REFERENCES users(id), ADD FOREIGN KEY ("closedById") REFERENCES users(id);
ALTER TABLE "store_cash_movements" ADD FOREIGN KEY ("createdById") REFERENCES users(id),
  ADD FOREIGN KEY ("storeId") REFERENCES stores(id),
  ADD FOREIGN KEY ("shiftId") REFERENCES "CourierShift"(id),
  ADD FOREIGN KEY ("reversesId") REFERENCES "store_cash_movements"(id);
ALTER TABLE "store_day_lines" ADD FOREIGN KEY ("storeId") REFERENCES stores(id);
ALTER TABLE "store_day_adjustments" ADD FOREIGN KEY ("createdById") REFERENCES users(id);

ALTER TABLE "store_days"
  ADD CHECK (date ~ '^\d{4}-\d{2}-\d{2}$'),
  ADD CHECK ("openingCents" >= 0),
  ADD CHECK ("countedCents" >= 0),
  -- Fechado por inteiro ou aberto: não existe meio fechamento.
  ADD CHECK (num_nonnulls("closedAt", "closedById", "endsAt", "totalCents", "expectedCents", "countedCents", snapshot) IN (0, 7)),
  ADD CHECK ("closedAt" IS NULL OR "openingCents" IS NOT NULL);
ALTER TABLE "store_cash_movements"
  ADD CHECK (direction IN ('IN', 'OUT')),
  ADD CHECK ("amountCents" > 0),
  ADD CHECK (length(trim(reason)) > 0);
ALTER TABLE "store_day_adjustments"
  ADD CHECK (target IN ('PIX', 'CARD', 'CASH', 'COUNTED')),
  ADD CHECK ("amountCents" <> 0),
  ADD CHECK (length(trim(reason)) > 0);

CREATE FUNCTION store_day_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Registro definitivo do fechamento. Lance um ajuste.';
END $$;
CREATE TRIGGER store_day_guard BEFORE UPDATE OR DELETE ON "store_days"
  FOR EACH ROW WHEN (OLD."closedAt" IS NOT NULL) EXECUTE FUNCTION store_day_immutable();
CREATE TRIGGER store_day_line_guard BEFORE UPDATE OR DELETE ON "store_day_lines"
  FOR EACH ROW EXECUTE FUNCTION store_day_immutable();
CREATE TRIGGER store_cash_movement_guard BEFORE UPDATE OR DELETE ON "store_cash_movements"
  FOR EACH ROW EXECUTE FUNCTION store_day_immutable();
CREATE TRIGGER store_day_adjustment_guard BEFORE UPDATE OR DELETE ON "store_day_adjustments"
  FOR EACH ROW EXECUTE FUNCTION store_day_immutable();

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['store_closing_settings','store_days','store_day_lines','store_cash_movements','store_day_adjustments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON %I FROM anon',tbl); END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON %I FROM authenticated',tbl); END IF;
  END LOOP;
END $$;
COMMIT;
