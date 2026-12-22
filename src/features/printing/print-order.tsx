'use client';

import type { OrderPrintCopy } from '@prisma/client';
import type { ReactNode } from 'react';

import { runOrderQuery } from '@/features/orders/query-client';
import type { OrderTicketDTO } from '@/types/order-ticket';

import { CancellationTicket, CourierTicket, KitchenTicket } from './order-ticket';
import { readPaperWidth } from './paper';
import { printThermal } from './thermal-print';

export function orderTicketSheets(
  ticket: OrderTicketDTO,
  copies: readonly OrderPrintCopy[],
  reprints: readonly OrderPrintCopy[] = [],
): ReactNode[] {
  const sheets: ReactNode[] = [];
  if (copies.includes('CANCELLATION')) sheets.push(<CancellationTicket ticket={ticket} />);
  if (copies.includes('KITCHEN')) {
    sheets.push(<KitchenTicket ticket={ticket} reprint={reprints.includes('KITCHEN')} />);
  }
  if (copies.includes('COURIER') && ticket.delivery) {
    sheets.push(
      <CourierTicket
        ticket={ticket}
        delivery={ticket.delivery}
        reprint={reprints.includes('COURIER')}
      />,
    );
  }
  return sheets;
}

/** Busca os dados atuais do pedido, registra e imprime. A segunda cópia sai como reimpressão. */
export async function printOrder(orderId: string, copies: readonly OrderPrintCopy[]) {
  const result = await runOrderQuery('printManual', { orderId, copies });
  if (!result.success) throw new Error(result.error.message);
  const { ticket, reprints } = result.data;
  await printThermal(
    orderTicketSheets(ticket, copies, reprints),
    readPaperWidth(),
    `Pedido ${ticket.orderNumber}`,
  );
}
