-- Impressão de comandas: papel de cancelado, contagem de reimpressões e aviso no
-- celular quando a impressão para. Só acrescenta; a versão anterior continua funcionando.
-- Aplicar ANTES do deploy.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TYPE "OrderPrintCopy" ADD VALUE IF NOT EXISTS 'CANCELLATION';

ALTER TABLE "order_print_jobs" ADD COLUMN "printCount" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "store_print_settings" ADD COLUMN "stationAlertedAt" TIMESTAMP(3);

COMMIT;
