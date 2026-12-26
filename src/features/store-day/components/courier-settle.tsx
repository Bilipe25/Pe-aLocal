'use client';

import { Check, ChevronRight, Loader2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cashCheck } from '@/domain/store-day/summary';
import { runCourier } from '@/features/deliveries/actions';
import { methodLabels } from '@/features/deliveries/commands';
import { formatCurrency } from '@/lib/utils';
import type { CourierShiftDto } from '@/types/store-day';

import { getCourierShiftAction, payCourierFromDrawerAction } from '../actions';
import { checkLabel, CLOSING, momentLabel, plural, timeLabel } from '../presentation';
import { useDraft } from '../use-draft';
import { CONNECTION_ERROR } from '../use-store-day';
import {
  ActionBar,
  Card,
  CheckBanner,
  ClosingHeader,
  ClosingPage,
  MoneyField,
  MoneyRow,
  Notice,
  OfflineNotice,
  parseMoney,
  SectionTitle,
} from './parts';

/** Tela 2: acerto do turno. Usa o mesmo registro de acertos de entregadores da equipe. */
export function CourierSettle({ storeId, initial }: { storeId: string; initial: CourierShiftDto }) {
  const router = useRouter();
  const {
    data: shift,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['store-day', storeId, 'courier', initial.shiftId],
    queryFn: async () => {
      const result = await getCourierShiftAction({ storeId, shiftId: initial.shiftId });
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
    initialData: initial,
    refetchInterval: 20_000,
    retry: 1,
  });
  const { draft, update, clear } = useDraft(`pedidolocal:settle:${shift.shiftId}`, {
    amount: '',
    note: '',
  });
  const [payNow, setPayNow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // O mesmo número para o mesmo pedido: repetir após uma queda não acerta duas vezes.
  const attempt = useRef({ body: '', id: '' });

  const amount = parseMoney(draft.amount);
  const check = amount === null ? null : cashCheck(shift.expectedCents, amount);
  const explained = check?.kind === 'EXACT' || Boolean(draft.note.trim());
  const settled = shift.status === 'SETTLED';
  const count = shift.deliveries.length;
  const each = shift.earnedCents / Math.max(1, count);
  const canPay = shift.usesFee && shift.earnedCents > 0 && !shift.paidFromDrawer;

  function requestId(body: unknown) {
    const text = JSON.stringify(body);
    if (attempt.current.body !== text) attempt.current = { body: text, id: crypto.randomUUID() };
    return attempt.current.id;
  }

  async function settle() {
    if (amount === null || busy) return;
    setBusy(true);
    setError(null);
    const body = {
      kind: 'settle' as const,
      shiftId: shift.shiftId,
      amount,
      note: check?.kind === 'EXACT' ? '' : draft.note.trim(),
      expected: shift.expectedCents,
      payFromDrawer: canPay && payNow,
    };
    const result = await runCourier({ storeId, id: requestId(body), body }).catch(() => null);
    setBusy(false);
    if (!result?.success) {
      setError(result ? result.error.message : CONNECTION_ERROR);
      if (result) void refetch();
      return;
    }
    clear();
    toast.success(`Acerto com ${shift.name} confirmado.`);
    router.push(CLOSING);
    router.refresh();
  }

  async function pay() {
    setBusy(true);
    const result = await payCourierFromDrawerAction({
      storeId,
      shiftId: shift.shiftId,
      id: requestId({ pay: shift.shiftId }),
    }).catch(() => null);
    if (result?.success) {
      toast.success(`Pagamento de ${shift.name} lançado como retirada.`);
      await refetch();
    } else toast.error(result ? result.error.message : CONNECTION_ERROR);
    setBusy(false);
  }

  return (
    <ClosingPage>
      <ClosingHeader
        title={settled ? `Acerto de ${shift.name}` : `Acertar com ${shift.name}`}
        subtitle={`${plural(count, 'entrega', 'entregas')} · turno desde ${momentLabel(shift.startedAt, shift.timeZone)}`}
        back={CLOSING}
      />
      {isError ? <OfflineNotice onRetry={() => void refetch()} /> : null}
      <Card label="Conta do turno">
        <MoneyRow label="Troco que levou" value={formatCurrency(shift.initialCents)} />
        <MoneyRow label="Recebeu em dinheiro" value={formatCurrency(shift.cashCents)} />
        <MoneyRow strong label="Precisa entregar" value={formatCurrency(shift.expectedCents)} />
        {settled ? (
          <MoneyRow
            label="Entregou"
            hint={checkLabel(cashCheck(shift.expectedCents, shift.returnedCents ?? 0), true)}
            value={formatCurrency(shift.returnedCents ?? 0)}
          />
        ) : null}
      </Card>

      {!settled && shift.openStops > 0 ? (
        <Notice>
          Ainda há {plural(shift.openStops, 'entrega em andamento', 'entregas em andamento')}.
          Conclua ou troque o entregador antes de acertar.{' '}
          <Link href="/dashboard/orders" className="font-semibold underline">
            Ver pedidos
          </Link>
        </Notice>
      ) : null}
      {!settled && shift.openStops === 0 && shift.status === 'WORKING' ? (
        <Notice tone="neutral">
          {shift.name} ainda está em turno. Confirmar o acerto encerra o turno.
        </Notice>
      ) : null}

      {!settled ? (
        <>
          <MoneyField
            large
            label={`Quanto ${shift.name} entregou?`}
            value={draft.amount}
            disabled={busy}
            onChange={(value) => update({ amount: value })}
          />
          {check ? (
            <CheckBanner check={check} help="A diferença fica neste acerto, não no caixa." />
          ) : null}
          {check && check.kind !== 'EXACT' ? (
            <div>
              <Label htmlFor="settle-note" className="mb-2 block font-semibold">
                Explique a diferença
              </Label>
              <Textarea
                id="settle-note"
                rows={2}
                maxLength={500}
                value={draft.note}
                disabled={busy}
                onChange={(event) => update({ note: event.target.value })}
              />
            </div>
          ) : null}
        </>
      ) : null}

      {shift.usesFee ? (
        <>
          <SectionTitle>Pagamento por entrega</SectionTitle>
          <Card label="Pagamento por entrega">
            <MoneyRow
              label={
                count && Number.isInteger(each)
                  ? `${plural(count, 'entrega', 'entregas')} × ${formatCurrency(each)}`
                  : plural(count, 'entrega', 'entregas')
              }
              value={formatCurrency(shift.earnedCents)}
            />
            {shift.paidFromDrawer ? (
              <p className="text-success py-3 font-semibold">Pago pelo caixa</p>
            ) : canPay && !settled ? (
              <div className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p id="pay-now" className="font-semibold">
                    Pagar agora do caixa
                  </p>
                  <p id="pay-now-help" className="text-text-secondary text-sm">
                    Sai como retirada no fechamento
                  </p>
                </div>
                <Switch
                  checked={payNow}
                  disabled={busy}
                  onCheckedChange={setPayNow}
                  aria-labelledby="pay-now"
                  aria-describedby="pay-now-help"
                />
              </div>
            ) : canPay ? (
              <div className="py-3">
                <Button variant="outline" disabled={busy} onClick={() => void pay()}>
                  Pagar agora do caixa
                </Button>
                <p className="text-text-secondary mt-1.5 text-sm">
                  Sai como retirada do dia em curso
                </p>
              </div>
            ) : null}
          </Card>
        </>
      ) : null}

      {count ? (
        <details className="border-border bg-surface group rounded-2xl border px-4">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
            {count === 1 ? 'Ver a entrega' : `Ver as ${count} entregas`}
            <ChevronRight
              className="size-5 transition-transform group-open:rotate-90"
              aria-hidden="true"
            />
          </summary>
          <ul className="border-border border-t">
            {shift.deliveries.map((delivery) => (
              <li
                key={delivery.orderId}
                className="border-border flex items-center justify-between gap-3 border-b py-2.5 last:border-b-0"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {delivery.orderNumber === null ? 'Entrega' : `Pedido #${delivery.orderNumber}`}
                  </p>
                  <p className="text-text-secondary text-sm">
                    {[
                      timeLabel(delivery.at, shift.timeZone),
                      delivery.region,
                      delivery.method
                        ? (methodLabels as Record<string, string>)[delivery.method]
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <p className="shrink-0 font-semibold tabular-nums">
                  {formatCurrency(delivery.totalCents)}
                </p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}

      {settled ? null : (
        <ActionBar
          note={
            check && !explained
              ? 'Explique a diferença para confirmar'
              : 'O valor entra no caixa da loja'
          }
        >
          <Button
            size="lg"
            className="bg-success hover:bg-success/90 h-13 w-full text-base"
            disabled={!check || !explained || shift.openStops > 0 || busy}
            aria-busy={busy}
            onClick={() => void settle()}
          >
            {busy ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Check aria-hidden="true" />
            )}
            Confirmar acerto
          </Button>
        </ActionBar>
      )}
    </ClosingPage>
  );
}
