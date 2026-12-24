-- Equipe: ajustes de permissão por pessoa, telefone, último acesso e remoção.
-- Só acrescenta colunas vazias: sem ajuste (NULL), vale o padrão do papel, como hoje.
-- Aplicar ANTES do deploy.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE "tenant_members"
  ADD COLUMN "canManageOrders" BOOLEAN,
  ADD COLUMN "canUsePos" BOOLEAN,
  ADD COLUMN "canCancelOrders" BOOLEAN,
  ADD COLUMN "canManageCatalog" BOOLEAN,
  ADD COLUMN "canViewReports" BOOLEAN,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "lastAccessAt" TIMESTAMP(3),
  ADD COLUMN "removedAt" TIMESTAMP(3);

-- Quem foi removido nunca pode estar com o acesso ativo.
ALTER TABLE "tenant_members"
  ADD CONSTRAINT "tenant_members_removed_is_inactive"
  CHECK ("removedAt" IS NULL OR "isActive" = false);

COMMIT;
