-- Pix automático: apelido da conta Mercado Pago conectada, mostrado ao lojista
-- na tela de Pagamentos para ele conferir que conectou a conta certa.
-- Coluna opcional: nenhuma linha existente muda.
BEGIN;

ALTER TABLE "store_payment_provider_connections"
    ADD COLUMN "providerNickname" VARCHAR(100);

COMMIT;
