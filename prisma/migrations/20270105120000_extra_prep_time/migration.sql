-- "Mais tempo": minutos somados ao prazo da loja e até quando valem. Vazios no normal.
ALTER TABLE "store_settings" ADD COLUMN "extraPrepMinutes" INTEGER,
ADD COLUMN "extraPrepUntil" TIMESTAMP(3);

-- Prazo mostrado ao cliente quando o pedido foi feito. O Pix online só conhece a
-- hora prometida quando o pagamento confirma, e precisa destes minutos até lá.
ALTER TABLE "orders" ADD COLUMN "promisedMinMinutes" INTEGER,
ADD COLUMN "promisedMaxMinutes" INTEGER;
