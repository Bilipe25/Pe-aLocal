-- Avisos no celular. Só acrescenta colunas e tabelas novas.
BEGIN;

-- AlterTable
ALTER TABLE "store_notifications" ADD COLUMN     "pushDueAt" TIMESTAMP(3),
ADD COLUMN     "pushRound" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "platform_announcements" ADD COLUMN     "pushEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "store_notification_deliveries" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "associationId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "status" "WebPushDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lockedAt" TIMESTAMP(3),
    "lockToken" UUID,
    "finishedAt" TIMESTAMP(3),
    "lastStatusCode" INTEGER,
    "lastError" VARCHAR(120),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "delivery" BOOLEAN NOT NULL,
    "payment" BOOLEAN NOT NULL,
    "billing" BOOLEAN NOT NULL,
    "reviews" BOOLEAN NOT NULL,
    "news" BOOLEAN NOT NULL,
    "muteWhenClosed" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("tenantId","userId")
);

-- CreateIndex
CREATE INDEX "store_notification_deliveries_status_availableAt_idx" ON "store_notification_deliveries"("status", "availableAt");

-- CreateIndex
CREATE INDEX "store_notification_deliveries_associationId_idx" ON "store_notification_deliveries"("associationId");

-- CreateIndex
CREATE UNIQUE INDEX "store_notification_deliveries_notificationId_associationId__key" ON "store_notification_deliveries"("notificationId", "associationId", "round");

-- CreateIndex
CREATE INDEX "store_notifications_pushDueAt_idx" ON "store_notifications"("pushDueAt");

-- AddForeignKey
ALTER TABLE "store_notification_deliveries" ADD CONSTRAINT "store_notification_deliveries_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "store_notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_notification_deliveries" ADD CONSTRAINT "store_notification_deliveries_associationId_fkey" FOREIGN KEY ("associationId") REFERENCES "store_staff_push_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "tenant_members"("tenantId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;


DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['store_notification_deliveries','notification_preferences'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON %I FROM anon',tbl); END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON %I FROM authenticated',tbl); END IF;
  END LOOP;
END $$;
COMMIT;
