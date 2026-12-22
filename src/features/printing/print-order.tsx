'use client';

import type { ReactNode } from 'react';

import { runOrderQuery } from '@/features/orders/query-client';
import type { OrderTicketDTO } from '@/types/order-ticket';

import { CourierTicket, KitchenTicket } from './order-ticket';
import { readPaperWidth } from './paper';
import { printThermal } from './thermal-print';

export type OrderTicketCopy = 'KITCHEN' | 'COURIER';

export function orderTicketSheets(
  ticket: OrderTicketDTO,
  copies: readonly OrderTicketCopy[],
): ReactNode[] {
  const sheets: ReactNode[] = [];
  if (copies.includes('KITCHEN')) sheets.push(<KitchenTicket ticket={ticket} />);
  if (copies.includes('COURIER') && ticket.delivery) {
    sheets.push(<CourierTicket ticket={ticket} delivery={ticket.delivery} />);
  }
  return sheets;
}

/** Busca os dados atuais do pedido e imprime as vias pedidas. Serve também para reimprimir. */
export async function printOrder(orderId: string, copies: readonly OrderTicketCopy[]) {
  const result = await runOrderQuery('orderTicket', { orderId });
  if (!result.success) throw new Error(result.error.message);
  const ticket = result.data;
  await printThermal(
    orderTicketSheets(ticket, copies),
    readPaperWidth(),
    `Pedido ${ticket.orderNumber}`,
  );
}
