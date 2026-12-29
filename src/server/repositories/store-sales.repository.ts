import { Prisma } from '@prisma/client';

import type { StoreSales } from '@/domain/reports/store-sales';
import { getDb } from '@/server/database/client';

export interface StoreScope {
  tenantId: string;
  storeId: string;
}
export interface SalesWindow extends StoreScope {
  start: Date;
  end: Date;
}
type RawClient = Pick<Prisma.TransactionClient, '$queryRaw'>;

/** Pedido que conta como venda. Toda consulta de vendas usa esta condição. */
export const IS_SALE = Prisma.sql`(
  orders."status" NOT IN ('CANCELLED', 'AWAITING_PAYMENT')
  AND orders."paymentStatus" <> 'REFUNDED'
)`;

/** A mesma condição para as buscas do Prisma. Mudou uma, muda a outra. */
const SALE_WHERE = {
  status: { notIn: ['CANCELLED', 'AWAITING_PAYMENT'] },
  paymentStatus: { not: 'REFUNDED' },
} satisfies Prisma.OrderWhereInput;

/** Um Pix online que venceu sem pagamento nunca foi pedido: não é cancelamento. */
export const IS_CANCELLED = Prisma.sql`(
  orders."status" = 'CANCELLED'
  AND NOT (
    orders."operationalStartedAt" IS NULL
    AND (
      SELECT "payments"."provider" FROM "payments" WHERE "payments"."orderId" = orders."id"
    ) IS NOT NULL
  )
)`;

const IS_REFUNDED = Prisma.sql`(
  orders."status" <> 'CANCELLED' AND orders."paymentStatus" = 'REFUNDED'
)`;

/** Pedidos feitos no intervalo. Usa o índice (tenantId, storeId, createdAt, id). */
export function placedIn({ tenantId, storeId, start, end }: SalesWindow) {
  return Prisma.sql`orders."tenantId" = ${tenantId}
      AND orders."storeId" = ${storeId}
      AND orders."createdAt" >= ${start}
      AND orders."createdAt" < ${end}`;
}

type SalesRow = { [Key in keyof StoreSales]: bigint | number } & { slot: number };

function safeInteger(value: bigint | number) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new RangeError('Um valor somado das vendas excedeu o limite seguro.');
  }
  return parsed;
}

/**
 * Vendas de cada trecho, em uma consulta só. `starts` são os inícios em ordem; cada trecho
 * vai até o início do seguinte e o último, até `end`. Trecho sem pedido não volta.
 */
export async function querySales(
  scope: StoreScope,
  starts: readonly Date[],
  end: Date,
  client: RawClient = getDb(),
): Promise<Map<number, StoreSales>> {
  const start = starts[0];
  if (!start || start >= end) return new Map();
  // O banco guarda UTC sem fuso: o texto vai sem o "Z" para não ser convertido. O SELECT em
  // volta da lista faz o banco convertê-la uma vez só, e não de novo a cada pedido.
  const edges = starts.map((instant) => instant.toISOString().slice(0, -1));
  const rows = await client.$queryRaw<SalesRow[]>(Prisma.sql`
    SELECT
      (width_bucket(orders."createdAt", (SELECT ${edges}::text[]::timestamp[])) - 1)::integer AS "slot",
      COUNT(*) FILTER (WHERE ${IS_SALE}) AS "orderCount",
      COALESCE(SUM(orders."total") FILTER (WHERE ${IS_SALE}), 0)::bigint AS "salesCents",
      COUNT(*) FILTER (WHERE ${IS_SALE} AND orders."status" = 'DELIVERED') AS "completedCount",
      COUNT(*) FILTER (WHERE ${IS_SALE} AND orders."paymentStatus" <> 'PAID') AS "pendingCount",
      COALESCE(SUM(orders."total") FILTER (
        WHERE ${IS_SALE} AND orders."paymentStatus" <> 'PAID'
      ), 0)::bigint AS "pendingCents",
      COUNT(*) FILTER (WHERE ${IS_CANCELLED}) AS "cancelledCount",
      COALESCE(SUM(orders."total") FILTER (WHERE ${IS_CANCELLED}), 0)::bigint AS "cancelledCents",
      COUNT(*) FILTER (WHERE ${IS_REFUNDED}) AS "refundedCount",
      COALESCE(SUM(orders."total") FILTER (WHERE ${IS_REFUNDED}), 0)::bigint AS "refundedCents"
    FROM "orders" AS orders
    WHERE ${placedIn({ ...scope, start, end })}
    GROUP BY 1
  `);
  return new Map(
    rows.map(({ slot, ...sales }) => [
      Number(slot),
      Object.fromEntries(
        Object.entries(sales).map(([key, value]) => [key, safeInteger(value)]),
      ) as unknown as StoreSales,
    ]),
  );
}

/** Vendas de um trecho só com os pedidos que passam nos filtros do Histórico. */
export async function sumSaleTotal(
  client: Pick<Prisma.TransactionClient, 'order'>,
  filters: Prisma.OrderWhereInput,
  { start, end }: { start: Date; end: Date },
) {
  const { _sum } = await client.order.aggregate({
    where: { AND: [filters, SALE_WHERE, { createdAt: { gte: start, lt: end } }] },
    _sum: { total: true },
  });
  return _sum.total ?? 0;
}

/** Primeiro pedido da loja: sem ele cobrindo o período anterior, não há comparação justa. */
export async function firstOrderAt({ tenantId, storeId }: StoreScope) {
  const first = await getDb().order.findFirst({
    where: { tenantId, storeId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { createdAt: true },
  });
  return first?.createdAt ?? null;
}
