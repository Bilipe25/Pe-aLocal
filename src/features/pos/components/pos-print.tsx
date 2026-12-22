'use client';

import encodeQR from 'qr';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { formatCurrency } from '@/lib/utils';

export type PosPrintTarget = 'receipt' | 'ticket' | 'both';
export type PosPaperWidth = '80' | '58';
export type PosAutoPrint = 'none' | PosPrintTarget;

export interface PosPrintableOrder {
  orderNumber: number;
  createdAt: string;
  storeName: string;
  modality: 'PICKUP' | 'DELIVERY' | 'DINE_IN';
  tableLabel: string | null;
  customerName: string;
  customerPhone: string;
  address: string | null;
  lines: Array<{
    lineId: string;
    quantity: number;
    label: string;
    details: string[];
    notes: string[];
    total: number;
  }>;
  subtotal: number;
  promotionsDiscount: number;
  manualDiscount: number;
  deliveryFee: number;
  total: number;
  paymentLabel: string;
  paidNow: boolean;
  changeFor: number | null;
  notes: string;
  terminalName: string | null;
}

const MODALITY_LABEL: Record<PosPrintableOrder['modality'], string> = {
  PICKUP: 'Retirada',
  DELIVERY: 'Entrega',
  DINE_IN: 'Mesa',
};

export function formatPrintDateTime(value: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function orderNumberLabel(orderNumber: number) {
  return `#${String(orderNumber).padStart(4, '0')}`;
}

export function PrintRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className={strong ? 'pos-print-row pos-print-strong' : 'pos-print-row'}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function Receipt({ order }: { order: PosPrintableOrder }) {
  const change =
    order.changeFor != null && order.changeFor >= order.total
      ? order.changeFor - order.total
      : null;
  return (
    <section className="pos-print-sheet" aria-label="Comprovante">
      <p className="pos-print-center pos-print-strong">{order.storeName}</p>
      <p className="pos-print-center">Comprovante de pedido · não é documento fiscal</p>
      <hr />
      <PrintRow
        label={`Pedido ${orderNumberLabel(order.orderNumber)}`}
        value={MODALITY_LABEL[order.modality]}
        strong
      />
      <p>{formatPrintDateTime(order.createdAt)}</p>
      {order.tableLabel ? <p>Mesa: {order.tableLabel}</p> : null}
      {order.customerName ? <p>Cliente: {order.customerName}</p> : null}
      {order.customerPhone ? <p>Telefone: {order.customerPhone}</p> : null}
      {order.address ? <p>Entrega: {order.address}</p> : null}
      <hr />
      {order.lines.map((line) => (
        <div key={line.lineId} className="pos-print-line">
          <PrintRow label={`${line.quantity}× ${line.label}`} value={formatCurrency(line.total)} />
          {line.details.map((detail) => (
            <p key={detail} className="pos-print-detail">
              {detail}
            </p>
          ))}
          {line.notes.map((note) => (
            <p key={note} className="pos-print-detail">
              Obs.: {note}
            </p>
          ))}
        </div>
      ))}
      <hr />
      <PrintRow label="Subtotal" value={formatCurrency(order.subtotal)} />
      {order.promotionsDiscount > 0 ? (
        <PrintRow
          label="Promoções e cupom"
          value={`-${formatCurrency(order.promotionsDiscount)}`}
        />
      ) : null}
      {order.manualDiscount > 0 ? (
        <PrintRow label="Desconto" value={`-${formatCurrency(order.manualDiscount)}`} />
      ) : null}
      {order.modality === 'DELIVERY' ? (
        <PrintRow label="Entrega" value={formatCurrency(order.deliveryFee)} />
      ) : null}
      <PrintRow label="Total" value={formatCurrency(order.total)} strong />
      <hr />
      <PrintRow label="Pagamento" value={order.paymentLabel} />
      <PrintRow label="Situação" value={order.paidNow ? 'Pago' : 'A receber'} />
      {order.changeFor != null ? (
        <PrintRow label="Valor recebido" value={formatCurrency(order.changeFor)} />
      ) : null}
      {change != null ? <PrintRow label="Troco" value={formatCurrency(change)} strong /> : null}
      {order.notes ? (
        <>
          <hr />
          <p>Obs.: {order.notes}</p>
        </>
      ) : null}
      <hr />
      <p className="pos-print-center">Obrigado pela preferência!</p>
    </section>
  );
}

function KitchenTicket({ order }: { order: PosPrintableOrder }) {
  return (
    <section className="pos-print-sheet pos-print-ticket" aria-label="Comanda">
      <p className="pos-print-center pos-print-big">{orderNumberLabel(order.orderNumber)}</p>
      <p className="pos-print-center pos-print-strong">
        {MODALITY_LABEL[order.modality]}
        {order.tableLabel ? ` · Mesa ${order.tableLabel}` : ''}
      </p>
      <p className="pos-print-center">{formatPrintDateTime(order.createdAt)}</p>
      {order.customerName ? <p className="pos-print-center">{order.customerName}</p> : null}
      <hr />
      {order.lines.map((line) => (
        <div key={line.lineId} className="pos-print-line">
          <p className="pos-print-strong pos-print-item">
            {line.quantity}× {line.label}
          </p>
          {line.details.map((detail) => (
            <p key={detail} className="pos-print-detail">
              • {detail}
            </p>
          ))}
          {line.notes.map((note) => (
            <p key={note} className="pos-print-detail pos-print-strong">
              ⚠ {note}
            </p>
          ))}
        </div>
      ))}
      {order.notes ? (
        <>
          <hr />
          <p className="pos-print-strong">Obs. do pedido: {order.notes}</p>
        </>
      ) : null}
      <hr />
      <p className="pos-print-center">{order.terminalName ?? 'PDV'}</p>
    </section>
  );
}

/**
 * Folhas para impressora de cupom, fora do layout do painel (portal no <body>).
 * Na tela não aparecem; na impressão, só elas saem, no tamanho da bobina.
 */
export function ThermalPrintRoot({
  paper,
  children,
}: {
  paper: PosPaperWidth;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(timeout);
  }, []);
  if (!mounted) return null;
  const width = paper === '58' ? '58mm' : '80mm';
  const contentWidth = paper === '58' ? '52mm' : '72mm';
  return createPortal(
    <div className="pos-print-root" data-paper={paper}>
      <style>{`
        @media screen { .pos-print-root { display: none !important; } }
        @media print {
          @page { size: ${width} auto; margin: 3mm; }
          body > *:not(.pos-print-root) { display: none !important; }
          html, body { background: #fff !important; }
          .pos-print-root { display: block; width: ${contentWidth}; color: #000; font: 12px/1.35 ui-monospace, 'Courier New', monospace; }
          .pos-print-root hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
          .pos-print-root p { margin: 0; }
          .pos-print-row { display: flex; justify-content: space-between; gap: 8px; }
          .pos-print-row span:last-child { white-space: nowrap; }
          .pos-print-center { text-align: center; }
          .pos-print-strong { font-weight: 700; }
          .pos-print-big { font-size: 26px; font-weight: 800; }
          .pos-print-ticket { font-size: 14px; }
          .pos-print-item { font-size: 15px; }
          .pos-print-line { margin: 4px 0; }
          .pos-print-detail { padding-left: 10px; }
          .pos-print-sheet + .pos-print-sheet { break-before: page; page-break-before: always; }
        }
      `}</style>
      {children}
    </div>,
    document.body,
  );
}

