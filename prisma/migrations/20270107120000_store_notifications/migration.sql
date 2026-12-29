-- Central de notificações (sininho). Só acrescenta tabelas novas.
BEGIN;

-- CreateTable
CREATE TABLE "store_notifications" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "dedupeKey" VARCHAR(160) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" VARCHAR(300),
    "refId" VARCHAR(80),
    "data" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedReason" VARCHAR(40),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_notification_reads" (
    "notificationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_notification_reads_pkey" PRIMARY KEY ("notificationId","userId")
);

-- CreateTable
CREATE TABLE "order_openings" (
    "orderId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "openedById" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_openings_pkey" PRIMARY KEY ("orderId")
);

-- CreateIndex
CREATE INDEX "store_notifications_storeId_resolvedAt_occurredAt_id_idx" ON "store_notifications"("storeId", "resolvedAt", "occurredAt", "id");

-- CreateIndex
CREATE INDEX "store_notifications_storeId_occurredAt_id_idx" ON "store_notifications"("storeId", "occurredAt", "id");

-- CreateIndex
CREATE INDEX "store_notifications_kind_resolvedAt_idx" ON "store_notifications"("kind", "resolvedAt");

-- CreateIndex
CREATE INDEX "store_notifications_occurredAt_idx" ON "store_notifications"("occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "store_notifications_storeId_dedupeKey_key" ON "store_notifications"("storeId", "dedupeKey");

-- CreateIndex
CREATE INDEX "store_notification_reads_userId_idx" ON "store_notification_reads"("userId");

-- CreateIndex
CREATE INDEX "order_openings_openedById_idx" ON "order_openings"("openedById");

-- CreateIndex
CREATE UNIQUE INDEX "order_openings_orderId_tenantId_storeId_key" ON "order_openings"("orderId", "tenantId", "storeId");

-- AddForeignKey
ALTER TABLE "store_notifications" ADD CONSTRAINT "store_notifications_storeId_tenantId_fkey" FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_notification_reads" ADD CONSTRAINT "store_notification_reads_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "store_notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_notification_reads" ADD CONSTRAINT "store_notification_reads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_openings" ADD CONSTRAINT "order_openings_orderId_tenantId_storeId_fkey" FOREIGN KEY ("orderId", "tenantId", "storeId") REFERENCES "orders"("id", "tenantId", "storeId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_openings" ADD CONSTRAINT "order_openings_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['store_notifications','store_notification_reads','order_openings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON %I FROM anon',tbl); END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON %I FROM authenticated',tbl); END IF;
  END LOOP;
END $$;
COMMIT;
