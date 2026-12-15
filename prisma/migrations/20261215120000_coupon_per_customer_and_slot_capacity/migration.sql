-- Aditivo, sem backfill: null = sem limite, igual ao comportamento atual.
BEGIN;
ALTER TABLE "coupons" ADD COLUMN "maxUsesPerCustomer" INTEGER;
ALTER TABLE "coupons"
  ADD CONSTRAINT "coupons_max_uses_per_customer_check"
    CHECK ("maxUsesPerCustomer" IS NULL OR "maxUsesPerCustomer" >= 1);

ALTER TABLE "store_settings" ADD COLUMN "schedulingMaxOrdersPerSlot" INTEGER;
ALTER TABLE "store_settings"
  ADD CONSTRAINT "store_settings_scheduling_max_orders_per_slot_check"
    CHECK ("schedulingMaxOrdersPerSlot" IS NULL OR "schedulingMaxOrdersPerSlot" BETWEEN 1 AND 500);

COMMIT;
