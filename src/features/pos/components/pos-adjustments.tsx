'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { DISCOUNT_REASON_LABEL } from './pos-settings-dialog';

export type PosDiscountReason = 'COURTESY' | 'SERVICE_RECOVERY' | 'NEGOTIATED' | 'OTHER';

const FIELD = 'border-border-strong bg-surface mt-1 h-11 w-full rounded-lg border px-3';

/** Cupom e, para quem pode, desconto manual. */
export function PosAdjustments({
  couponCode,
  couponInput,
  setCouponInput,
  applyCoupon,
  removeCoupon,
  canApplyManualDiscount,
  manualDiscountMode,
  setManualDiscountMode,
  manualDiscountValue,
  setManualDiscountValue,
  manualDiscountValueUnreadable,
  manualDiscountReason,
  setManualDiscountReason,
  manualDiscountNote,
  setManualDiscountNote,
  manualDiscountNoteMissing,
}: {
  couponCode: string;
  couponInput: string;
  setCouponInput: (value: string) => void;
  applyCoupon: () => void;
  removeCoupon: () => void;
  canApplyManualDiscount: boolean;
  manualDiscountMode: 'FIXED' | 'PERCENTAGE';
  setManualDiscountMode: (value: 'FIXED' | 'PERCENTAGE') => void;
  manualDiscountValue: string;
  setManualDiscountValue: (value: string) => void;
  manualDiscountValueUnreadable: boolean;
  manualDiscountReason: PosDiscountReason;
  setManualDiscountReason: (value: PosDiscountReason) => void;
  manualDiscountNote: string;
  setManualDiscountNote: (value: string) => void;
  manualDiscountNoteMissing: boolean;
}) {
  return (
    <div className="space-y-4">
      <div>
        <label className="block text-sm font-semibold" htmlFor="pos-coupon">
          Cupom
        </label>
        <div className="mt-1 flex gap-2">
          <Input
            id="pos-coupon"
            className="h-11 uppercase"
            autoComplete="off"
            maxLength={32}
            value={couponInput}
            onChange={(event) => setCouponInput(event.target.value.toUpperCase())}
            onBlur={applyCoupon}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                applyCoupon();
              }
            }}
            placeholder="Código"
          />
          {couponCode && couponInput.trim() === couponCode ? (
            <Button type="button" variant="outline" className="min-h-11" onClick={removeCoupon}>
              Remover
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={!couponInput.trim()}
              // Sair do campo já aplica e troca este botão por "Remover": sem segurar
              // o foco, o mesmo toque aplicaria e removeria o cupom.
              onMouseDown={(event) => event.preventDefault()}
              onClick={applyCoupon}
            >
              Aplicar
            </Button>
          )}
        </div>
      </div>
      {canApplyManualDiscount ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-semibold">
              Desconto em
              <select
                className={FIELD}
                value={manualDiscountMode}
                onChange={(event) =>
                  setManualDiscountMode(event.target.value as 'FIXED' | 'PERCENTAGE')
                }
              >
                <option value="FIXED">Reais</option>
                <option value="PERCENTAGE">Porcentagem</option>
              </select>
            </label>
            <label className="text-sm font-semibold">
              {manualDiscountMode === 'FIXED' ? 'Valor (R$)' : 'Valor (%)'}
              <Input
                className="mt-1 h-11"
                inputMode="decimal"
                autoComplete="off"
                value={manualDiscountValue}
                aria-invalid={manualDiscountValueUnreadable || undefined}
                onChange={(event) => setManualDiscountValue(event.target.value)}
              />
              {manualDiscountValueUnreadable ? (
                <span className="text-error mt-1 block text-xs font-normal">
                  {manualDiscountMode === 'FIXED'
                    ? 'Valor inválido. Ex.: 10,00'
                    : 'Use de 0,01 a 100.'}
                </span>
              ) : null}
            </label>
          </div>
          {manualDiscountValue.trim() ? (
            <>
              <label className="block text-sm font-semibold">
                Motivo
                <select
                  className={FIELD}
                  value={manualDiscountReason}
                  onChange={(event) =>
                    setManualDiscountReason(event.target.value as PosDiscountReason)
                  }
                >
                  {Object.entries(DISCOUNT_REASON_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {manualDiscountReason === 'OTHER' ? (
                <label className="block text-sm font-semibold">
                  Descreva o motivo
                  <Input
                    className="mt-1 h-11"
                    maxLength={200}
                    value={manualDiscountNote}
                    aria-invalid={manualDiscountNoteMissing || undefined}
                    onChange={(event) => setManualDiscountNote(event.target.value)}
                  />
                  {manualDiscountNoteMissing ? (
                    <span className="text-error mt-1 block text-xs font-normal">
                      Descreva o motivo em pelo menos 3 letras.
                    </span>
                  ) : null}
                </label>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => setManualDiscountValue('')}
              >
                Tirar o desconto
              </Button>
            </>
          ) : null}
          <p className="text-text-secondary text-xs">
            O desconto vale só para os produtos, depois das ofertas e do cupom. Fica registrado no
            seu nome.
          </p>
        </div>
      ) : null}
    </div>
  );
}
