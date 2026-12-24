-- Equipe: quem levou o pedido.
-- Só acrescenta uma coluna vazia: pedidos antigos continuam sem entregador.
-- Aplicar ANTES do deploy.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE "orders" ADD COLUMN "courierId" TEXT;

CREATE INDEX "orders_courierId_status_dispatchedAt_idx"
  ON "orders"("courierId", "status", "dispatchedAt");

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_courierId_fkey"
  FOREIGN KEY ("courierId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
