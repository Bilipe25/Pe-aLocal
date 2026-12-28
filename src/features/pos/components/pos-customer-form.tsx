'use client';

import { Input } from '@/components/ui/input';

/** Cliente da retirada (nome e telefone) ou da mesa (só nome). Sempre opcional. */
export function PosCustomerForm({
  customerName,
  setCustomerName,
  phone,
}: {
  customerName: string;
  setCustomerName: (value: string) => void;
  phone?: { value: string; incomplete: boolean; onChange: (value: string) => void };
}) {
  return (
    <div className="space-y-3">
      <label className="block text-sm font-semibold">
        Nome
        <Input
          className="mt-1 h-11"
          autoComplete="off"
          maxLength={100}
          value={customerName}
          onChange={(event) => setCustomerName(event.target.value)}
        />
      </label>
      {phone ? (
        <label className="block text-sm font-semibold">
          Telefone
          <Input
            className="mt-1 h-11"
            inputMode="tel"
            autoComplete="off"
            value={phone.value}
            aria-invalid={phone.incomplete || undefined}
            onChange={(event) => phone.onChange(event.target.value)}
            placeholder="Com DDD"
          />
          {phone.incomplete ? (
            <span className="text-error mt-1 block text-xs font-normal">Telefone incompleto.</span>
          ) : null}
        </label>
      ) : null}
    </div>
  );
}
