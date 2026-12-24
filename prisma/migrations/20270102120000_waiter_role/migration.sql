-- Garçom: papel novo e registros de auditoria. Só acrescenta; ninguém recebe o papel aqui.
-- Separada da próxima porque um valor novo de enum só pode ser usado depois do commit.
-- Aplicar ANTES do deploy.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TYPE "TenantRole" ADD VALUE IF NOT EXISTS 'WAITER';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DINING_SESSION_MERGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DINING_SESSION_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DINING_ITEMS_SERVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DINING_SERVICE_FEE_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DINING_BILL_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DINING_PAYMENT_REGISTERED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DINING_PAYMENT_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ORDER_ITEM_CANCELLED';

COMMIT;
