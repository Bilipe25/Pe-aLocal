'use client';

import { Check, Loader2, Minus, Plus, Printer, ReceiptText, Users, Utensils } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import { ReceiveDialog } from '@/components/dashboard/receive-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DINING_SERVICE_FEE_PERCENT,
  diningServiceFeeCents,
  splitDiningBill,
} from '@/domain/dining-room';
import { receiptOptions } from '@/domain/orders/receipt-methods';
import { DiningBillPrint } from '@/features/dining-room/dining-bill-print';
import {
  cancelTablePaymentAction,
  confirmTablePaymentAction,
  registerTablePaymentAction,
  updateTableBillAction,
} from '@/features/table-bill/actions';
import { TABLE_PAYMENT_LABEL } from '@/features/table-bill/presentation';
import { TableBillPanel } from '@/features/table-bill/table-bill-panel';
import { readPaperWidth } from '@/features/printing/paper';
import { printThermal } from '@/features/printing/thermal-print';
import { formatCurrency } from '@/lib/utils';
import type { ActionResult } from '@/server/errors';
import type { DiningSessionDetailDto } from '@/types/dining-room';
import type { TableBillDto, TablePaymentMethod } from '@/types/table-bill';

type BillOrder = DiningSessionDetailDto['orders'][number];

const orderStatusLabels: Record<string, string> = {
  PENDING: 'Novo',
  AWAITING_PAYMENT: 'Aguardando Pix',
  CONFIRMED: 'Confirmado',
  PREPARING: 'Em preparo',
  READY: 'Pronto para servir',
  DELIVERED: 'Servido',
  CANCELLED: 'Cancelado',
};

const paymentMethodLabels: Record<string, string> = {
  PIX: 'Pix',
  CASH: 'dinheiro',
  CARD_IN_PERSON: 'cartão',
};

function paymentLabel(order: BillOrder) {
  if (order.paymentStatus === 'PAID') return 'Pago';
  if (order.paymentStatus === 'REFUNDED') return 'Reembolsado';
  if (order.status === 'CANCELLED') return 'Fora da conta';
  if (order.onlinePayment) return 'Pix online: confirmação automática';
  if (order.paymentStatus === 'FAILED') return 'Pagamento não identificado: revise no pedido';
  const method = paymentMethodLabels[order.paymentMethod];
  return method ? `A receber em ${method}` : 'A receber';
}

function splitLabel(totalCents: number, people: number) {
  return splitDiningBill(totalCents, people)
    .map((share) => `${share.people} × ${formatCurrency(share.amountCents)}`)
    .join(' e ');
}

