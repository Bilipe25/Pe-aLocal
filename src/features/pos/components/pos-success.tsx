'use client';

import { Check, ChefHat, CirclePlus, MessageCircle, Printer, ReceiptText } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import type { PaperWidth } from '@/features/printing/paper';
import { storeWhatsappUrl } from '@/lib/storefront/whatsapp';
import { formatCurrency } from '@/lib/utils';

import type { Workspace } from '../pos-types';
import type { PosAutoPrint, PosPrintableOrder } from './pos-print';

export interface PosSentOrder {
  orderNumber: number;
  publicToken: string;
  orderId: string;
  notificationPending: boolean;
  tableId?: string;
  printable: PosPrintableOrder;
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
  const trackingUrl = `${window.location.origin}/${store.slug}/order/${success.publicToken}`;
  const whatsappUrl = receipt.customerPhone
    ? storeWhatsappUrl(
        receipt.customerPhone,
        `Olá${receipt.customerName ? `, ${receipt.customerName.split(' ')[0]}` : ''}! Seu pedido #${String(success.orderNumber).padStart(4, '0')} na ${store.name} foi recebido. Acompanhe por aqui: ${trackingUrl}`,
      )
    : null;
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-5rem)] max-w-3xl items-center justify-center p-4 sm:p-8">
      <section className="bg-surface shadow-card animate-rise w-full rounded-2xl p-6 text-center sm:p-10">
        <div className="bg-success-light text-success pos-success-check mx-auto flex h-16 w-16 items-center justify-center rounded-full">
          <Check className="h-8 w-8" aria-hidden="true" />
        </div>
        <h1 className="font-display text-text-primary mt-5 text-[2rem] leading-tight font-semibold">
          Pedido <span className="tabular-nums">#{success.orderNumber}</span> criado
        </h1>
        {change != null ? (
          <div className="bg-warning-light text-warning mx-auto mt-4 max-w-sm rounded-xl p-4">
            <p className="text-sm font-semibold">Troco a devolver</p>
            <p className="font-mono text-4xl font-bold">{formatCurrency(change)}</p>
            <p className="mt-1 text-xs">
              Recebido {formatCurrency(receipt.changeFor ?? 0)} · total{' '}
              {formatCurrency(receipt.total)}
            </p>
          </div>
        ) : !receipt.paidNow ? (
          <p className="text-text-primary mt-3 font-semibold">
            {success.tableId ? `${receipt.tableLabel}: ` : 'A receber: '}
            {formatCurrency(receipt.total)} · {receipt.paymentLabel}
          </p>
        ) : null}
        {success.notificationPending ? (
          <p
            role="status"
            className="bg-warning-light text-warning mx-auto mt-4 max-w-md rounded-xl p-3 text-sm font-semibold"
          >
            O pedido foi criado, mas o aviso em tempo real atrasou. A cozinha vê o pedido ao
            atualizar a fila; se precisar, imprima a comanda.
          </p>
        ) : (
          <p className="text-text-secondary mt-2">
            Já está confirmado e entrou na fila da cozinha.
          </p>
        )}
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Button size="lg" autoFocus onClick={onNext}>
            <CirclePlus aria-hidden="true" /> Novo pedido
            <kbd className="ml-1 rounded border border-white/40 px-1 text-xs">N</kbd>
          </Button>
          {success.tableId && canOpenTableBill ? (
            <Button asChild size="lg" variant="outline">
              <Link href={`/dashboard/dining-room?mesa=${success.tableId}`}>
                <ReceiptText aria-hidden="true" /> Abrir conta da mesa
              </Link>
            </Button>
          ) : null}
          <Button asChild size="lg" variant="outline">
            <Link href={`/dashboard/orders?open=${success.orderId}`}>Ver na Central</Link>
          </Button>
          <Button size="lg" variant="outline" onClick={onPrintReceipt}>
            <Printer aria-hidden="true" /> Imprimir comprovante
          </Button>
          <Button size="lg" variant="outline" onClick={onPrintTicket}>
            <ChefHat aria-hidden="true" /> Imprimir comanda
          </Button>
          {whatsappUrl ? (
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-auto min-h-12 py-2 whitespace-normal sm:col-span-2"
            >
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                <MessageCircle aria-hidden="true" /> Enviar acompanhamento por WhatsApp
              </a>
            </Button>
          ) : null}
        </div>
        <div className="border-border text-text-secondary mt-6 grid gap-3 border-t pt-4 text-left text-sm sm:grid-cols-2">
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
          <p className="text-xs sm:col-span-2">
            Vale só para este aparelho. O comprovante não é documento fiscal.
          </p>
        </div>
      </section>
    </main>
  );
}
