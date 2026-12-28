'use client';

import { Check, ChevronDown, MessageCircle, Plus, Printer, ReceiptText } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import type { PaperWidth } from '@/features/printing/paper';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { formatCurrency } from '@/lib/utils';

import type { PosPaymentMethod, Workspace } from '../pos-types';
import { PosChoiceDialog } from './pos-choice-dialog';
import type { PosAutoPrint, PosPrintableOrder } from './pos-print';

export interface PosSentOrder {
  orderNumber: number;
  publicToken: string;
  orderId: string;
  notificationPending: boolean;
  tableId?: string;
  paymentMethod: PosPaymentMethod;
  printable: PosPrintableOrder;
}

const METHOD_TEXT: Record<PosPaymentMethod, string> = {
  CASH: 'em dinheiro',
  PIX: 'no Pix',
  CARD_IN_PERSON: 'no cartão',
  CARD_ON_DELIVERY: 'no cartão',
};

/** "Retirada · R$ 43,90 em dinheiro". O que ainda não foi pago diz que falta receber. */
function saleSummary({ printable, tableId, paymentMethod }: PosSentOrder) {
  const total = formatCurrency(printable.total);
  if (tableId) return `${printable.tableLabel ?? 'Mesa'} · ${total} na conta da mesa`;
  const type = printable.modality === 'DELIVERY' ? 'Entrega' : 'Retirada';
  const method = METHOD_TEXT[paymentMethod];
  if (printable.paidNow) return `${type} · ${total} ${method}`;
  const place = printable.modality === 'DELIVERY' && paymentMethod !== 'PIX' ? ' na entrega' : '';
  return `${type} · ${total} a receber ${method}${place}`;
}

