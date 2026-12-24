-- Equipe: convite por link e entrada com PIN. Só cria tabelas novas e vazias.
-- Nenhum código, link ou PIN é guardado: só os hashes.
-- Aplicar ANTES do deploy: o aplicativo atual ignora as tabelas novas.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE "team_invites" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "memberId" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "role" "TenantRole" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_invites_pkey" PRIMARY KEY ("id"),
    -- Dono e gerente entram sempre com e-mail e senha.
    CONSTRAINT "team_invites_role_check" CHECK ("role" NOT IN ('OWNER', 'MANAGER')),
    CONSTRAINT "team_invites_single_outcome_check" CHECK (
      "acceptedAt" IS NULL OR "canceledAt" IS NULL
    )
);

CREATE TABLE "team_pin_devices" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "deviceHash" TEXT NOT NULL,
    "pinHash" TEXT NOT NULL,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "sessionHash" TEXT,
    "sessionExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_pin_devices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "team_pin_devices_attempts_check" CHECK ("failedAttempts" BETWEEN 0 AND 5)
);

CREATE UNIQUE INDEX "team_invites_tokenHash_key" ON "team_invites"("tokenHash");
CREATE INDEX "team_invites_tenantId_createdAt_idx" ON "team_invites"("tenantId", "createdAt");
CREATE INDEX "team_invites_memberId_idx" ON "team_invites"("memberId");
CREATE INDEX "team_invites_createdById_idx" ON "team_invites"("createdById");
CREATE UNIQUE INDEX "team_pin_devices_memberId_key" ON "team_pin_devices"("memberId");
CREATE UNIQUE INDEX "team_pin_devices_deviceHash_key" ON "team_pin_devices"("deviceHash");
CREATE UNIQUE INDEX "team_pin_devices_sessionHash_key" ON "team_pin_devices"("sessionHash");

ALTER TABLE "team_invites" ADD CONSTRAINT "team_invites_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "team_invites" ADD CONSTRAINT "team_invites_memberId_fkey"
  FOREIGN KEY ("memberId") REFERENCES "tenant_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "team_invites" ADD CONSTRAINT "team_invites_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "team_pin_devices" ADD CONSTRAINT "team_pin_devices_memberId_fkey"
  FOREIGN KEY ("memberId") REFERENCES "tenant_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Mesmo padrão das outras tabelas privadas: só o servidor acessa.
ALTER TABLE "team_invites" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "team_pin_devices" ENABLE ROW LEVEL SECURITY;

COMMIT;
