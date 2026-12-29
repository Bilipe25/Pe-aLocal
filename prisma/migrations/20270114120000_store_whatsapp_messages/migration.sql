-- Textos do lojista para o WhatsApp Business. Só acrescenta tabelas novas.
BEGIN;

-- CreateTable
CREATE TABLE "store_whatsapp_messages" (
    "storeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "customBefore" VARCHAR(500),
    "customAfter" VARCHAR(500),
    "activatedAt" TIMESTAMP(3),
    "activatedText" TEXT,
    "activatedStoreName" TEXT,
    "firstActivatedAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_whatsapp_messages_pkey" PRIMARY KEY ("storeId","kind")
);

-- CreateTable
CREATE TABLE "store_whatsapp_invite_dismissals" (
    "storeId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dismissedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_whatsapp_invite_dismissals_pkey" PRIMARY KEY ("storeId","userId")
);

-- CreateIndex
CREATE INDEX "store_whatsapp_messages_tenantId_storeId_idx" ON "store_whatsapp_messages"("tenantId", "storeId");

-- CreateIndex
CREATE INDEX "store_whatsapp_invite_dismissals_tenantId_storeId_idx" ON "store_whatsapp_invite_dismissals"("tenantId", "storeId");

-- CreateIndex
CREATE INDEX "store_whatsapp_invite_dismissals_userId_idx" ON "store_whatsapp_invite_dismissals"("userId");

-- AddForeignKey
ALTER TABLE "store_whatsapp_messages" ADD CONSTRAINT "store_whatsapp_messages_storeId_tenantId_fkey" FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_whatsapp_invite_dismissals" ADD CONSTRAINT "store_whatsapp_invite_dismissals_storeId_tenantId_fkey" FOREIGN KEY ("storeId", "tenantId") REFERENCES "stores"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_whatsapp_invite_dismissals" ADD CONSTRAINT "store_whatsapp_invite_dismissals_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "store_whatsapp_messages" ADD CONSTRAINT "store_whatsapp_messages_kind_check"
  CHECK ("kind" IN ('WELCOME', 'CLOSED', 'SHORTCUT'));
ALTER TABLE "store_whatsapp_messages" ADD CONSTRAINT "store_whatsapp_messages_custom_check"
  CHECK (("customBefore" IS NULL) = ("customAfter" IS NULL));
ALTER TABLE "store_whatsapp_messages" ADD CONSTRAINT "store_whatsapp_messages_activation_check" CHECK (
  ("activatedAt" IS NULL) = ("activatedText" IS NULL)
  AND ("activatedAt" IS NULL) = ("activatedStoreName" IS NULL)
  AND ("activatedAt" IS NULL OR "firstActivatedAt" IS NOT NULL)
);

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['store_whatsapp_messages','store_whatsapp_invite_dismissals'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON %I FROM anon',tbl); END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON %I FROM authenticated',tbl); END IF;
  END LOOP;
END $$;
COMMIT;