export function PosSuccess({
  success,
  store,
  canOpenTableBill,
  paper,
  autoPrint,
  onPaperChange,
  onAutoPrintChange,
  onNext,
  onPrintReceipt,
  onPrintTicket,
}: {
  success: PosSentOrder;
  store: Workspace['store'];
  canOpenTableBill: boolean;
  paper: PaperWidth;
  autoPrint: PosAutoPrint;
  onPaperChange: (value: PaperWidth) => void;
  onAutoPrintChange: (value: PosAutoPrint) => void;
  onNext: () => void;
  onPrintReceipt: () => void;
  onPrintTicket: () => void;
}) {
  const receipt = success.printable;
  const change =
    receipt.changeFor != null && receipt.changeFor >= receipt.total
      ? receipt.changeFor - receipt.total
      : null;
  const [printing, setPrinting] = useState(false);
  // Alguns navegadores de celular, dentro de outros aplicativos, não imprimem.
  const canPrint = typeof window.print === 'function';
  const trackingUrl = `${window.location.origin}/${store.slug}/order/${success.publicToken}`;
  const whatsappUrl = receipt.customerPhone
    ? storeWhatsappUrl(
        receipt.customerPhone,
        `Olá${receipt.customerName ? `, ${receipt.customerName.split(' ')[0]}` : ''}! Seu pedido #${String(success.orderNumber).padStart(4, '0')} na ${store.name} foi recebido. Acompanhe por aqui: ${trackingUrl}`,
      )
    : null;
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-5rem)] max-w-md items-center justify-center p-4">
      <section className="animate-rise w-full py-6 text-center">
        <div className="bg-success pos-success-check mx-auto flex size-20 items-center justify-center rounded-full text-white">
          <Check className="size-10" aria-hidden="true" />
        </div>
        <h1 className="font-display text-text-primary mt-5 text-[2rem] leading-tight font-semibold">
          Pedido <span className="tabular-nums">#{success.orderNumber}</span> enviado
        </h1>
        <p className="text-text-secondary mt-2 wrap-anywhere">{saleSummary(success)}</p>
        {change ? (
          <p className="bg-warning-light text-warning mt-5 flex items-center justify-between gap-3 rounded-2xl px-5 py-4 text-left font-semibold">
            {receipt.paidNow ? 'Devolva de troco' : 'Levar de troco'}
            <span className="text-3xl font-bold whitespace-nowrap">{formatCurrency(change)}</span>
          </p>
        ) : null}
        {success.notificationPending ? (
          <p
            role="status"
            className="bg-warning-light text-warning mt-4 rounded-xl p-3 text-sm font-semibold"
          >
            O pedido foi criado, mas o aviso à cozinha atrasou. Se precisar, imprima a comanda.
          </p>
        ) : null}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <Button
            size="lg"
            variant="inverse"
            className="col-span-2 min-h-14"
            autoFocus
            onClick={onNext}
          >
            <Plus aria-hidden="true" /> Novo pedido
            <kbd
              aria-hidden="true"
              className="ml-1 hidden rounded border border-white/40 px-1.5 text-xs xl:inline"
            >
              N
            </kbd>
          </Button>
          {success.tableId && canOpenTableBill ? (
            <Button asChild size="lg" variant="outline" className="col-span-2">
              <Link href={`/dashboard/dining-room?mesa=${success.tableId}`}>
                <ReceiptText aria-hidden="true" /> Abrir conta da mesa
              </Link>
            </Button>
          ) : null}
          {canPrint ? (
            <Button size="lg" variant="outline" onClick={() => setPrinting(true)}>
              <Printer aria-hidden="true" /> Imprimir
            </Button>
          ) : null}
          <Button asChild size="lg" variant="outline" className={canPrint ? '' : 'col-span-2'}>
            <Link href={`/dashboard/orders?order=${success.orderId}`}>Ver pedido</Link>
          </Button>
        </div>
        {whatsappUrl ? (
          <Button asChild variant="ghost" className="text-text-secondary mt-3 min-h-11">
            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
              <MessageCircle aria-hidden="true" /> Enviar acompanhamento por WhatsApp
            </a>
          </Button>
        ) : null}
        {canPrint ? (
          <details className="group text-text-secondary mt-2 text-left text-sm">
            <summary className="focus-visible:ring-brand-600 mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-lg px-3 font-semibold focus-visible:ring-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
              Ajustes da impressora
              <ChevronDown
                className="size-4 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-2 grid gap-3">
              <label className="font-semibold">
                Papel da impressora
                <select
                  className="border-border bg-surface mt-1 h-11 w-full rounded-lg border px-3"
                  value={paper}
                  onChange={(event) => onPaperChange(event.target.value as PaperWidth)}
                >
                  <option value="80">Bobina 80 mm</option>
                  <option value="58">Bobina 58 mm</option>
                </select>
              </label>
              <label className="font-semibold">
                Imprimir sozinho ao finalizar
                <select
                  className="border-border bg-surface mt-1 h-11 w-full rounded-lg border px-3"
                  value={autoPrint}
                  onChange={(event) => onAutoPrintChange(event.target.value as PosAutoPrint)}
                >
                  <option value="none">Não imprimir</option>
                  <option value="ticket">Comanda</option>
                  <option value="receipt">Comprovante</option>
                  <option value="both">Comanda e comprovante</option>
                </select>
              </label>
              <p className="text-xs">
                Vale só para este aparelho. O comprovante não é documento fiscal.
              </p>
            </div>
          </details>
        ) : null}
      </section>
      <PosChoiceDialog
        open={printing}
        title="O que imprimir?"
        description={`Pedido #${success.orderNumber}`}
        choices={[
          {
            label: 'Comprovante do cliente',
            onChoose: () => {
              setPrinting(false);
              onPrintReceipt();
            },
          },
          {
            label: 'Comanda da cozinha',
            onChoose: () => {
              setPrinting(false);
              onPrintTicket();
            },
          },
        ]}
        onClose={() => setPrinting(false)}
      />
    </main>
  );
}
