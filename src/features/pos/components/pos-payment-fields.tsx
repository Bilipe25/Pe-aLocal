'use client';

import { Check, Copy } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn, formatCurrency } from '@/lib/utils';

import type { PosModality, PosPaymentMethod } from '../pos-types';
import { PosPixQr } from './pos-print';

/** Forma de pagamento, Pix, recebimento e troco. */
export function PosPaymentFields({
  modality,
  availablePaymentMethods,
  activePaymentMethod,
  setPaymentMethod,
  setPaidNow,
  unavailableMethodLabel,
  pixPayload,
  pixKey,
  pixCopied,
  copyPixPayload,
  quoteReady,
  quoteUpdating,
  currentTotal,
  canConfirmPayment,
  canChoosePaidNow,
  activePaidNow,
  choosePaidNow,
  changeFor,
  setChangeFor,
  changeForCents,
  changeForUnreadable,
}: {
  modality: PosModality;
  availablePaymentMethods: Array<{ value: PosPaymentMethod; label: string }>;
  activePaymentMethod: PosPaymentMethod | '';
  setPaymentMethod: (value: PosPaymentMethod) => void;
  setPaidNow: (value: boolean | null) => void;
  unavailableMethodLabel: string | null;
  pixPayload: string | null;
  pixKey: string | null | undefined;
  pixCopied: boolean;
  copyPixPayload: () => Promise<void>;
  quoteReady: boolean;
  /** Com o total mudando, o troco espera para não mostrar um valor errado. */
  quoteUpdating: boolean;
  currentTotal: number;
  canConfirmPayment: boolean;
  canChoosePaidNow: boolean;
  activePaidNow: boolean;
  choosePaidNow: (value: boolean) => void;
  changeFor: string;
  setChangeFor: (value: string) => void;
  changeForCents: number | undefined;
  changeForUnreadable: boolean;
}) {
  return (
    <>
      <fieldset>
        <legend className="font-bold">Pagamento</legend>
        <div className={cn('mt-2 grid gap-2', modality === 'DELIVERY' && 'grid-cols-3')}>
          {availablePaymentMethods.map((method) => (
            <label
              key={method.value}
              className={cn(
                'border-border flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 text-sm font-semibold',
                modality === 'DELIVERY' && 'gap-1.5 px-2',
                activePaymentMethod === method.value && 'border-garrafa-900! bg-garrafa-50',
              )}
            >
              <input
                type="radio"
                name="pos-payment"
                checked={activePaymentMethod === method.value}
                onChange={() => {
                  setPaymentMethod(method.value);
                  if (modality === 'DELIVERY' && method.value !== 'PIX') {
                    setPaidNow(null);
                  }
                }}
                className="accent-garrafa-900 h-4 w-4 shrink-0"
              />
              {method.label}
            </label>
          ))}
        </div>
        {unavailableMethodLabel ? (
          <p
            role="alert"
            className="bg-warning-light text-warning mt-2 rounded-xl p-3 text-sm font-semibold"
          >
            {unavailableMethodLabel} não está disponível para este pedido. Escolha outra forma de
            pagamento.
          </p>
        ) : null}
      </fieldset>
      {activePaymentMethod === 'PIX' ? (
        <section
          className="border-border rounded-xl border p-3 text-center"
          aria-labelledby="pos-pix-heading"
        >
          <h3 id="pos-pix-heading" className="text-sm font-bold">
            Pix para o cliente pagar
          </h3>
          {pixPayload ? (
            <>
              <div className="mt-2">
                <PosPixQr
                  value={pixPayload}
                  label={`QR Code Pix de ${formatCurrency(currentTotal)}`}
                />
              </div>
              <p className="mt-2 font-mono text-lg font-bold">{formatCurrency(currentTotal)}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => void copyPixPayload()}
              >
                {pixCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {pixCopied ? 'Código copiado' : 'Copiar Pix copia e cola'}
              </Button>
              <p className="text-text-secondary mt-2 text-xs">
                Chave: {pixKey}. Confira o pagamento no app do banco antes de marcar como pago.
              </p>
            </>
          ) : (
            <p className="text-text-secondary mt-1 text-sm">
              {quoteReady
                ? `Chave Pix: ${pixKey ?? '—'}`
                : 'O QR Code aparece quando o total terminar de atualizar.'}
            </p>
          )}
        </section>
      ) : null}
      {availablePaymentMethods.length === 0 ? (
        <p role="alert" className="bg-warning-light text-warning rounded-lg p-3 text-sm">
          Nenhuma forma de pagamento está ligada para este tipo de pedido.
        </p>
      ) : null}
      {canChoosePaidNow ? (
        <fieldset>
          <legend className="text-sm font-semibold">Recebimento</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label
              className={cn(
                'border-border flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm',
                !activePaidNow && 'border-garrafa-900! bg-garrafa-50',
              )}
            >
              <input
                type="radio"
                name="pos-receipt"
                className="accent-garrafa-900 size-5 shrink-0"
                checked={!activePaidNow}
                onChange={() => choosePaidNow(false)}
              />
              Receber depois
            </label>
            <label
              className={cn(
                'border-border flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm',
                activePaidNow && 'border-garrafa-900! bg-garrafa-50',
              )}
            >
              <input
                type="radio"
                name="pos-receipt"
                className="accent-garrafa-900 size-5 shrink-0"
                checked={activePaidNow}
                onChange={() => choosePaidNow(true)}
              />
              Pago agora
            </label>
          </div>
        </fieldset>
      ) : (
        <p className="bg-info-light text-info rounded-lg p-3 text-sm">
          {canConfirmPayment
            ? 'Dinheiro e cartão são recebidos na entrega.'
            : 'Seu acesso não recebe pagamentos. O pedido fica como a receber.'}
        </p>
      )}
      {activePaymentMethod === 'CASH' ? (
        <label className="block text-sm font-semibold">
          {modality === 'DELIVERY' ? 'Precisa de troco para quanto?' : 'Valor recebido (R$)'}
          <Input
            className="mt-1"
            inputMode="decimal"
            value={changeFor}
            onChange={(event) => setChangeFor(event.target.value)}
            placeholder={modality === 'DELIVERY' ? 'Vazio se não precisar' : 'Ex.: 100,00'}
          />
          {changeForUnreadable ? (
            <span className="text-error mt-1 block text-xs">
              Valor inválido. Digite assim: 100,00
            </span>
          ) : changeForCents != null && !quoteUpdating ? (
            <span
              className={cn(
                'mt-1 block text-xs',
                changeForCents < currentTotal ? 'text-error' : 'text-success',
              )}
            >
              {changeForCents < currentTotal
                ? `Valor menor que o total (${formatCurrency(currentTotal)}).`
                : `${modality === 'DELIVERY' ? 'Levar de troco' : 'Troco'}: ${formatCurrency(changeForCents - currentTotal)}`}
            </span>
          ) : null}
        </label>
      ) : null}
    </>
  );
}
