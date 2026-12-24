import type { TableBill } from '@/domain/table-bill';

export type TablePaymentMethod = 'PIX' | 'CASH' | 'CARD_IN_PERSON';

/** Conta da mesa como o garçom e o caixa veem. */
export interface TableBillDto extends TableBill {
  sessionId: string;
  version: number;
  tableLabel: string;
  mergedLabels: string[];
  guestCount: number | null;
  itemCount: number;
  /** Nulo quando a loja não cobra taxa. */
  serviceFee: { basisPoints: number; waived: boolean } | null;
  methods: TablePaymentMethod[];
  /** Dados para montar o QR do Pix da loja, com o valor de cada pessoa. */
  pix: { keyType: string; key: string; recipientName: string; city: string } | null;
  /** Conta já enviada para o caixa. */
  sentToCashier: boolean;
  canReceive: boolean;
  canConfirmPix: boolean;
  /** Por que ainda não dá para receber. */
  receiveBlockedReason: string | null;
  /** Por que ainda não dá para fechar a mesa. */
  closeBlockedReason: string | null;
}
