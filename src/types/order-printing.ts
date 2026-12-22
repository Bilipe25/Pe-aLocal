import type { OrderPrintCopy } from '@prisma/client';

import type { OrderTicketDTO } from './order-ticket';

export interface PrintSettingsDTO {
  autoPrintEnabled: boolean;
  copies: 'KITCHEN' | 'COURIER' | 'BOTH';
  paperWidth: '58' | '80';
  station: { id: string; name: string; seenAt: string | null; online: boolean } | null;
}

export type ClaimPrintResult =
  /** Outro computador foi escolhido: este deve parar. */
  | { state: 'NOT_STATION' }
  /** A loja ativa mudou em outra aba, ou a impressão está desligada. */
  | { state: 'PAUSED' }
  | { state: 'IDLE' }
  | {
      state: 'PRINT';
      copies: OrderPrintCopy[];
      paperWidth: '58' | '80';
      ticket: OrderTicketDTO;
    };

/** Dados para imprimir pelo botão e quais dessas vias já tinham saído antes. */
export interface ManualPrintDTO {
  ticket: OrderTicketDTO;
  reprints: OrderPrintCopy[];
}

/** `print` = pode imprimir a comanda; `reprint` = ela já tinha saído antes. */
export interface PosTicketReservation {
  print: boolean;
  reprint: boolean;
}

export interface PrintAlertsDTO {
  enabled: boolean;
  /** Computador escolhido sem dar sinal, ou nenhum escolhido. */
  stationProblem: { name: string | null } | null;
  items: Array<{
    orderId: string;
    orderNumber: number;
    copies: OrderPrintCopy[];
    /** UNCONFIRMED = mandou imprimir e não confirmou; NOT_PRINTED = nunca saiu. */
    reason: 'UNCONFIRMED' | 'NOT_PRINTED';
  }>;
}
