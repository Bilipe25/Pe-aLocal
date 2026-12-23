import { OrdersAccountLoading } from '@/components/storefront/orders-account-status';
import { cookies } from 'next/headers';
import { CONSUMER_SESSION_COOKIE } from '@/server/services/consumer-auth.service';

/** Sem conta aberta não há o que esperar aqui: o esqueleto é o da lista, no layout. */
export default async function OrdersLoading() {
  return (await cookies()).has(CONSUMER_SESSION_COOKIE) ? <OrdersAccountLoading /> : null;
}
