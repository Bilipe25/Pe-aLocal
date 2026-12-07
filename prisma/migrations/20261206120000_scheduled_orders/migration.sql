-- Pedidos agendados: aditivo, sem backfill. Lojas começam com o recurso desligado.
BEGIN;
ALTER TABLE "store_settings"
  ADD COLUMN "schedulingEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "schedulingAllowWhileOpen" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "schedulingLeadMinutes" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN "schedulingMaxDaysAhead" INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN "schedulingSlotMinutes" INTEGER NOT NULL DEFAULT 30;

ALTER TABLE "store_settings"
  ADD CONSTRAINT "store_settings_scheduling_lead_minutes_check"
    CHECK ("schedulingLeadMinutes" BETWEEN 0 AND 1440),
  ADD CONSTRAINT "store_settings_scheduling_max_days_ahead_check"
    CHECK ("schedulingMaxDaysAhead" BETWEEN 0 AND 14),
  ADD CONSTRAINT "store_settings_scheduling_slot_minutes_check"
    CHECK ("schedulingSlotMinutes" IN (15, 30, 60));

ALTER TABLE "orders" ADD COLUMN "scheduledFor" TIMESTAMP(3);
CREATE INDEX "orders_storeId_scheduledFor_id_idx" ON "orders"("storeId", "scheduledFor", "id");
COMMIT;
