-- Avisos do Super Admin para as lojas. Só acrescenta tabelas novas.
BEGIN;

-- CreateTable
CREATE TABLE "platform_announcements" (
    "id" TEXT NOT NULL,
    "type" VARCHAR(20) NOT NULL,
    "title" VARCHAR(60) NOT NULL,
    "message" VARCHAR(240) NOT NULL,
    "audience" VARCHAR(20) NOT NULL,
    "target" VARCHAR(40),
    "bannerUntil" TIMESTAMP(3),
    "status" VARCHAR(20) NOT NULL,
    "scheduledFor" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "requestKey" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_announcement_stores" (
    "announcementId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deliveredAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "firstReadAt" TIMESTAMP(3),

    CONSTRAINT "platform_announcement_stores_pkey" PRIMARY KEY ("announcementId","storeId")
);

-- CreateTable
CREATE TABLE "platform_announcement_dismissals" (
    "announcementId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dismissedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_announcement_dismissals_pkey" PRIMARY KEY ("announcementId","userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_announcements_requestKey_key" ON "platform_announcements"("requestKey");

-- CreateIndex
CREATE INDEX "platform_announcements_status_scheduledFor_idx" ON "platform_announcements"("status", "scheduledFor");

-- CreateIndex
CREATE INDEX "platform_announcements_createdAt_id_idx" ON "platform_announcements"("createdAt", "id");

-- CreateIndex
CREATE INDEX "platform_announcements_bannerUntil_idx" ON "platform_announcements"("bannerUntil");

-- CreateIndex
CREATE INDEX "platform_announcements_createdById_idx" ON "platform_announcements"("createdById");

-- CreateIndex
CREATE INDEX "platform_announcement_stores_storeId_firstReadAt_idx" ON "platform_announcement_stores"("storeId", "firstReadAt");

-- CreateIndex
CREATE INDEX "platform_announcement_dismissals_userId_idx" ON "platform_announcement_dismissals"("userId");

-- AddForeignKey
ALTER TABLE "platform_announcements" ADD CONSTRAINT "platform_announcements_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_announcement_stores" ADD CONSTRAINT "platform_announcement_stores_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "platform_announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_announcement_stores" ADD CONSTRAINT "platform_announcement_stores_storeId_tenantId_fkey" FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_announcement_dismissals" ADD CONSTRAINT "platform_announcement_dismissals_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "platform_announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_announcement_dismissals" ADD CONSTRAINT "platform_announcement_dismissals_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "platform_announcements" ADD CONSTRAINT "platform_announcements_type_check"
  CHECK ("type" IN ('NEWS', 'IMPORTANT', 'MAINTENANCE'));
ALTER TABLE "platform_announcements" ADD CONSTRAINT "platform_announcements_audience_check"
  CHECK ("audience" IN ('ALL', 'TRIAL', 'OVERDUE', 'CHOSEN'));
ALTER TABLE "platform_announcements" ADD CONSTRAINT "platform_announcements_status_check" CHECK (
  CASE "status"
    WHEN 'SCHEDULED' THEN "scheduledFor" IS NOT NULL AND "sentAt" IS NULL
    WHEN 'SENDING' THEN "sentAt" IS NOT NULL
    WHEN 'SENT' THEN "sentAt" IS NOT NULL
    WHEN 'CANCELLED' THEN "sentAt" IS NULL AND "endedAt" IS NOT NULL
    WHEN 'WITHDRAWN' THEN "sentAt" IS NOT NULL AND "endedAt" IS NOT NULL
    ELSE false
  END
);

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['platform_announcements','platform_announcement_stores','platform_announcement_dismissals'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON %I FROM anon',tbl); END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON %I FROM authenticated',tbl); END IF;
  END LOOP;
END $$;
COMMIT;
