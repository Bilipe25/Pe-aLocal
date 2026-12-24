'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Banknote,
  Check,
  ChevronDown,
  CircleCheckBig,
  CreditCard,
  MapPin,
  MessageCircle,
  Phone,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  describePaymentCollectionOnCompletion,
  formatPaymentCollection,
} from '@/domain/orders/payment-collection';
import { completeOwnDeliveryAction } from '@/features/orders/admin-actions';
import { runOrderQuery } from '@/features/orders/query-client';
import { normalizePhone } from '@/lib/brazil';
import { COURIER_DELIVERIES_CHANGED_EVENT, privateTeamAccessChannel } from '@/lib/pusher/channels';
import { getPusherClient, isPusherConfigured } from '@/lib/pusher/client';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { formatOrderDateForStore } from '@/lib/time/store-time';
import { formatCurrency } from '@/lib/utils';
import type {
  CourierDeliveriesDTO,
  CourierDoneDeliveryDTO,
  CourierOpenDeliveryDTO,
} from '@/types/courier';

const REFRESH_MS = 20_000;

const clock = (iso: string, timeZone: string) =>
  formatOrderDateForStore(new Date(iso), timeZone, { hour: '2-digit', minute: '2-digit' });

/** Tela do entregador: o que ele precisa na rua, uma entrega por cartão. */
export function CourierDeliveries({
  tenantId,
  userId,
  initialData,
}: {
  tenantId: string;
  userId: string;
  initialData: CourierDeliveriesDTO;
}) {
  const query = useQuery({
    queryKey: ['own-deliveries', tenantId, userId],
    queryFn: async ({ signal }) => {
      const result = await runOrderQuery('ownDeliveries', undefined, signal);
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
    initialData,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  const { refetch } = query;
  const { open, done } = query.data;

  useEffect(() => {
    if (!isPusherConfigured()) return;
    // Mesmo canal do AccessWatcher, que cuida de encerrar a inscrição.
    const channel = getPusherClient().subscribe(privateTeamAccessChannel(tenantId, userId));
    const onChanged = () => void refetch();
    channel.bind(COURIER_DELIVERIES_CHANGED_EVENT, onChanged);
    return () => {
      channel.unbind(COURIER_DELIVERIES_CHANGED_EVENT, onChanged);
    };
  }, [tenantId, userId, refetch]);

  const knownIds = useRef(new Set(initialData.open.map((delivery) => delivery.id)));
  useEffect(() => {
    const fresh = open.filter((delivery) => !knownIds.current.has(delivery.id));
    knownIds.current = new Set(open.map((delivery) => delivery.id));
    if (fresh.length === 0) return;
    toast.info(
      fresh.length === 1
        ? `Nova entrega: #${fresh[0]!.orderNumber}`
        : `${fresh.length} novas entregas`,
    );
    navigator.vibrate?.(200);
  }, [open]);

  const cash = done.reduce((total, delivery) => total + delivery.cashReceived, 0);
  const severalStores = new Set(open.map((delivery) => delivery.storeName)).size > 1;

  return (
    <main
      className="mx-auto max-w-3xl px-4 pt-5"
      style={{ paddingBottom: 'max(2rem, env(safe-area-inset-bottom))' }}
    >
      <h1 className="font-display text-text-primary text-2xl leading-tight font-semibold">
        Suas entregas
      </h1>
      <p className="text-text-secondary mt-1 text-sm" role="status">
        {open.length === 0
          ? 'Nenhuma entrega com você'
          : open.length === 1
            ? '1 entrega com você'
            : `${open.length} entregas com você`}
      </p>

      {query.isError ? (
        <div
          role="alert"
          className="bg-warning-light text-warning mt-4 flex items-center gap-3 rounded-xl p-3 text-sm"
        >
          <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">Sem conexão. Esta lista pode estar desatualizada.</span>
          <Button variant="outline" className="h-11" onClick={() => void refetch()}>
            Atualizar
          </Button>
        </div>
      ) : null}

      {open.length === 0 ? (
        <EmptyState
          className="mt-4"
          title="Tudo entregue por aqui"
          description="Quando a loja passar um pedido para você, ele aparece aqui sozinho."
        />
      ) : (
        <ul className="mt-4 space-y-4">
          {open.map((delivery) => (
            <li key={delivery.id}>
              <DeliveryCard
                delivery={delivery}
                showStore={severalStores}
                onSettled={() => void refetch()}
              />
            </li>
          ))}
        </ul>
      )}

      {done.length > 0 ? <DoneDeliveries done={done} cash={cash} /> : null}
    </main>
  );
}

function DeliveryCard({
  delivery,
  showStore,
  onSettled,
}: {
  delivery: CourierOpenDeliveryDTO;
  showStore: boolean;
  onSettled: () => void;
}) {
  const { collection } = delivery;
  const phone = delivery.customerPhone ? normalizePhone(delivery.customerPhone) : '';
  const whatsapp = storeWhatsappUrl(
    phone,
    `Olá! Estou com o seu pedido #${delivery.orderNumber}, da ${delivery.storeName}.`,
  );
  const PaymentIcon = collection?.method === 'CARD_ON_DELIVERY' ? CreditCard : Banknote;

  async function complete() {
    try {
      const result = await completeOwnDeliveryAction({
        orderId: delivery.id,
        expectedVersion: delivery.version,
      });
      if (!result.success) {
        toast.error(result.error.message);
        return false;
      }
      toast.success(`#${delivery.orderNumber} entregue.`);
      return true;
    } catch {
      toast.error('Sem conexão. A entrega ainda não foi registrada; tente de novo.');
      return false;
    } finally {
      onSettled();
    }
  }

  return (
    <article
      aria-labelledby={`delivery-${delivery.id}`}
      className="bg-surface shadow-card rounded-2xl p-4 sm:p-5"
    >
      <header className="flex items-baseline justify-between gap-3">
        <h2
          id={`delivery-${delivery.id}`}
          className="text-text-primary min-w-0 text-lg font-bold wrap-anywhere"
        >
          #{delivery.orderNumber}
          {delivery.customerName ? ` · ${delivery.customerName}` : ''}
        </h2>
        {delivery.promisedUntil ? (
          <p className="text-text-secondary shrink-0 text-sm">
            até {clock(delivery.promisedUntil, delivery.timeZone)}
          </p>
        ) : null}
      </header>
      {showStore ? <p className="text-text-secondary text-sm">{delivery.storeName}</p> : null}

      <p className="text-text-primary mt-3 text-lg leading-snug font-medium wrap-anywhere">
        {delivery.address ?? 'Endereço não informado. Ligue para o cliente.'}
      </p>
      {delivery.complement ? (
        <p className="text-text-primary mt-1 wrap-anywhere">{delivery.complement}</p>
      ) : null}
      {delivery.reference ? (
        <p className="text-text-secondary mt-1 wrap-anywhere">Referência: {delivery.reference}</p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        {delivery.address ? (
          <Button asChild variant="outline" className="h-12 flex-1">
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(delivery.address.replaceAll(' · ', ', '))}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MapPin aria-hidden="true" /> Mapa
            </a>
          </Button>
        ) : null}
        {phone ? (
          <Button asChild variant="outline" className="h-12 flex-1">
            <a href={`tel:+${phone}`}>
              <Phone aria-hidden="true" /> Ligar
            </a>
          </Button>
        ) : null}
        {whatsapp ? (
          <Button asChild variant="outline" className="h-12 flex-1">
            <a href={whatsapp} target="_blank" rel="noopener noreferrer">
              <MessageCircle aria-hidden="true" /> WhatsApp
            </a>
          </Button>
        ) : null}
      </div>

      {delivery.notes ? (
        <p className="bg-mostarda-light text-text-primary mt-3 rounded-xl p-3 text-sm wrap-anywhere">
          <strong>Observação:</strong> {delivery.notes}
        </p>
      ) : null}

      <details className="group mt-2">
        <summary className="text-text-primary focus-visible:ring-brand-600 flex min-h-11 cursor-pointer list-none items-center justify-between rounded-lg text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none">
          Itens do pedido
          <ChevronDown
            className="text-text-secondary size-5 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <ul className="text-text-primary space-y-1 pb-2 text-sm">
          {delivery.items.map((item) => (
            <li key={item.id}>
              {item.quantity}x {item.productName}
            </li>
          ))}
        </ul>
      </details>

      <p className="border-border text-text-primary flex items-center gap-2 border-t pt-3 font-semibold">
        {delivery.awaitingStorePayment ? (
          <>
            <TriangleAlert className="text-warning size-5 shrink-0" aria-hidden="true" />
            Pagamento ainda não confirmado. Fale com a loja.
          </>
        ) : collection ? (
          <>
            <PaymentIcon className="size-5 shrink-0" aria-hidden="true" />
            {formatPaymentCollection(collection)}
          </>
        ) : (
          <>
            <CircleCheckBig className="text-success size-5 shrink-0" aria-hidden="true" />
            Já está pago
          </>
        )}
      </p>

      <ConfirmDialog
        title={`Entregou o #${delivery.orderNumber}?`}
        description={
          collection
            ? describePaymentCollectionOnCompletion(collection)
            : 'Confirme só depois que o cliente receber o pedido.'
        }
        confirmLabel={collection ? 'Entreguei e recebi' : 'Entreguei'}
        cancelLabel="Ainda não"
        pendingLabel="Registrando…"
        onConfirm={complete}
        trigger={
          <Button size="lg" className="mt-3 w-full" disabled={delivery.awaitingStorePayment}>
            <Check aria-hidden="true" /> Marcar como entregue
          </Button>
        }
      />
    </article>
  );
}

function DoneDeliveries({ done, cash }: { done: CourierDoneDeliveryDTO[]; cash: number }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? done : done.slice(0, 5);
  return (
    <section aria-labelledby="done-deliveries" className="mt-8">
      <h2 id="done-deliveries" className="text-text-primary text-lg font-semibold">
        Entregues nas últimas 12 horas
      </h2>
      {cash > 0 ? (
        <p className="text-text-primary mt-1 text-sm">
          Dinheiro para acertar com a loja: <strong>{formatCurrency(cash)}</strong>
        </p>
      ) : null}
      <ul className="divide-border mt-2 divide-y">
        {visible.map((delivery) => (
          <li key={delivery.id} className="flex min-h-12 items-center gap-3 py-2 text-sm">
            <span className="text-text-primary min-w-0 flex-1 truncate">
              <strong>#{delivery.orderNumber}</strong>
              {delivery.region ? ` · ${delivery.region}` : ''}
            </span>
            {delivery.cashReceived > 0 ? (
              <span className="text-text-primary">{formatCurrency(delivery.cashReceived)}</span>
            ) : null}
            <time dateTime={delivery.deliveredAt} className="text-text-secondary shrink-0">
              {clock(delivery.deliveredAt, delivery.timeZone)}
            </time>
          </li>
        ))}
      </ul>
      {done.length > visible.length ? (
        <Button variant="ghost" className="mt-1 h-11 w-full" onClick={() => setExpanded(true)}>
          Ver todas ({done.length})
        </Button>
      ) : null}
    </section>
  );
}
