'use client';

import {
  Banknote,
  Check,
  CreditCard,
  Loader2,
  Minus,
  Plus,
  QrCode,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Switch } from '@/components/ui/switch';
import { MAX_TABLE_PEOPLE, type TableBillShare } from '@/domain/table-bill';
import { PosPixQr } from '@/features/pos/components/pos-print';
import { buildStaticPixPayload } from '@/lib/pix/br-code';
import { cn, formatCurrency } from '@/lib/utils';
import type { RegisterTablePaymentInput, UpdateTableBillInput } from '@/schemas/table-bill';
import type { TableBillDto, TablePaymentMethod } from '@/types/table-bill';

import { formatFeePercent, paymentLabel, TABLE_PAYMENT_LABEL } from './presentation';

const PEOPLE_DELAY_MS = 500;
const METHOD_ICON: Record<TablePaymentMethod, LucideIcon> = {
  PIX: QrCode,
  CARD_IN_PERSON: CreditCard,
  CASH: Banknote,
};

/** "R$ 41,03 para cada" ou, quando sobra centavo, "1 × R$ 3,34 e 2 × R$ 3,33". */
export function splitDescription(shares: readonly TableBillShare[]) {
  const counts = new Map<number, number>();
  for (const share of shares) {
    if (share.status !== 'OPEN') continue;
    counts.set(share.amountCents, (counts.get(share.amountCents) ?? 0) + 1);
  }
  const parts = [...counts];
  if (!parts.length) {
    return shares.some((share) => share.status === 'WAITING')
      ? 'Falta o caixa confirmar'
      : 'Todos já pagaram';
  }
  if (parts.length === 1) return `${formatCurrency(parts[0]![0])} para cada`;
  return parts.map(([amount, people]) => `${people} × ${formatCurrency(amount)}`).join(' e ');
}

function shareStatus(share: TableBillShare) {
  if (share.status === 'PAID') return 'Pago';
  if (share.status === 'WAITING') return 'Aguardando';
  return formatCurrency(share.amountCents);
}

type PaymentInput = Omit<RegisterTablePaymentInput, 'sessionId'>;

/**
 * Conta da mesa por pessoa, igual para o garçom e para o caixa. Os valores vêm
 * sempre do servidor; aqui só se escolhe quem paga e como.
 */
