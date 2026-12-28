-- Usar o prêmio da Fidelidade no balcão, pelo PDV.
-- Começa desligado: quem já usa a Fidelidade continua igual até o dono ligar.
ALTER TABLE "loyalty_programs"
  ADD COLUMN "counterRedemptionEnabled" BOOLEAN NOT NULL DEFAULT false;
