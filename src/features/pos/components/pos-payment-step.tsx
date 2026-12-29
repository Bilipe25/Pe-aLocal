'use client';

import { ArrowLeft, Check, Copy, Loader2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { ReceiptMethodPicker } from '@/components/dashboard/receipt-method-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cashTenderOptions } from '@/domain/orders/cash-tender';
import { RECEIPT_METHOD_LABEL } from '@/domain/orders/receipt-methods';
import { cn, formatCurrency } from '@/lib/utils';

import { isInvalidPosMoney, parsePosMoneyToCents } from '../pos-client-utils';
import type { PosPayment, PosPaymentMethod } from '../pos-types';
import { PosPixQr } from './pos-print';

/** Receber agora no balcão, combinar para depois, ou combinar a entrega. */
export type PosPaymentStepKind = 'receive' | 'later' | 'delivery';

const TITLE: Record<PosPaymentStepKind, string> = {
  receive: 'Receber',
  later: 'Receber depois',
  delivery: 'Pagamento',
};
const QUESTION: Record<PosPaymentStepKind, string> = {
  receive: 'Como vai pagar?',
  later: 'Como o cliente deve pagar?',
  delivery: 'Como o cliente vai pagar?',
};

/** Etapa de pagamento: toma o lugar do pedido no painel, sem esconder o total nem o botão. */
export function PosPaymentStep({
  kind,
  methods,
  total,
  totalReady,
  blocked,
  sending,
  canConfirmPayment,
  pixPayload,
  pixKey,
  summary,
  alerts,
  onBack,
  onConfirm,
}: {
  kind: PosPaymentStepKind;
  methods: PosPaymentMethod[];
  total: number;
  /** Falso enquanto o servidor recalcula: o valor na tela ainda pode mudar. */
  totalReady: boolean;
  blocked: boolean;
  sending: boolean;
  canConfirmPayment: boolean;
  pixPayload: string | null;
  pixKey: string | null | undefined;
  summary: string;
  alerts: ReactNode;
  onBack: () => void;
  onConfirm: (payment: PosPayment) => void;
}) {
  const id = useId();
  const [chosen, setChosen] = useState<PosPaymentMethod | null>(null);
  const [cash, setCash] = useState<'exact' | 'other' | number | null>(null);
  const [other, setOther] = useState('');
  const [copied, setCopied] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  // Forma desligada no meio da venda: desmarca e avisa, sem escolher outra pela pessoa.
  const method = chosen && methods.includes(chosen) ? chosen : null;
  const asksCash = method === 'CASH' && kind !== 'later';
  const tendered =
    cash === 'other' ? parsePosMoneyToCents(other) : cash === 'exact' ? total : (cash ?? undefined);
  const unreadable = cash === 'other' && isInvalidPosMoney(other);
  const missing = tendered != null && tendered < total ? total - tendered : 0;
  const cashReady = !asksCash || (tendered != null && missing === 0);
  const notes = cashTenderOptions(total);
  // O total mudou depois da escolha: a nota marcada continua à vista.
  if (typeof cash === 'number' && !notes.includes(cash)) notes.unshift(cash);
  const receives =
    canConfirmPayment && (kind === 'receive' || (kind === 'delivery' && method === 'PIX'));
  const showsPix = method === 'PIX' && kind !== 'later';
  const disabled = blocked || !totalReady || !method || !cashReady;
  const needsAmount = asksCash && tendered == null && !unreadable;

  useEffect(() => headingRef.current?.focus(), []);

  function confirm(paidNow: boolean) {
    if (!method) return;
    onConfirm({
      method,
      paidNow,
      changeFor: asksCash && cash !== 'exact' ? tendered : undefined,
    });
  }

  // Enter confirma, menos quando o foco está em um campo ou em outro botão.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Enter' || event.repeat || event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          'input:not([type="radio"]), textarea, select, button, a, summary, [role="menuitem"], [contenteditable="true"]',
        )
      ) {
        return;
      }
      const button = confirmRef.current;
      if (!button || button.disabled || button.closest('[inert]')) return;
      event.preventDefault();
      button.click();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function copyPix() {
    if (!pixPayload) return;
    try {
      await navigator.clipboard.writeText(pixPayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      toast.error('Não foi possível copiar. Mostre o QR Code ao cliente.');
    }
  }

  const cashChoices: Array<{ value: 'exact' | 'other' | number; label: string }> = [
    { value: 'exact', label: kind === 'delivery' ? 'Sem troco' : 'Certinho' },
    ...notes.map((note) => ({ value: note, label: formatCurrency(note).replace(/,00$/, '') })),
    { value: 'other', label: 'Outro' },
  ];

  return (
    <>
      <div className="border-border flex min-h-14 items-center gap-1 border-b px-1 md:border-b-0 md:px-2 md:pt-2">
        <Button
          variant="ghost"
          size="icon"
          className="size-11 shrink-0"
          aria-label="Voltar ao pedido"
          onClick={onBack}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <h2 ref={headingRef} tabIndex={-1} className="text-lg font-bold focus:outline-none">
          {TITLE[kind]}
        </h2>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 xl:px-5">
        <div className="text-center">
          <p className="text-text-secondary text-sm">
            {kind === 'receive' ? 'Total a receber' : 'Total do pedido'}
            {totalReady ? '' : ' · Atualizando'}
          </p>
          <p className="text-text-primary text-4xl font-bold whitespace-nowrap">
            {formatCurrency(total)}
          </p>
        </div>

        {methods.length > 0 ? (
          <ReceiptMethodPicker
            legend={QUESTION[kind]}
            options={methods}
            value={method}
            onChange={setChosen}
          />
        ) : (
          <p
            role="alert"
            className="bg-warning-light text-warning rounded-xl p-3 text-sm font-semibold"
          >
            Nenhuma forma de pagamento está ligada para este tipo de pedido.
          </p>
        )}
        {chosen && !method ? (
          <p
            role="alert"
            className="bg-warning-light text-warning rounded-xl p-3 text-sm font-semibold"
          >
            {RECEIPT_METHOD_LABEL[chosen]} não está disponível agora. Escolha outra forma de
            pagamento.
          </p>
        ) : null}

        {asksCash ? (
          <div className="space-y-3">
            <fieldset>
              <legend className="text-text-primary text-sm font-semibold">
                {kind === 'delivery' ? 'Precisa de troco para quanto?' : 'Quanto o cliente deu?'}
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {cashChoices.map((choice) => (
                  <label
                    key={choice.value}
                    className={cn(
                      'border-border text-text-primary has-[input:focus-visible]:ring-brand-600 flex min-h-12 min-w-14 flex-auto cursor-pointer items-center justify-center rounded-xl border px-1.5 text-sm font-semibold whitespace-nowrap has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-offset-2',
                      cash === choice.value
                        ? 'border-garrafa-900! bg-garrafa-50 text-garrafa-900'
                        : 'hover:bg-surface-secondary',
                    )}
                  >
                    <input
                      type="radio"
                      name={`${id}-cash`}
                      className="sr-only"
                      checked={cash === choice.value}
                      onChange={() => setCash(choice.value)}
                    />
                    {choice.label}
                  </label>
                ))}
              </div>
            </fieldset>
            {cash === 'other' ? (
              <label className="block text-sm font-semibold">
                {kind === 'delivery' ? 'Troco para (R$)' : 'Valor recebido (R$)'}
                <Input
                  autoFocus
                  className="mt-1 h-12"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="Ex.: 60,00"
                  value={other}
                  aria-invalid={unreadable || missing > 0}
                  onChange={(event) => setOther(event.target.value)}
                  onKeyDown={(event) => {
                    // O primeiro Enter só sai do campo; o próximo confirma.
                    if (event.key !== 'Enter' || event.ctrlKey || event.metaKey) return;
                    event.preventDefault();
                    confirmRef.current?.focus();
                  }}
                />
              </label>
            ) : null}
            <div role="status">
              {unreadable ? (
                <p className="text-error text-sm font-semibold">
                  Valor inválido. Digite assim: 60,00
                </p>
              ) : missing > 0 ? (
                <p className="bg-error-light text-error flex min-h-14 items-center justify-between gap-3 rounded-xl px-4 font-semibold">
                  Falta <span className="text-2xl font-bold">{formatCurrency(missing)}</span>
                </p>
              ) : tendered != null && tendered > total ? (
                <p className="bg-warning-light text-warning flex min-h-14 items-center justify-between gap-3 rounded-xl px-4 font-semibold">
                  {kind === 'delivery' ? 'Levar de troco' : 'Troco'}
                  <span className="text-2xl font-bold whitespace-nowrap">
                    {formatCurrency(tendered - total)}
                  </span>
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {showsPix ? (
          <section className="text-center" aria-label="Pix para o cliente pagar">
            {pixPayload ? (
              <>
                <PosPixQr value={pixPayload} label={`QR Code Pix de ${formatCurrency(total)}`} />
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3 min-h-11"
                  onClick={() => void copyPix()}
                >
                  {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                  {copied ? 'Código copiado' : 'Copiar código Pix'}
                </Button>
                <p className="text-text-secondary mt-3 text-sm wrap-anywhere">Chave: {pixKey}</p>
              </>
            ) : (
              <p className="text-text-secondary text-sm wrap-anywhere">
                {totalReady
                  ? `Chave Pix: ${pixKey ?? '—'}`
                  : 'O QR Code aparece quando o total terminar de atualizar.'}
              </p>
            )}
            {receives ? (
              <p className="text-text-primary mt-1 text-sm font-semibold">
                Confira no app do banco se o Pix caiu.
              </p>
            ) : null}
          </section>
        ) : null}
        {method === 'CARD_IN_PERSON' && kind === 'receive' ? (
          <p className="text-text-primary text-center text-sm font-semibold">
            Cobre {formatCurrency(total)} na maquininha e confirme aqui.
          </p>
        ) : null}
        {kind === 'delivery' && method && method !== 'PIX' ? (
          <p className="text-text-secondary text-center text-sm">
            O pagamento é recebido na entrega.
          </p>
        ) : null}
        {!canConfirmPayment ? (
          <p className="bg-info-light text-info rounded-xl p-3 text-sm">
            Seu acesso não recebe pagamentos. O pedido fica como a receber.
          </p>
        ) : null}

        <button
          type="button"
          className="border-border hover:bg-surface-secondary focus-visible:ring-brand-600 hidden min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-4 text-left text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none md:flex"
          onClick={onBack}
        >
          {summary} <span className="text-brand-700">Ver</span>
        </button>
      </div>
      <div className="border-border space-y-2 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))] xl:px-5">
        {alerts}
        {needsAmount ? (
          <p className="text-text-secondary text-center text-sm">
            {kind === 'delivery' ? 'Marque se precisa de troco.' : 'Marque quanto o cliente deu.'}
          </p>
        ) : null}
        <Button
          ref={confirmRef}
          size="lg"
          className="min-h-12 w-full"
          disabled={disabled}
          data-pos-finalize=""
          onClick={() => confirm(receives)}
        >
          {sending ? (
            <>
              <Loader2 className="animate-spin" aria-hidden="true" /> Enviando…
            </>
          ) : (
            <>
              <Check aria-hidden="true" />
              {receives ? `Recebi ${formatCurrency(total)}` : 'Enviar pedido'}
              {disabled ? null : (
                <kbd
                  aria-hidden="true"
                  className="ml-1 hidden rounded border border-white/40 px-1.5 text-xs xl:inline"
                >
                  Enter
                </kbd>
              )}
            </>
          )}
        </Button>
        {receives && method === 'PIX' ? (
          <Button
            variant="ghost"
            className="text-brand-700 min-h-11 w-full"
            disabled={disabled}
            onClick={() => confirm(false)}
          >
            Enviar e receber depois
          </Button>
        ) : null}
      </div>
    </>
  );
}