export function PosPrintSheets({
  order,
  target,
  paper,
}: {
  order: PosPrintableOrder | null;
  target: PosPrintTarget | null;
  paper: PosPaperWidth;
}) {
  if (!order || !target) return null;
  return (
    <ThermalPrintRoot paper={paper}>
      {target !== 'ticket' ? <Receipt order={order} /> : null}
      {target !== 'receipt' ? <KitchenTicket order={order} /> : null}
    </ThermalPrintRoot>
  );
}

/** QR Code do "Pix copia e cola", grande o bastante para ler do outro lado do balcão. */
export function PosPixQr({ value, label }: { value: string; label: string }) {
  const qr = useMemo(() => {
    try {
      const matrix = encodeQR(value, 'raw', { ecc: 'medium', border: 4, scale: 1 });
      const path = matrix
        .flatMap((row, y) => row.flatMap((filled, x) => (filled ? [`M${x} ${y}h1v1h-1z`] : [])))
        .join('');
      return { size: matrix.length, path };
    } catch {
      return null;
    }
  }, [value]);
  if (!qr) return null;
  return (
    <svg
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      className="mx-auto h-56 w-56 rounded-lg bg-white text-black"
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={qr.size} height={qr.size} fill="white" />
      <path d={qr.path} fill="currentColor" />
    </svg>
  );
}
