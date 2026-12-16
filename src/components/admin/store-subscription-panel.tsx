'use client';

import { Wallet, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { recordStorePaymentAction } from '@/features/admin/actions';

const selectClass =
  'border-border bg-surface text-text-primary focus-visible:ring-brand-500 h-9 rounded-lg border px-2 text-sm focus-visible:ring-2 focus-visible:outline-none';

const PLAN_OPTIONS = [
  { value: 'ESSENTIAL', label: 'Essencial (R$ 30)' },
  { value: 'PROFESSIONAL', label: 'Profissional (R$ 40)' },
  { value: 'COMPLETE', label: 'Completo (R$ 50)' },
] as const;

/** Registro manual de mensalidade paga (Pix combinado pelo WhatsApp). */
export function RecordStorePaymentAction({
  tenantId,
  storeId,
  storeName,
  currentPlanKey,
}: {
  tenantId: string;
  storeId: string;
  storeName: string;
  currentPlanKey: string | null;
}) {
  const router = useRouter();
  const ids = { months: useId(), plan: useId() };
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(formData: FormData) {
    startTransition(async () => {
      const result = await recordStorePaymentAction(tenantId, storeId, formData);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      const until = new Date(result.data.paidThrough).toLocaleDateString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
      });
      toast.success(`Pagamento registrado. ${storeName} está paga até ${until}.`);
      setOpen(false);
      router.refresh();
    });
  }

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Wallet aria-hidden="true" /> Registrar pagamento
      </Button>
    );
  }

  return (
    <form
      action={submit}
      className="border-border bg-surface-secondary flex w-full flex-wrap items-end gap-3 rounded-lg border p-3"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.months} className="text-text-secondary text-xs font-medium">
          Meses pagos
        </label>
        <select id={ids.months} name="months" defaultValue="1" className={selectClass}>
          {[1, 2, 3, 6, 12].map((months) => (
            <option key={months} value={months}>
              {months} {months === 1 ? 'mês' : 'meses'}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.plan} className="text-text-secondary text-xs font-medium">
          Plano
        </label>
        <select
          id={ids.plan}
          name="planKey"
          defaultValue={currentPlanKey ?? 'ESSENTIAL'}
          className={selectClass}
        >
          {PLAN_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? 'Registrando…' : 'Confirmar pagamento'}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen(false)}
        disabled={pending}
      >
        <X aria-hidden="true" /> Cancelar
      </Button>
      <p className="text-text-secondary w-full text-xs">
        O período pago começa quando o acesso atual termina, então pagar antes do vencimento não
        perde dias. O plano escolhido vale para a cobrança; os recursos da loja continuam em
        “Personalização e plano”.
      </p>
    </form>
  );
}