export function DiningSessionBill({
  storeId,
  detail,
  busyId,
  onReceive,
  onOrderAction,
  onBillChange,
}: {
  storeId: string;
  detail: DiningSessionDetailDto;
  busyId: string | null;
  onReceive: (orders: BillOrder[], method: TablePaymentMethod) => Promise<boolean>;
  onOrderAction: (order: BillOrder) => void;
  /** Com a conta nova quando a alteração deu certo, para aparecer sem esperar outra leitura. */
  onBillChange: (bill: TableBillDto | null) => void;
}) {
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
  const [people, setPeople] = useState(1);
  const [withServiceFee, setWithServiceFee] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [byPerson, setByPerson] = useState(false);
  const { bill } = detail;
  // Com taxa ou com alguém já pago, a conta por pessoa é a única que fecha no centavo.
  const billByPerson =
    bill !== null &&
    (byPerson || bill.serviceFee !== null || bill.shares.some((share) => share.status !== 'OPEN'))
      ? bill
      : null;

  const receivable = detail.orders.filter((order) => order.canReceive);
  const selected = receivable.filter((order) => !excluded.has(order.id));
  const selectedCents = selected.reduce((sum, order) => sum + order.total, 0);
  const feeCents = withServiceFee ? diningServiceFeeCents(selectedCents) : 0;
  const summary = detail.financialSummary;
  const methods = receiptOptions(bill?.methods ?? [], null) as TablePaymentMethod[];

  async function changeBill(action: Promise<ActionResult<TableBillDto>>) {
    let changed: TableBillDto | null = null;
    try {
      const result = await action;
      if (result.success) changed = result.data;
      else toast.error(result.error.message);
      return result.success;
    } catch {
      toast.error('Não foi possível atualizar a conta. Confira a internet e tente de novo.');
      return false;
    } finally {
      onBillChange(changed);
    }
  }

  async function printBill() {
    setPrinting(true);
    try {
      const sheet = (
        <DiningBillPrint
          detail={detail}
          printedAt={new Date().toISOString()}
          withServiceFee={withServiceFee}
        />
      );
      await printThermal([sheet], readPaperWidth(), `Conta ${detail.table.label}`);
    } catch {
      toast.error('Não foi possível imprimir a conta. Tente de novo.');
    } finally {
      setPrinting(false);
    }
  }

  function toggle(orderId: string) {
    setExcluded((current) => {
      const next = new Set(current);
      if (!next.delete(orderId)) next.add(orderId);
      return next;
    });
  }

  return (
    <>
      <section className="py-6" aria-labelledby="session-orders-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="session-orders-title" className="text-text-primary text-lg font-bold">
            Pedidos
          </h2>
          {detail.canLaunchOrder ? (
            <Button asChild variant="outline">
              <Link href={`/dashboard/pos?mesa=${encodeURIComponent(detail.table.id)}`}>
                <Plus aria-hidden="true" /> Lançar pedido
              </Link>
            </Button>
          ) : null}
        </div>
        {detail.needsPresenceCheck ? (
          <p className="bg-warning-light text-text-primary mt-3 rounded-lg p-3 text-sm">
            Primeiro pedido desta mesa: confira se há alguém nela antes de aceitar.
          </p>
        ) : null}
        <ul className="divide-border mt-3 divide-y">
          {detail.orders.map((order) => (
            <li key={order.id} className="py-4">
              <div className="flex items-start gap-3">
                {order.canReceive && !billByPerson ? (
                  <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      className="accent-brand-600 h-5 w-5"
                      checked={!excluded.has(order.id)}
                      onChange={() => toggle(order.id)}
                    />
                    <span className="sr-only">Receber o pedido #{order.orderNumber}</span>
                  </label>
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-text-primary min-w-0 font-semibold break-words">
                      <Link
                        href={`/dashboard/orders?query=${encodeURIComponent(`#${order.orderNumber}`)}`}
                        className="text-brand-600 focus-visible:ring-brand-500 font-mono underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
                      >
                        #{order.orderNumber}
                      </Link>
                      {order.customerName ? ` · ${order.customerName}` : ''}
                    </p>
                    <strong className="text-text-primary shrink-0 font-mono">
                      {formatCurrency(order.total)}
                    </strong>
                  </div>
                  <p className="text-text-secondary mt-1 text-sm">
                    {orderStatusLabels[order.status] ?? order.status} · {paymentLabel(order)}
                    {order.originalTableLabel !== detail.table.label
                      ? ` · pedido feito na ${order.originalTableLabel}`
                      : ''}
                  </p>
                  <ul className="text-text-primary mt-2 space-y-1 text-sm">
                    {order.items.map((item) => (
                      <li key={item.id} className="flex justify-between gap-3">
                        <span className="min-w-0 break-words">
                          {item.quantity}× {item.name}
                          {item.details.length || item.notes ? (
                            <span className="text-text-secondary block">
                              {[...item.details, item.notes].filter(Boolean).join(', ')}
                            </span>
                          ) : null}
                        </span>
                        <span className="text-text-secondary shrink-0 font-mono">
                          {formatCurrency(item.totalCents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {order.nextAction ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-3"
                      disabled={busyId !== null}
                      onClick={() => onOrderAction(order)}
                    >
                      {busyId === `order:${order.id}` ? (
                        <Loader2 className="animate-spin" aria-hidden="true" />
                      ) : order.nextAction === 'SERVE' ? (
                        <Utensils aria-hidden="true" />
                      ) : (
                        <Check aria-hidden="true" />
                      )}
                      {order.nextAction === 'SERVE' ? 'Marcar como servido' : 'Aceitar pedido'}
                      <span className="sr-only"> #{order.orderNumber}</span>
                    </Button>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="py-6" aria-labelledby="session-summary-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="session-summary-title" className="text-text-primary text-lg font-bold">
            Conta
          </h2>
          <Button
            type="button"
            variant="outline"
            disabled={summary.consideredOrderCount === 0 || printing}
            onClick={() => void printBill()}
          >
            <Printer aria-hidden="true" /> Imprimir conta
          </Button>
        </div>
        {billByPerson ? (
          <div className="mt-3">
            <TableBillPanel
              bill={billByPerson}
              onUpdate={(input) =>
                changeBill(
                  updateTableBillAction(storeId, { sessionId: detail.sessionId, ...input }),
                )
              }
              onPay={(input) =>
                changeBill(
                  registerTablePaymentAction(storeId, { sessionId: detail.sessionId, ...input }),
                )
              }
              onConfirmPix={(paymentId) =>
                changeBill(
                  confirmTablePaymentAction(storeId, { sessionId: detail.sessionId, paymentId }),
                )
              }
              onCancelPayment={(paymentId) =>
                changeBill(
                  cancelTablePaymentAction(storeId, { sessionId: detail.sessionId, paymentId }),
                )
              }
            />
            {billByPerson.settled ? null : (
              <p className="text-text-primary mt-3 flex items-baseline justify-between gap-3">
                Falta receber
                <strong className="font-mono text-lg">
                  {formatCurrency(billByPerson.remainingCents + billByPerson.waitingCents)}
                </strong>
              </p>
            )}
          </div>
        ) : (
          <>
            <dl className="mt-3 space-y-2">
              {(
                [
                  ['Total da mesa', summary.totalConsideredCents, 'text-text-primary'],
                  ['Já pago', summary.paidCents, 'text-success'],
                  ['Falta receber', summary.pendingCents, 'text-text-primary'],
                ] as const
              ).map(([label, value, tone]) => (
                <div key={label} className="flex items-baseline justify-between gap-4">
                  <dt className="text-text-secondary text-sm">{label}</dt>
                  <dd className={`${tone} font-mono font-bold`}>{formatCurrency(value)}</dd>
                </div>
              ))}
            </dl>

            {receivable.length && bill?.canReceive ? (
              <Button
                type="button"
                variant="outline"
                className="mt-4"
                onClick={() => setByPerson(true)}
              >
                <Users aria-hidden="true" /> Receber por pessoa
              </Button>
            ) : null}

            {receivable.length ? (
              <div className="border-border mt-5 space-y-4 border-t pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span id="split-people-label" className="text-text-primary text-sm font-medium">
                    Dividir por
                  </span>
                  <div
                    className="flex items-center gap-2"
                    role="group"
                    aria-labelledby="split-people-label"
                  >
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Menos uma pessoa"
                      disabled={people <= 1}
                      onClick={() => setPeople((current) => Math.max(1, current - 1))}
                    >
                      <Minus aria-hidden="true" />
                    </Button>
                    <span
                      className="text-text-primary min-w-20 text-center text-sm"
                      aria-live="polite"
                    >
                      {people} {people === 1 ? 'pessoa' : 'pessoas'}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Mais uma pessoa"
                      disabled={people >= 50}
                      onClick={() => setPeople((current) => Math.min(50, current + 1))}
                    >
                      <Plus aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                <label className="text-text-primary flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="accent-brand-600 h-5 w-5 shrink-0"
                    checked={withServiceFee}
                    onChange={(event) => setWithServiceFee(event.target.checked)}
                  />
                  Calcular {DINING_SERVICE_FEE_PERCENT}% de serviço (opcional para o cliente)
                </label>
                <dl className="bg-surface-secondary space-y-2 rounded-xl p-4 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-text-secondary">
                      {selected.length} {selected.length === 1 ? 'pedido' : 'pedidos'} para receber
                    </dt>
                    <dd className="text-text-primary font-mono font-bold">
                      {formatCurrency(selectedCents)}
                    </dd>
                  </div>
                  {feeCents > 0 ? (
                    <div className="flex justify-between gap-4">
                      <dt className="text-text-secondary">Com serviço, cobrar</dt>
                      <dd className="text-text-primary font-mono font-bold">
                        {formatCurrency(selectedCents + feeCents)}
                      </dd>
                    </div>
                  ) : null}
                  {people > 1 && selectedCents > 0 ? (
                    <div className="flex justify-between gap-4">
                      <dt className="text-text-secondary">Cada pessoa</dt>
                      <dd className="text-text-primary text-right font-mono font-bold">
                        {splitLabel(selectedCents + feeCents, people)}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {feeCents > 0 ? (
                  <p className="text-text-secondary text-sm">
                    O serviço é só um cálculo: ele não entra no valor recebido nem nos relatórios.
                  </p>
                ) : null}
                <ReceiveDialog
                  options={methods}
                  agreed={null}
                  trigger={
                    <Button
                      type="button"
                      className="w-full"
                      disabled={!selected.length || !methods.length || busyId !== null}
                    >
                      <ReceiptText aria-hidden="true" /> Receber {formatCurrency(selectedCents)}
                    </Button>
                  }
                  copy={(method) => ({
                    title: method
                      ? `Recebeu ${formatCurrency(selectedCents)} em ${TABLE_PAYMENT_LABEL[method]}?`
                      : `Recebeu ${formatCurrency(selectedCents)}?`,
                    description: `${selected.length === 1 ? `O pedido #${selected[0]?.orderNumber} da ${detail.table.label} será marcado como pago` : `${selected.length} pedidos da ${detail.table.label} serão marcados como pagos`}. Confirme só depois de ver o valor no caixa ou na maquininha.`,
                    confirmLabel: 'Confirmar recebimento',
                  })}
                  onConfirm={(method) => onReceive(selected, method)}
                />
                {methods.length ? null : (
                  <p className="text-text-secondary text-sm">
                    A loja não tem forma de pagamento para mesas. Veja em Minha loja, Pagamentos.
                  </p>
                )}
              </div>
            ) : summary.pendingCents > 0 ? (
              <p className="text-text-secondary mt-4 text-sm">
                O valor em aberto não pode ser recebido por aqui: ele é de Pix online ou precisa de
                revisão no pedido.
              </p>
            ) : summary.consideredOrderCount > 0 ? (
              <Badge variant="success" className="mt-4">
                Conta paga
              </Badge>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}
