BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Na mesa o prato é servido antes da conta. A regra anterior só aceitava
-- DELIVERED com pagamento PAID, o que também impedia registrar o reembolso de um
-- pedido já entregue. A nova regra só amplia o que é aceito: pode ser aplicada
-- antes do deploy sem afetar a versão atual do aplicativo.
ALTER TABLE public.orders
  DROP CONSTRAINT "orders_dine_in_shape_check";

ALTER TABLE public.orders
  ADD CONSTRAINT "orders_dine_in_shape_check" CHECK (
    (
      "modality" = 'DINE_IN'
      AND "diningTableId" IS NOT NULL
      AND "diningTableLabelSnapshot" IS NOT NULL
      AND length(btrim("diningTableLabelSnapshot")) BETWEEN 1 AND 80
      AND (
        "origin" = 'POS'
        OR (
          "customerPhone" IS NULL
          AND "customerPhoneNormalized" IS NULL
          AND "changeFor" IS NULL
        )
      )
      AND "deliveryAddress" IS NULL
      AND "deliveryZoneName" IS NULL
      AND "deliveryPostalCode" IS NULL
      AND "deliveryStreet" IS NULL
      AND "deliveryNumber" IS NULL
      AND "deliveryComplement" IS NULL
      AND "deliveryNeighborhood" IS NULL
      AND "deliveryCity" IS NULL
      AND "deliveryState" IS NULL
      AND "deliveryReference" IS NULL
      AND "deliveryFee" = 0
      AND "paymentMethod" IN ('PIX', 'CASH', 'CARD_IN_PERSON')
      AND "status" <> 'OUT_FOR_DELIVERY'
      AND ("status" <> 'DELIVERED' OR "paymentStatus" <> 'CANCELLED')
    )
    OR
    (
      "modality" <> 'DINE_IN'
      AND "diningTableId" IS NULL
      AND "diningTableLabelSnapshot" IS NULL
      AND (
        "origin" = 'POS'
        OR (
          "customerPhone" IS NOT NULL
          AND "paymentMethod" <> 'CARD_IN_PERSON'
        )
      )
    )
  ) NOT VALID;

ALTER TABLE public.orders
  VALIDATE CONSTRAINT "orders_dine_in_shape_check";

COMMIT;

-- Rollback operacional: receba ou cancele os pedidos de mesa servidos e não
-- pagos (e trate os reembolsados) antes de restaurar a expressão anterior.
