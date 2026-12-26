BEGIN;
-- CreateTable
CREATE TABLE "CourierProgram" (
    "storeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "fee" INTEGER,

    CONSTRAINT "CourierProgram_pkey" PRIMARY KEY ("storeId")
);

-- CreateTable
CREATE TABLE "CourierLink" (
    "storeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "CourierLink_pkey" PRIMARY KEY ("storeId","userId")
);

-- CreateTable
CREATE TABLE "CourierShift" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "initial" INTEGER NOT NULL,
    "openedBy" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "CourierShift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourierStop" (
    "orderId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "position" INTEGER NOT NULL DEFAULT 0,
    "arrivedAt" TIMESTAMP(3),
    "issue" TEXT,
    "note" TEXT,
    "pendingId" TEXT,
    "dueAt" TIMESTAMP(3),
    "expectedVersion" INTEGER,
    "method" "PaymentMethodType",
    "tendered" INTEGER,
    "fee" INTEGER,

    CONSTRAINT "CourierStop_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "CourierReceipt" (
    "orderId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "original" "PaymentMethodType" NOT NULL,
    "method" "PaymentMethodType",
    "total" INTEGER NOT NULL,
    "tendered" INTEGER,
    "returned" INTEGER,
    "cash" INTEGER NOT NULL,
    "fee" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierReceipt_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "CourierSettlement" (
    "id" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "expected" INTEGER,
    "amount" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourierEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "orderId" TEXT,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CourierProgram_tenantId_idx" ON "CourierProgram"("tenantId");

-- CreateIndex
CREATE INDEX "CourierLink_userId_idx" ON "CourierLink"("userId");

-- CreateIndex
CREATE INDEX "CourierShift_tenantId_storeId_closedAt_idx" ON "CourierShift"("tenantId", "storeId", "closedAt");

-- CreateIndex
CREATE INDEX "CourierShift_userId_closedAt_idx" ON "CourierShift"("userId", "closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CourierStop_pendingId_key" ON "CourierStop"("pendingId");

-- CreateIndex
CREATE INDEX "CourierStop_shiftId_idx" ON "CourierStop"("shiftId");

-- CreateIndex
CREATE INDEX "CourierStop_dueAt_idx" ON "CourierStop"("dueAt");

-- CreateIndex
CREATE INDEX "CourierReceipt_shiftId_createdAt_idx" ON "CourierReceipt"("shiftId", "createdAt");

-- CreateIndex
CREATE INDEX "CourierSettlement_shiftId_createdAt_idx" ON "CourierSettlement"("shiftId", "createdAt");

-- CreateIndex
CREATE INDEX "CourierEvent_storeId_createdAt_idx" ON "CourierEvent"("storeId", "createdAt");

-- CreateIndex
CREATE INDEX "CourierEvent_orderId_idx" ON "CourierEvent"("orderId");

-- AddForeignKey
ALTER TABLE "CourierLink" ADD CONSTRAINT "CourierLink_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "CourierProgram"("storeId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourierStop" ADD CONSTRAINT "CourierStop_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CourierShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourierReceipt" ADD CONSTRAINT "CourierReceipt_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CourierShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourierSettlement" ADD CONSTRAINT "CourierSettlement_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CourierShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX courier_one_open_shift ON "CourierShift" ("userId") WHERE "closedAt" IS NULL;
CREATE UNIQUE INDEX courier_one_settlement ON "CourierSettlement" ("shiftId") WHERE expected IS NOT NULL;
ALTER TABLE "CourierProgram" ADD FOREIGN KEY ("storeId","tenantId") REFERENCES stores(id,"tenantId"), ADD CHECK (fee >= 0);
ALTER TABLE "CourierShift" ADD FOREIGN KEY ("storeId","tenantId") REFERENCES stores(id,"tenantId"), ADD FOREIGN KEY ("userId") REFERENCES users(id), ADD CHECK (initial >= 0);
ALTER TABLE "CourierLink" ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE "CourierStop" ADD FOREIGN KEY ("orderId") REFERENCES orders(id), ADD CHECK (("dueAt" IS NULL) = ("pendingId" IS NULL));
ALTER TABLE "CourierReceipt" ADD FOREIGN KEY ("orderId") REFERENCES orders(id), ADD CHECK (cash = 0 OR (method = 'CASH' AND cash = total)), ADD CHECK (tendered IS NULL OR (tendered >= total AND returned = tendered - total));
ALTER TABLE "CourierSettlement" ADD CHECK ((expected IS NOT NULL AND amount >= 0 AND expected = amount) OR length(trim(coalesce(note,''))) > 0);

CREATE FUNCTION courier_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Registro definitivo. Lance uma correção.';
END $$;
CREATE TRIGGER courier_settlement_guard BEFORE UPDATE OR DELETE ON "CourierSettlement" FOR EACH ROW EXECUTE FUNCTION courier_immutable();
CREATE TRIGGER courier_receipt_guard BEFORE UPDATE OR DELETE ON "CourierReceipt" FOR EACH ROW EXECUTE FUNCTION courier_immutable();

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['CourierProgram','CourierLink','CourierShift','CourierStop','CourierReceipt','CourierSettlement','CourierEvent'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON %I FROM anon',tbl); END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON %I FROM authenticated',tbl); END IF;
  END LOOP;
END $$;
COMMIT;
