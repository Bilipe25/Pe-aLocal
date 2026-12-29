-- Contar para a Fidelidade os pedidos feitos pelo QR da mesa.
-- Começa desligado: quem já usa a Fidelidade continua igual até o dono ligar.
ALTER TABLE "loyalty_programs"
  ADD COLUMN "dineInEarningEnabled" BOOLEAN NOT NULL DEFAULT false;
