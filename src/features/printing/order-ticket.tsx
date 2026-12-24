import { formatCurrency } from '@/lib/utils';
import type { OrderTicketDTO } from '@/types/order-ticket';

type Delivery = NonNullable<OrderTicketDTO['delivery']>;

function destinationLabel(ticket: OrderTicketDTO) {
  if (ticket.modality === 'DELIVERY') return 'ENTREGA';
  if (ticket.modality === 'PICKUP') return 'RETIRADA';
  const table = ticket.tableLabel?.trim();
  if (!table) return 'MESA';
  return /^mesa\b/i.test(table) ? table.toUpperCase() : `MESA ${table}`;
}

/** Data completa: “hoje” ou “amanhã” no papel engana quem lê no dia seguinte. */
function formatDateTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

const PAYMENT_METHOD_LABEL: Record<Delivery['paymentMethod'], string> = {
  PIX: 'Pix',
  CASH: 'Dinheiro',
  CARD_ON_DELIVERY: 'Cartão na entrega',
  CARD_IN_PERSON: 'Cartão presencial',
};

const PAYMENT_STATUS_LABEL: Record<Delivery['paymentStatus'], string> = {
  PAID: 'JÁ PAGO · NÃO COBRAR',
  PENDING: 'COBRAR NA ENTREGA',
  CUSTOMER_REPORTED_PAID: 'CLIENTE DISSE QUE PAGOU · CONFERIR',
  FAILED: 'PAGAMENTO NÃO IDENTIFICADO · CONFERIR',
  CANCELLED: 'PAGAMENTO CANCELADO · CONFERIR',
  REFUNDED: 'PAGAMENTO ESTORNADO · CONFERIR',
};

/** Situações em que a comanda não vale como ordem de preparo. */
const STATUS_WARNING: Partial<Record<OrderTicketDTO['status'], string>> = {
  AWAITING_PAYMENT: 'AGUARDANDO PAGAMENTO',
  PENDING: 'AINDA NÃO ACEITO',
  CANCELLED: 'PEDIDO CANCELADO',
};

export function deliveryAddressLines(delivery: Delivery): string[] {
  const street = [delivery.street, delivery.number].filter(Boolean).join(', ');
  if (!street) return delivery.fullAddress ? [delivery.fullAddress] : [];
  return [
    street,
    delivery.complement,
    delivery.neighborhood,
    [delivery.city, delivery.state].filter(Boolean).join(' - '),
    delivery.postalCode ? `CEP ${delivery.postalCode.replace(/^(\d{5})(\d{3})$/, '$1-$2')}` : null,
  ].filter((line): line is string => Boolean(line));
}

function TicketHeader({ ticket, copy }: { ticket: OrderTicketDTO; copy: string }) {
  const warning = STATUS_WARNING[ticket.status];
  return (
    <>
      <p className="ticket-center">
        {ticket.storeName} · {copy}
      </p>
      <p className="ticket-number">#{ticket.orderNumber}</p>
      {warning ? <p className="ticket-banner">{warning}</p> : null}
      <p className="ticket-center ticket-large">{destinationLabel(ticket)}</p>
      <p className="ticket-center">
        Pedido feito em {formatDateTime(ticket.createdAt, ticket.timeZone)}
      </p>
      {ticket.scheduledFor ? (
        <p className="ticket-banner">
          AGENDADO: {formatDateTime(ticket.scheduledFor, ticket.timeZone)}
        </p>
      ) : null}
      <hr />
    </>
  );
}

/** Sem esta marca a segunda cópia é igual à primeira, e o prato pode ser feito duas vezes. */
export function ReprintBanner() {
  return (
    <>
      <p className="ticket-banner">REIMPRESSÃO</p>
      <p className="ticket-center ticket-strong">Confira se já foi feito.</p>
    </>
  );
}

