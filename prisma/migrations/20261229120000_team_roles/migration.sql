-- Equipe: papéis Cozinha e Entregador. Só acrescenta; ninguém recebe os papéis novos aqui.
-- Separada da próxima porque um valor novo de enum só pode ser usado depois do commit.
-- Aplicar ANTES do deploy.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TYPE "TenantRole" ADD VALUE IF NOT EXISTS 'KITCHEN';
ALTER TYPE "TenantRole" ADD VALUE IF NOT EXISTS 'COURIER';

COMMIT;