export function TableBillPanel({
  bill,
  onUpdate,
  onPay,
  onConfirmPix,
  onCancelPayment,
}: {
  bill: TableBillDto;
  onUpdate: (input: Omit<UpdateTableBillInput, 'sessionId'>) => Promise<boolean>;
  onPay: (input: PaymentInput) => Promise<boolean>;
  onConfirmPix?: (paymentId: string) => Promise<boolean>;
  onCancelPayment: (paymentId: string) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const [draftPeople, setDraftPeople] = useState<number | null>(null);
  const [person, setPerson] = useState<number | null>(null);
  const [method, setMethod] = useState<TablePaymentMethod | null>(null);
  const [seenConsumption, setSeenConsumption] = useState(bill.consumptionCents);
  const timer = useRef<number | undefined>(undefined);
  // A mesma tentativa usa a mesma chave: tocar de novo depois de uma falha não cobra duas vezes.
  const attempt = useRef<{ intent: string; key: string } | null>(null);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const people = draftPeople ?? bill.people;
  const minimumPeople = Math.max(
    1,
    ...bill.shares.filter((share) => share.status !== 'OPEN').map((share) => share.personNumber),
  );
  const selected =
    bill.shares.find((share) => share.personNumber === person) ??
    bill.shares.find((share) => share.status === 'OPEN') ??
    bill.shares.find((share) => share.status === 'WAITING') ??
    null;
  const chosenMethod = method && bill.methods.includes(method) ? method : null;
  const locked = busy || draftPeople !== null;

  async function change(action: () => Promise<boolean>) {
    setBusy(true);
    try {
      return await action();
    } finally {
      setBusy(false);
    }
  }

  function changePeople(next: number) {
    setDraftPeople(next);
    window.clearTimeout(timer.current);
    // Vários toques seguidos viram uma alteração só.
    timer.current = window.setTimeout(async () => {
      await change(() => onUpdate({ people: next }));
      setDraftPeople(null);
    }, PEOPLE_DELAY_MS);
  }

  function pay(share: TableBillShare, paymentMethod: TablePaymentMethod) {
    const intent = [share.personNumber, paymentMethod, share.amountCents, bill.totalCents].join();
    if (attempt.current?.intent !== intent) {
      attempt.current = { intent, key: crypto.randomUUID() };
    }
    const { key } = attempt.current;
    return change(async () => {
      const done = await onPay({
        idempotencyKey: key,
        personNumber: share.personNumber,
        people: bill.people,
        method: paymentMethod,
        expectedTotalCents: bill.totalCents,
        expectedAmountCents: share.amountCents,
      });
      if (done) {
        attempt.current = null;
        setMethod(null);
        // O Pix fica na tela até o caixa confirmar; os outros seguem para a próxima pessoa.
        setPerson(paymentMethod === 'PIX' && !bill.canConfirmPix ? share.personNumber : null);
      }
      return done;
    });
  }

  if (bill.consumptionCents === 0 && bill.totalCents === 0) {
    return (
      <p className="bg-surface border-border text-text-secondary rounded-2xl border p-4 text-sm">
        Esta mesa não tem consumo.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {bill.consumptionCents !== seenConsumption ? (
        <div
          role="alert"
          className="bg-warning-light text-text-primary flex items-center gap-3 rounded-2xl p-4 text-sm"
        >
          <p className="min-w-0 flex-1">
            <strong className="block">
              {bill.consumptionCents > seenConsumption
                ? 'Entrou item novo. A conta foi recalculada.'
                : 'Um item saiu. A conta foi recalculada.'}
            </strong>
            O consumo era {formatCurrency(seenConsumption)} e agora é{' '}
            {formatCurrency(bill.consumptionCents)}.
          </p>
          <Button
            type="button"
            variant="outline"
            className="h-12 shrink-0"
            onClick={() => setSeenConsumption(bill.consumptionCents)}
          >
            Entendi
          </Button>
        </div>
      ) : null}

      <dl className="bg-surface border-border divide-border text-text-primary divide-y rounded-2xl border px-4">
        <div className="flex min-h-12 items-center justify-between gap-3 py-2">
          <dt>Consumo · {bill.itemCount === 1 ? '1 item' : `${bill.itemCount} itens`}</dt>
          <dd className="font-semibold">{formatCurrency(bill.consumptionCents)}</dd>
        </div>
        {bill.serviceFee ? (
          <div className="flex min-h-14 items-center justify-between gap-3 py-1.5">
            <dt>
              <label htmlFor={`service-fee-${bill.sessionId}`} className="block">
                Serviço {formatFeePercent(bill.serviceFee.basisPoints)}% (opcional)
              </label>
              <span className="text-text-secondary text-sm">
                {bill.serviceFee.waived
                  ? 'Retirado a pedido do cliente'
                  : formatCurrency(bill.serviceFeeCents)}
              </span>
            </dt>
            <dd>
              <Switch
                className="pointer-coarse:h-12 pointer-coarse:before:inset-y-3"
                id={`service-fee-${bill.sessionId}`}
                checked={!bill.serviceFee.waived}
                disabled={locked}
                onCheckedChange={(checked) => void change(() => onUpdate({ waiveFee: !checked }))}
              />
            </dd>
          </div>
        ) : null}
        <div className="flex min-h-14 items-center justify-between gap-3 py-2 text-xl font-bold">
          <dt>Total</dt>
          <dd>{formatCurrency(bill.totalCents)}</dd>
        </div>
        {bill.receivedCents > 0 ? (
          <div className="text-success flex min-h-12 items-center justify-between gap-3 py-2">
            <dt>Já recebido</dt>
            <dd className="font-semibold">{formatCurrency(bill.receivedCents)}</dd>
          </div>
        ) : null}
      </dl>

      {bill.settled ? (
        <p
          role="status"
          className="bg-success-light text-success flex items-center gap-2 rounded-2xl p-4 font-bold"
        >
          <Check className="size-5" aria-hidden="true" /> Conta paga
        </p>
      ) : (
        <>
          <div className="bg-surface border-border flex items-center justify-between gap-3 rounded-2xl border py-2 pr-2 pl-4">
            <div>
              <p id={`split-${bill.sessionId}`} className="text-text-primary font-bold">
                Dividir por
              </p>
              <p className="text-text-secondary text-sm">
                {draftPeople === null ? splitDescription(bill.shares) : 'Calculando…'}
              </p>
            </div>
            <div
              role="group"
              aria-labelledby={`split-${bill.sessionId}`}
              className="border-border-strong flex shrink-0 items-center rounded-xl border"
            >
              <button
                type="button"
                aria-label="Menos uma pessoa"
                className="text-text-primary focus-visible:ring-brand-600 flex size-12 items-center justify-center rounded-xl focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40"
                disabled={busy || people <= minimumPeople}
                onClick={() => changePeople(people - 1)}
              >
                <Minus className="size-5" aria-hidden="true" />
              </button>
              <span
                aria-live="polite"
                className="text-text-primary min-w-6 text-center text-lg font-bold tabular-nums"
              >
                {people}
              </span>
              <button
                type="button"
                aria-label="Mais uma pessoa"
                className="text-text-primary focus-visible:ring-brand-600 flex size-12 items-center justify-center rounded-xl focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40"
                disabled={busy || people >= MAX_TABLE_PEOPLE}
                onClick={() => changePeople(people + 1)}
              >
                <Plus className="size-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {bill.canReceive ? (
            <div className="grid grid-cols-3 gap-2.5" role="group" aria-label="Quem está pagando">
              {bill.shares.map((share) => {
                const current = share.personNumber === selected?.personNumber;
                return (
                  <button
                    key={share.personNumber}
                    type="button"
                    aria-pressed={current}
                    disabled={locked}
                    onClick={() => {
                      setPerson(share.personNumber);
                      setMethod(null);
                    }}
                    className={cn(
                      'border-border-strong bg-surface text-text-primary focus-visible:ring-brand-600 min-h-14 rounded-2xl border px-1 py-2 focus-visible:ring-2 focus-visible:outline-none',
                      share.status === 'PAID' && 'border-success/30! bg-success-light text-success',
                      share.status === 'WAITING' &&
                        'border-warning/40! bg-warning-light text-warning',
                      current && 'ring-brand-600 ring-2',
                      current && share.status === 'OPEN' && 'bg-brand-50 text-brand-800',
                    )}
                  >
                    <span className="block text-sm leading-tight font-bold">
                      Pessoa {share.personNumber}
                    </span>
                    <span className="text-sm leading-tight">{shareStatus(share)}</span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {bill.canReceive && bill.receiveBlockedReason ? (
            <p role="status" className="bg-warning-light text-text-primary rounded-2xl p-4 text-sm">
              {bill.receiveBlockedReason}
            </p>
          ) : bill.canReceive && selected ? (
            <SharePayment
              key={selected.personNumber}
              bill={bill}
              share={selected}
              method={chosenMethod}
              disabled={locked}
              onMethod={setMethod}
              onPay={(paymentMethod) => pay(selected, paymentMethod)}
              onConfirmPix={onConfirmPix && ((paymentId) => change(() => onConfirmPix(paymentId)))}
              onCancelPayment={(paymentId) => change(() => onCancelPayment(paymentId))}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

function SharePayment({
  bill,
  share,
  method,
  disabled,
  onMethod,
  onPay,
  onConfirmPix,
  onCancelPayment,
}: {
  bill: TableBillDto;
  share: TableBillShare;
  method: TablePaymentMethod | null;
  disabled: boolean;
  onMethod: (method: TablePaymentMethod) => void;
  onPay: (method: TablePaymentMethod) => Promise<boolean>;
  onConfirmPix?: (paymentId: string) => Promise<boolean>;
  onCancelPayment: (paymentId: string) => Promise<boolean>;
}) {
  const amount = formatCurrency(share.amountCents);
  const who = `Pessoa ${share.personNumber}`;

  if (share.status === 'PAID') {
    return (
      <div className="bg-surface border-border text-text-primary flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4">
        <p>
          <strong>{who}</strong> pagou {amount} em {paymentLabel(share.method)}.
        </p>
        {bill.canConfirmPix && share.paymentId ? (
          <CancelPayment
            who={who}
            amount={amount}
            onCancel={() => onCancelPayment(share.paymentId!)}
          />
        ) : null}
      </div>
    );
  }

  if (share.status === 'WAITING' && share.paymentId) {
    const { paymentId } = share;
    return (
      <div className="bg-surface border-border space-y-3 rounded-2xl border p-4 text-center">
        <PixCode bill={bill} share={share} />
        {bill.canConfirmPix && onConfirmPix ? (
          <ConfirmDialog
            title={`O Pix de ${amount} caiu?`}
            description="Confirme só depois de ver o valor na conta da loja."
            confirmLabel="Confirmar Pix"
            pendingLabel="Confirmando…"
            onConfirm={() => onConfirmPix(paymentId)}
            trigger={
              <Button className="h-14 w-full text-base" disabled={disabled}>
                <Check aria-hidden="true" /> Confirmar Pix de {amount}
              </Button>
            }
          />
        ) : (
          <p
            role="status"
            className="text-text-secondary flex items-center justify-center gap-2 text-sm"
          >
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Aguardando o caixa confirmar
          </p>
        )}
        <CancelPayment who={who} amount={amount} onCancel={() => onCancelPayment(paymentId)} />
      </div>
    );
  }

  // A pessoa foi incluída na divisão, mas não sobrou valor para ela.
  if (share.amountCents === 0) return null;

  if (!bill.methods.length) {
    return (
      <p className="bg-warning-light text-text-primary rounded-2xl p-4 text-sm">
        A loja não tem forma de pagamento para mesas. Veja em Minha loja, Pagamentos.
      </p>
    );
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-2.5" role="group" aria-label={`Como ${who} vai pagar`}>
        {bill.methods.map((option) => {
          const Icon = METHOD_ICON[option];
          return (
            <button
              key={option}
              type="button"
              aria-pressed={method === option}
              disabled={disabled}
              onClick={() => onMethod(option)}
              className={cn(
                'border-border-strong bg-surface text-text-primary focus-visible:ring-brand-600 flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none',
                method === option && 'border-brand-600! text-brand-800 ring-brand-600 ring-1',
              )}
            >
              <Icon className="size-6" aria-hidden="true" />
              {TABLE_PAYMENT_LABEL[option]}
            </button>
          );
        })}
      </div>
      {method === 'PIX' && !bill.canConfirmPix ? (
        <div className="bg-surface border-border space-y-3 rounded-2xl border p-4 text-center">
          <PixCode bill={bill} share={share} />
          <Button
            className="h-14 w-full text-base"
            disabled={disabled}
            onClick={() => void onPay('PIX')}
          >
            O cliente pagou, avisar o caixa
          </Button>
        </div>
      ) : method ? (
        <div className="bg-surface border-border space-y-3 rounded-2xl border p-4 text-center">
          {method === 'PIX' ? <PixCode bill={bill} share={share} /> : null}
          <ConfirmDialog
            title={`Recebeu ${amount} em ${TABLE_PAYMENT_LABEL[method]}?`}
            description={
              method === 'PIX'
                ? 'Confirme só depois de ver o valor na conta da loja.'
                : `O pagamento da ${who} fica registrado no seu nome.`
            }
            confirmLabel="Recebi"
            cancelLabel="Ainda não"
            pendingLabel="Registrando…"
            onConfirm={() => onPay(method)}
            trigger={
              <Button className="h-14 w-full text-base" disabled={disabled}>
                <Check aria-hidden="true" /> Recebi {amount}
              </Button>
            }
          />
        </div>
      ) : null}
    </>
  );
}

function PixCode({ bill, share }: { bill: TableBillDto; share: TableBillShare }) {
  const payload = bill.pix
    ? buildStaticPixPayload({ ...bill.pix, amountCents: share.amountCents })
    : null;
  if (!payload) {
    return (
      <p className="text-text-primary text-sm">
        Não foi possível montar o QR do Pix. Confira a chave em Minha loja, Pagamentos.
      </p>
    );
  }
  const amount = formatCurrency(share.amountCents);
  return (
    <div>
      <PosPixQr value={payload} label={`QR Code do Pix de ${amount}`} />
      <p className="text-text-primary mt-2 font-bold">Mostre para o cliente pagar {amount}</p>
    </div>
  );
}

function CancelPayment({
  who,
  amount,
  onCancel,
}: {
  who: string;
  amount: string;
  onCancel: () => Promise<boolean>;
}) {
  return (
    <ConfirmDialog
      title="Desfazer este pagamento?"
      description={`${amount} da ${who} volta a faltar na conta.`}
      confirmLabel="Desfazer"
      cancelLabel="Voltar"
      destructive
      onConfirm={onCancel}
      trigger={
        <Button variant="ghost" className="h-12">
          Desfazer
        </Button>
      }
    />
  );
}
