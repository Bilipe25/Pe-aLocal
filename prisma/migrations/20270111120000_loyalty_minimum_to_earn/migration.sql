-- Valor mínimo, em centavos, para um pedido valer ponto na Fidelidade.
-- Zero mantém a regra atual: todo pedido entregue e pago vale ponto.
-- A cartela guarda o valor de quando começou: mudar a regra não atinge quem já acumula.
ALTER TABLE "loyalty_programs"
  ADD COLUMN "minimumEarningValue" INTEGER NOT NULL DEFAULT 0
  CONSTRAINT "loyalty_programs_minimum_earning_check" CHECK ("minimumEarningValue" >= 0);

ALTER TABLE "loyalty_cycles"
  ADD COLUMN "minimumEarningValue" INTEGER NOT NULL DEFAULT 0
  CONSTRAINT "loyalty_cycles_minimum_earning_check" CHECK ("minimumEarningValue" >= 0);
