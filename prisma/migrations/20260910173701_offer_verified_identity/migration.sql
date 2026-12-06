-- Additive migration generated with Prisma migrate diff, then hardened for private usage data.
-- No historical attribution: an order customer/phone does not prove an authenticated purchase.
BEGIN;
ALTER TABLE "store_offer_usages" ADD COLUMN "consumerIdentityId" TEXT;
CREATE INDEX "store_offer_usages_identity_quota_idx"
  ON "store_offer_usages"("tenantId", "storeId", "offerId", "consumerIdentityId", "status");
ALTER TABLE "store_offer_usages" ADD CONSTRAINT "store_offer_usages_consumerIdentityId_fkey"
  FOREIGN KEY ("consumerIdentityId") REFERENCES "consumer_identities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "store_offer_usages" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "store_offer_usages" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "store_offer_usages" FROM authenticated;
  END IF;
END $$;
COMMIT;
