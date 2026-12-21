import { config } from 'dotenv';
config({ path: '.env.local', quiet: true });
import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL });
await c.connect();
console.log((await c.query(`select m."providerOrderId", m."creationStatus", m."lastErrorCode", m."createdAt", o."orderNumber", o.status, o."cancellationReasonCode" from mercado_pago_payments m join orders o on o.id=m."orderId" order by m."createdAt" desc limit 2`)).rows);
await c.end();
