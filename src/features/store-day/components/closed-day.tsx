'use client';

import { Check, Loader2, MessageCircle, PencilLine, Printer } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MONEY_FORMS, type AdjustmentTarget } from '@/domain/store-day/summary';
import { readPaperWidth } from '@/features/printing/paper';
import { printThermal } from '@/features/printing/thermal-print';
import { toggleStoreStatusAction } from '@/features/stores/actions';
import { formatCurrency } from '@/lib/utils';
import type { ClosedDayDto } from '@/types/store-day';

import { addDayAdjustmentAction } from '../actions';
import {
  checkLabel,
  CLOSING,
  closedDayRows,
  dayLabel,
  FORM_LABEL,
  momentLabel,
  summaryMessage,
} from '../presentation';
import { CONNECTION_ERROR } from '../use-store-day';
import { Choice, ClosingSheet } from './cash-movement-sheet';
import { ClosedDayPrint } from './closed-day-print';
import {
  Card,
  ClosingHeader,
  ClosingPage,
  MoneyField,
  MoneyRow,
  Notice,
  parseMoney,
  SectionTitle,
} from './parts';

const TARGET_LABEL: Record<AdjustmentTarget, string> = {
  ...FORM_LABEL,
  COUNTED: 'Dinheiro contado',
};

/** Tela 4: o dia como ficou. O que muda depois aparece ao lado, como ajuste. */
export function ClosedDay({
  storeId,
  storeName,
  day,
  stillOpen,
}: {
  storeId: string;
  storeName: string;
  day: ClosedDayDto;
  /** A loja segue recebendo pedidos e quem está vendo pode fechá-la. */
  stillOpen: { configurationVersion: number } | null;
}) {
  const [adjusting, setAdjusting] = useState(false);
  const { summary } = day;
  const { total, forms, cash, details, pending } = closedDayRows(day);

  function print() {
    void printThermal(
      [
        <ClosedDayPrint
          key="summary"
          storeName={storeName}
          day={day}
          printedAt={new Date().toISOString()}
        />,
      ],
      readPaperWidth(),
      `Fechamento de ${dayLabel(day.date)}`,
    ).catch(() => toast.error('Não foi possível imprimir. Tente de novo.'));
  }

  return (
    <ClosingPage>
      <ClosingHeader
        title="Dia fechado"
        subtitle={`${dayLabel(day.date)} · ${momentLabel(day.closedAt, summary.timeZone)}, por ${day.closedByName}`}
        back={CLOSING}
        icon={
          <span className="bg-success flex size-11 shrink-0 items-center justify-center rounded-full text-white">
            <Check aria-hidden="true" />
          </span>
        }
      />
      {stillOpen ? <StillOpen storeId={storeId} version={stillOpen.configurationVersion} /> : null}

      {total === null ? null : (
        <section
          aria-label="Total recebido"
          className="bg-garrafa-900 rounded-2xl px-4 py-4 text-white"
        >
          <p className="text-sm">
            {day.corrected ? 'Total recebido, corrigido' : 'Total recebido'}
          </p>
          <p className="mt-0.5 text-4xl font-bold tracking-tight">{formatCurrency(total)}</p>
          <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(5.75rem,1fr))] gap-2">
            {forms.map((form) => (
              <div
                key={form.label}
                className="rounded-xl border border-white/15 bg-white/10 px-2 py-2.5"
              >
                <dt className="text-sm">{form.label}</dt>
                <dd className="font-semibold">{formatCurrency(form.cents)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <Card label="Caixa e entregadores">
        {cash.map((row) => (
          <MoneyRow
            key={row.label}
            {...row}
            tone={
              row.label === 'Diferença'
                ? (day.corrected ?? day).check.kind === 'EXACT'
                  ? 'success'
                  : 'warning'
                : undefined
            }
          />
        ))}
      </Card>
      {day.note ? <Notice tone="neutral">Explicação: {day.note}</Notice> : null}
      {details.length ? (
        <Card label="Taxas, descontos e cancelados">
          {details.map((row) => (
            <MoneyRow key={row.label} {...row} />
          ))}
        </Card>
      ) : null}
      {pending.length ? <Notice>Ficou pendente ao fechar: {pending.join(', ')}.</Notice> : null}

      <div className="grid grid-cols-2 gap-3">
        <Button asChild variant="outline" size="lg">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(summaryMessage(storeName, day))}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle aria-hidden="true" /> Enviar resumo
          </a>
        </Button>
        <Button type="button" variant="outline" size="lg" onClick={print}>
          <Printer aria-hidden="true" /> Imprimir
        </Button>
      </div>

      <SectionTitle>Ajustes depois de fechar</SectionTitle>
      <Card label="Ajustes depois de fechar">
        {day.adjustments.map((adjustment) => (
          <MoneyRow
            key={adjustment.id}
            label={adjustment.reason}
            hint={[
              TARGET_LABEL[adjustment.target],
              momentLabel(adjustment.at, summary.timeZone),
              adjustment.byName ?? 'Automático',
            ].join(' · ')}
            value={`${adjustment.amountCents < 0 ? '−' : '+'} ${formatCurrency(Math.abs(adjustment.amountCents))}`}
          />
        ))}
        {day.corrected ? (
          <>
            <MoneyRow
              label={day.salesHidden ? 'Contado ao fechar' : 'Total ao fechar'}
              value={formatCurrency(day.salesHidden ? day.countedCents : summary.sales.totalCents)}
              hint={`Contado ${formatCurrency(day.countedCents)} · ${checkLabel(day.check, true)}`}
            />
            <MoneyRow
              strong
              label={day.salesHidden ? 'Contado corrigido' : 'Total corrigido'}
              value={formatCurrency(
                day.salesHidden ? day.corrected.countedCents : day.corrected.sales.totalCents,
              )}
              hint={`Contado ${formatCurrency(day.corrected.countedCents)} · ${checkLabel(day.corrected.check, true)}`}
            />
          </>
        ) : null}
        <div className="py-3">
          {day.adjustments.length ? null : (
            <p className="text-text-secondary mb-2 text-sm">
              Nenhum. Os números de quando o dia fechou não mudam: uma correção entra aqui, ao lado
              deles.
            </p>
          )}
          <Button type="button" variant="outline" onClick={() => setAdjusting(true)}>
            <PencilLine aria-hidden="true" /> Fazer um ajuste
          </Button>
        </div>
      </Card>
      <ClosingSheet
        open={adjusting}
        onOpenChange={setAdjusting}
        title="Ajuste do dia"
        description={`Corrige ${dayLabel(day.date)} sem apagar o valor original.`}
      >
        <AdjustmentForm storeId={storeId} date={day.date} onSaved={() => setAdjusting(false)} />
      </ClosingSheet>
    </ClosingPage>
  );
}

function StillOpen({ storeId, version }: { storeId: string; version: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  async function closeStore() {
    setBusy(true);
    const result = await toggleStoreStatusAction(storeId, version, 'CLOSED').catch(() => null);
    setBusy(false);
    if (!result?.success) {
      toast.error(result ? result.error.message : CONNECTION_ERROR);
      return;
    }
    toast.success('Loja fechada para novos pedidos.');
    setDismissed(true);
    router.refresh();
  }

  return (
    <Card label="A loja continua aberta" className="space-y-3 py-4">
      <div>
        <p className="font-semibold">A loja ainda recebe pedidos. Fechar agora?</p>
        <p className="text-text-secondary mt-0.5 text-sm">
          O que for vendido a partir daqui entra no próximo dia. Se fechar, ela só volta quando
          alguém reabrir.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} aria-busy={busy} onClick={() => void closeStore()}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          Fechar para novos pedidos
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setDismissed(true)}>
          Deixar aberta
        </Button>
      </div>
    </Card>
  );
}

function AdjustmentForm({
  storeId,
  date,
  onSaved,
}: {
  storeId: string;
  date: string;
  onSaved: () => void;
}) {
  const router = useRouter();
  const id = useRef(crypto.randomUUID());
  const [target, setTarget] = useState<AdjustmentTarget>('COUNTED');
  const [sign, setSign] = useState<'plus' | 'minus'>('plus');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = parseMoney(amount);
  const valid = Boolean(value) && Boolean(reason.trim());

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const result = await addDayAdjustmentAction({
      storeId,
      date,
      id: id.current,
      target,
      amountCents: sign === 'plus' ? value : -value!,
      reason,
    }).catch(() => null);
    setBusy(false);
    if (!result?.success) {
      setError(result ? result.error.message : CONNECTION_ERROR);
      return;
    }
    toast.success('Ajuste registrado.');
    onSaved();
    router.refresh();
  }

  return (
    <form
      onSubmit={save}
      className="space-y-4 overflow-y-auto p-4 pt-0 pb-[calc(1rem+env(safe-area-inset-bottom))]"
    >
      <div>
        <Label htmlFor="adjustment-target" className="mb-2 block font-semibold">
          O que corrigir
        </Label>
        <select
          id="adjustment-target"
          value={target}
          disabled={busy}
          onChange={(event) => setTarget(event.target.value as AdjustmentTarget)}
          className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 h-12 w-full rounded-lg border px-3 focus-visible:ring-2 focus-visible:outline-none"
        >
          <option value="COUNTED">{TARGET_LABEL.COUNTED}</option>
          {MONEY_FORMS.map((form) => (
            <option key={form} value={form}>
              Vendas em {FORM_LABEL[form]}
            </option>
          ))}
        </select>
      </div>
      <Choice
        label="Somar ou tirar"
        value={sign}
        onChange={setSign}
        options={[
          { value: 'plus', label: 'Somar' },
          { value: 'minus', label: 'Tirar' },
        ]}
      />
      <MoneyField label="Valor" value={amount} onChange={setAmount} disabled={busy} />
      <div>
        <Label htmlFor="adjustment-reason" className="mb-2 block font-semibold">
          Motivo
        </Label>
        <Input
          id="adjustment-reason"
          value={reason}
          maxLength={200}
          disabled={busy}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button type="submit" size="lg" className="w-full" disabled={!valid || busy} aria-busy={busy}>
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        Registrar ajuste
      </Button>
    </form>
  );
}
