BEGIN;

-- Quando o lojista foi avisado por push sobre o alerta de pagamento.
ALTER TABLE "payment_provider_alerts" ADD COLUMN "pushNotifiedAt" TIMESTAMP(3);

COMMIT;
