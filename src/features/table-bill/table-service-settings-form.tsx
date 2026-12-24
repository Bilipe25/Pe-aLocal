'use client';

import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { serviceFeeFor } from '@/domain/table-bill';
import { formatCurrency } from '@/lib/utils';
import type { TableServiceSettingsInput } from '@/schemas/table-bill';

import { saveTableServiceSettingsAction } from './actions';
import { formatFeePercent, parseFeePercent } from './presentation';

const EXAMPLE_CENTS = 10_000;

export function TableServiceSettingsForm({
  storeId,
  initialSettings,
  canEdit,
}: {
  storeId: string;
  initialSettings: TableServiceSettingsInput;
  canEdit: boolean;
}) {
  const [saved, setSaved] = useState(initialSettings);
  const [receives, setReceives] = useState(initialSettings.waiterCanReceivePayments);
  const [charges, setCharges] = useState(initialSettings.serviceFeeEnabled);
  const [percent, setPercent] = useState(formatFeePercent(initialSettings.serviceFeeBasisPoints));
  const [saving, setSaving] = useState(false);

  const basisPoints = parseFeePercent(percent);
  const dirty =
    receives !== saved.waiterCanReceivePayments ||
    charges !== saved.serviceFeeEnabled ||
    (charges && basisPoints !== saved.serviceFeeBasisPoints);
  const invalid = charges && basisPoints === null;

  async function save() {
    setSaving(true);
    try {
      const result = await saveTableServiceSettingsAction(storeId, {
        waiterCanReceivePayments: receives,
        serviceFeeEnabled: charges,
        // Com a taxa desligada, um número pela metade não impede de salvar.
        serviceFeeBasisPoints: basisPoints ?? saved.serviceFeeBasisPoints,
      });
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      setSaved(result.data);
      setPercent(formatFeePercent(result.data.serviceFeeBasisPoints));
      toast.success('Atendimento nas mesas atualizado.');
    } catch {
      toast.error('Não foi possível salvar. Confira a conexão e tente de novo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="max-w-3xl space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <section className="border-border bg-surface rounded-xl border p-4 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="waiter-receives" className="text-base font-semibold">
              Garçom pode receber pagamento na mesa
            </Label>
            <p id="waiter-receives-help" className="text-text-secondary mt-1 text-sm">
              {receives
                ? 'O garçom registra cartão e dinheiro. No Pix, o caixa confirma depois de ver o valor na conta.'
                : 'O garçom envia a conta e o caixa recebe e fecha a mesa.'}
            </p>
          </div>
          <Switch
            id="waiter-receives"
            aria-describedby="waiter-receives-help"
            checked={receives}
            disabled={!canEdit || saving}
            onCheckedChange={setReceives}
          />
        </div>
      </section>

      <section className="border-border bg-surface rounded-xl border p-4 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="service-fee" className="text-base font-semibold">
              Cobrar taxa de serviço
            </Label>
            <p id="service-fee-help" className="text-text-secondary mt-1 text-sm">
              Entra na conta das mesas. O cliente pode pedir para retirar, e ela não entra no
              faturamento.
            </p>
          </div>
          <Switch
            id="service-fee"
            aria-describedby="service-fee-help"
            checked={charges}
            disabled={!canEdit || saving}
            onCheckedChange={setCharges}
          />
        </div>
        {charges ? (
          <div className="mt-4">
            <Label htmlFor="service-fee-percent">Porcentagem</Label>
            <div className="mt-1 flex items-center gap-2">
              <Input
                id="service-fee-percent"
                inputMode="decimal"
                className="w-24"
                value={percent}
                disabled={!canEdit || saving}
                aria-invalid={invalid}
                aria-describedby="service-fee-example"
                onChange={(event) => setPercent(event.target.value)}
              />
              <span aria-hidden="true">%</span>
            </div>
            <p
              id="service-fee-example"
              className={invalid ? 'text-error mt-2 text-sm' : 'text-text-secondary mt-2 text-sm'}
            >
              {basisPoints === null
                ? 'Use um número maior que zero e até 30.'
                : `Numa conta de ${formatCurrency(EXAMPLE_CENTS)}, a taxa é de ${formatCurrency(serviceFeeFor(EXAMPLE_CENTS, basisPoints))}.`}
            </p>
          </div>
        ) : null}
      </section>

      {canEdit ? (
        <Button type="submit" disabled={!dirty || invalid || saving} className="w-full sm:w-auto">
          {saving ? 'Salvando…' : 'Salvar'}
        </Button>
      ) : null}
    </form>
  );
}
