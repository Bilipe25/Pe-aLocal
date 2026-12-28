'use client';

import { BadgePercent, ChevronRight } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

import { DISCOUNT_REASON_LABEL } from './pos-settings-dialog';

export type PosDiscountReason = 'COURTESY' | 'SERVICE_RECOVERY' | 'NEGOTIATED' | 'OTHER';

/** Cupom e desconto manual. */
export function PosAdjustments({
  couponCode,
  setCouponCode,
  couponInput,
  setCouponInput,
  applyCoupon,
  canApplyManualDiscount,
  showManualDiscount,
  setShowManualDiscount,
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
  setCouponCode: (value: string) => void;
  couponInput: string;
  setCouponInput: (value: string) => void;
  applyCoupon: () => void;
  canApplyManualDiscount: boolean;
  showManualDiscount: boolean;
  setShowManualDiscount: Dispatch<SetStateAction<boolean>>;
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
    <>
      <div>
        <label className="block text-sm font-semibold" htmlFor="pos-coupon">
          Cupom
        </label>
        <div className="mt-1 flex gap-2">
          <Input
            id="pos-coupon"
            className="uppercase"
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
            placeholder="Código opcional"
          />
          {couponCode && couponInput.trim() === couponCode ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCouponInput('');
                setCouponCode('');
              }}
            >
              Remover
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={!couponInput.trim()}
              onClick={applyCoupon}
            >
              Aplicar
            </Button>
          )}
        </div>
      </div>
      {canApplyManualDiscount ? (
        <section className="border-border rounded-xl border p-3" aria-labelledby="discount-heading">
          <button
            type="button"
            className="flex min-h-11 w-full items-center justify-between gap-3 text-left font-semibold"
            aria-expanded={showManualDiscount}
            onClick={() => {
              setShowManualDiscount((value) => !value);
              if (showManualDiscount) setManualDiscountValue('');
            }}
          >
            <span id="discount-heading" className="flex items-center gap-2">
              <BadgePercent className="text-brand-600 h-4 w-4" /> Desconto manual
            </span>
            <ChevronRight
              className={cn('h-4 w-4 transition-transform', showManualDiscount && 'rotate-90')}
            />
          </button>
          {showManualDiscount ? (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="text-sm font-semibold">
                  Tipo
                  <select
                    className="border-border bg-surface mt-1 h-11 w-full rounded-lg border px-3"
                    value={manualDiscountMode}
                    onChange={(event) =>
                      setManualDiscountMode(event.target.value as 'FIXED' | 'PERCENTAGE')
                    }
                  >
                    <option value="FIXED">Valor</option>
                    <option value="PERCENTAGE">Percentual</option>
                  </select>
                </label>
                <label className="text-sm font-semibold">
                  {manualDiscountMode === 'FIXED' ? 'Valor (R$)' : 'Percentual (%)'}
                  <Input
                    className="mt-1"
                    inputMode="decimal"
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
              <label className="block text-sm font-semibold">
                Motivo
                <select
                  className="border-border bg-surface mt-1 h-11 w-full rounded-lg border px-3"
                  value={manualDiscountReason}
                  onChange={(event) =>
                    setManualDiscountReason(event.target.value as typeof manualDiscountReason)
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
                    className="mt-1"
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
              <p className="text-text-secondary text-xs">
                Vale só para os produtos, depois das ofertas e do cupom. Fica registrado no seu
                nome.
              </p>
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
