-- Pix automático: guarda o pedido de cancelamento feito junto com um estorno
-- que o Mercado Pago ainda não confirmou. Quando o estorno é confirmado (pelo
-- webhook ou pela consulta), o pedido é cancelado com o motivo escolhido.
-- Colunas opcionais: nenhuma linha existente muda.
BEGIN;

ALTER TABLE "mercado_pago_payments"
    ADD COLUMN "cancelAfterRefundReasonCode" VARCHAR(64),
    ADD COLUMN "cancelAfterRefundNote" VARCHAR(500),
    ADD COLUMN "cancelAfterRefundRequestedById" TEXT,
    ADD COLUMN "cancelAfterRefundRequestedByName" VARCHAR(150),
    ADD COLUMN "cancelAfterRefundRequestedAt" TIMESTAMP(3);

COMMIT;
