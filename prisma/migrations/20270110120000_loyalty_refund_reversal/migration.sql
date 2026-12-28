-- Reembolso tira o ponto da Fidelidade. Só acrescenta: nenhuma tabela atual muda,
-- e reembolsos anteriores não são mexidos.
BEGIN;

-- CreateEnum
CREATE TYPE "LoyaltyReversalOutcome" AS ENUM ('POINT_REMOVED', 'REWARD_SUSPENDED', 'KEPT');

-- CreateTable
CREATE TABLE "loyalty_contribution_reversals" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "contributionId" TEXT NOT NULL,
    "outcome" "LoyaltyReversalOutcome" NOT NULL,
    "cycleId" TEXT,
    "suspendedRewardId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_contribution_reversals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loyalty_reversals_store_created_idx" ON "loyalty_contribution_reversals"("tenantId", "storeId", "createdAt");

-- CreateIndex
CREATE INDEX "loyalty_reversals_cycle_idx" ON "loyalty_contribution_reversals"("cycleId");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_reversals_contribution_key" ON "loyalty_contribution_reversals"("contributionId", "tenantId", "storeId");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_reversals_suspended_reward_key" ON "loyalty_contribution_reversals"("suspendedRewardId", "tenantId", "storeId");

-- AddForeignKey
ALTER TABLE "loyalty_contribution_reversals" ADD CONSTRAINT "loyalty_contribution_reversals_contributionId_tenantId_sto_fkey" FOREIGN KEY ("contributionId", "tenantId", "storeId") REFERENCES "loyalty_contributions"("id", "tenantId", "storeId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_contribution_reversals" ADD CONSTRAINT "loyalty_contribution_reversals_cycleId_tenantId_storeId_fkey" FOREIGN KEY ("cycleId", "tenantId", "storeId") REFERENCES "loyalty_cycles"("id", "tenantId", "storeId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_contribution_reversals" ADD CONSTRAINT "loyalty_contribution_reversals_suspendedRewardId_tenantId__fkey" FOREIGN KEY ("suspendedRewardId", "tenantId", "storeId") REFERENCES "loyalty_rewards"("id", "tenantId", "storeId") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Lançamento definitivo: correção vira novo registro, nunca alteração.
CREATE FUNCTION loyalty_reversal_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Estorno da Fidelidade é definitivo.';
END $$;
CREATE TRIGGER loyalty_reversal_guard BEFORE UPDATE OR DELETE ON "loyalty_contribution_reversals"
  FOR EACH ROW EXECUTE FUNCTION loyalty_reversal_immutable();

ALTER TABLE "loyalty_contribution_reversals" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "loyalty_contribution_reversals" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "loyalty_contribution_reversals" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "loyalty_contribution_reversals" FROM authenticated;
  END IF;
END $$;
COMMIT;
