'use client';

import type { ReactNode } from 'react';

import { Input } from '@/components/ui/input';

/** Cliente da retirada, opcional. */
export function PosCustomerForm({
  customerName,
  setCustomerName,
  customerPhone,
  changeCustomerPhone,
  phoneIncomplete,
  loyaltyCard,
}: {
  customerName: string;
  setCustomerName: (value: string) => void;
  customerPhone: string;
  changeCustomerPhone: (value: string) => void;
  phoneIncomplete: boolean;
  loyaltyCard: ReactNode;
}) {
  return (
    <section className="border-border bg-surface rounded-2xl border p-4">
      <h2 className="font-bold">Cliente (opcional)</h2>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="text-sm font-semibold">
          Nome
          <Input
            className="mt-1"
            value={customerName}
            onChange={(event) => setCustomerName(event.target.value)}
          />
        </label>
        <label className="text-sm font-semibold">
          Telefone
          <Input
            className="mt-1"
            inputMode="tel"
            autoComplete="off"
            value={customerPhone}
            aria-invalid={phoneIncomplete || undefined}
            onChange={(event) => changeCustomerPhone(event.target.value)}
            placeholder="Com DDD"
          />
          {phoneIncomplete ? (
            <span className="text-error mt-1 block text-xs font-normal">Telefone incompleto.</span>
          ) : null}
        </label>
      </div>
      {loyaltyCard}
    </section>
  );
}