/** Papel que interrompe o preparo de um pedido já impresso. */
export function CancellationTicket({ ticket }: { ticket: OrderTicketDTO }) {
  return (
    <section className="ticket" aria-label="Aviso de cancelamento">
      <p className="ticket-banner ticket-cancelled">
        {ticket.partialCancellation ? 'ITEM CANCELADO' : 'CANCELADO'}
      </p>
      <p className="ticket-center ticket-large">
        {ticket.partialCancellation ? 'NÃO PREPARAR SÓ ISTO' : 'NÃO PREPARAR'}
      </p>
      <p className="ticket-number">#{ticket.orderNumber}</p>
      <p className="ticket-center ticket-large">{destinationLabel(ticket)}</p>
      <hr />
      {ticket.items.map((item) => (
        <p key={item.id} className="ticket-strong">
          {item.quantity}× {item.name}
        </p>
      ))}
      <hr />
    </section>
  );
}

export function KitchenTicket({ ticket, reprint }: { ticket: OrderTicketDTO; reprint?: boolean }) {
  return (
    <section className="ticket" aria-label="Via da cozinha">
      {reprint ? <ReprintBanner /> : null}
      <TicketHeader ticket={ticket} copy="Cozinha" />
      {ticket.items.map((item, index) => (
        <div key={item.id} className="ticket-item">
          {item.combo && item.combo.id !== ticket.items[index - 1]?.combo?.id ? (
            <p className="ticket-strong">Combo: {item.combo.name}</p>
          ) : null}
          <p className="ticket-large">
            {item.quantity}× {item.name}
          </p>
          {item.options.map((option) => (
            <p key={option.id} className="ticket-option">
              + {option.groupName ? `${option.groupName}: ` : ''}
              {option.name}
            </p>
          ))}
          {item.notes ? <p className="ticket-note ticket-text">OBS.: {item.notes}</p> : null}
        </div>
      ))}
      {ticket.notes ? (
        <>
          <hr />
          <p className="ticket-large ticket-text">OBS. DO PEDIDO: {ticket.notes}</p>
        </>
      ) : null}
      <hr />
    </section>
  );
}

export function CourierTicket({
  ticket,
  delivery,
  reprint,
}: {
  ticket: OrderTicketDTO;
  delivery: Delivery;
  reprint?: boolean;
}) {
  const address = deliveryAddressLines(delivery);
  const change =
    delivery.changeFor != null && delivery.changeFor > delivery.total
      ? delivery.changeFor - delivery.total
      : null;
  return (
    <section className="ticket" aria-label="Via do entregador">
      {reprint ? <p className="ticket-banner">REIMPRESSÃO</p> : null}
      <TicketHeader ticket={ticket} copy="Entregador" />
      <p className="ticket-large">{delivery.customerName ?? 'Cliente não informado'}</p>
      <p className="ticket-large">{delivery.customerPhone ?? 'Telefone não informado'}</p>
      <hr />
      {address.length ? (
        address.map((line, index) => (
          <p key={line} className={index === 0 ? 'ticket-large' : undefined}>
            {line}
          </p>
        ))
      ) : (
        <p className="ticket-strong">Endereço não informado</p>
      )}
      {delivery.reference ? (
        <p className="ticket-note ticket-text">Referência: {delivery.reference}</p>
      ) : null}
      {ticket.notes ? (
        <>
          <hr />
          <p className="ticket-strong ticket-text">Obs. do pedido: {ticket.notes}</p>
        </>
      ) : null}
      <hr />
      <p className="ticket-large">Total: {formatCurrency(delivery.total)}</p>
      <p>Pagamento: {PAYMENT_METHOD_LABEL[delivery.paymentMethod]}</p>
      <p className="ticket-banner">{PAYMENT_STATUS_LABEL[delivery.paymentStatus]}</p>
      {change != null && delivery.paymentStatus !== 'PAID' ? (
        <>
          <p>Cliente paga com {formatCurrency(delivery.changeFor ?? 0)}</p>
          <p className="ticket-large">Levar de troco: {formatCurrency(change)}</p>
        </>
      ) : null}
      <hr />
    </section>
  );
}
