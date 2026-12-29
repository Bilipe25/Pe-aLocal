-- "Acabou hoje": data em que o adicional volta à venda. Vazio quando disponível.
ALTER TABLE "product_options" ADD COLUMN "unavailableUntil" TIMESTAMP(3);
