'use client';

import { LockKeyhole, Plus, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cashCheck } from '@/domain/store-day/summary';
import { formatCurrency } from '@/lib/utils';
import type { CashMovementDto, StoreDaySummary, StoreDayView } from '@/types/store-day';

import { closeStoreDayAction, undoCashMovementAction } from '../actions';
import { checkLabel, CLOSING, dayHref, dayLabel, pendingLabels, timeLabel } from '../presentation';
import { useDraft } from '../use-draft';
import { CONNECTION_ERROR, useStoreDay } from '../use-store-day';
import { CashMovementSheet } from './cash-movement-sheet';
import { OpeningFloat } from './opening-float';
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
} from './parts';

const plus = (value: number) => `+ ${formatCurrency(value)}`;
const minus = (value: number) => `− ${formatCurrency(value)}`;

/** Tela 3: a conta linha por linha, a contagem e o fechamento. */
export function CashCount({
  storeId,
  initial,
  date,
}: {
  storeId: string;
  initial: StoreDayView;
  date?: string;
}) {
  const router = useRouter();
  const { view, offline, refresh, setView } = useStoreDay(storeId, initial, date);
  const { summary, kind } = view;
  const { draft, update, clear } = useDraft(`pedidolocal:closing:${storeId}:${summary.date}`, {
    counted: '',
    note: '',
  });
  const [moving, setMoving] = useState(false);
  const [editingOpening, setEditingOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);

  const { drawer, pending } = summary;
  const countedCents = parseMoney(draft.counted);
  const hasOpening = summary.openingCents !== null;
  const check =
    countedCents === null || !hasOpening ? null : cashCheck(drawer.expectedCents, countedCents);
  const open = pendingLabels(pending);

  async function close() {
    if (countedCents === null) return true;
    setError(null);
    setChanged(false);
    const result = await closeStoreDayAction({
      storeId,
      date: summary.date,
      countedCents,
      note: check?.kind === 'EXACT' ? undefined : draft.note.trim() || undefined,
      stamp: view.stamp,
      acceptPending: open.length > 0,
    }).catch(() => null);
    if (!result?.success) {
      // O que foi digitado continua: nada aparece como fechado sem o servidor confirmar.
      setError(result ? result.error.message : CONNECTION_ERROR);
      if (result) void refresh();
      return true;
    }
    if (result.data.status === 'CHANGED') {
      setView(result.data.view);
      setChanged(true);
      return true;
    }
    if (result.data.status === 'ALREADY_CLOSED') {
      const { byName, at } = result.data;
      toast.info(`${byName} já fechou este dia às ${timeLabel(at, summary.timeZone)}.`);
    }
    clear();
    router.replace(dayHref(result.data.date));
    return true;
  }

  return (
    <ClosingPage>
      <ClosingHeader
        title="Contar o caixa"
        subtitle={
          kind === 'PAST' ? `${dayLabel(summary.date)}, sem fechar` : 'Última etapa do fechamento'
        }
        back={date ? `${CLOSING}?date=${date}` : CLOSING}
      />
      {offline ? <OfflineNotice onRetry={() => void refresh()} /> : null}

      {!hasOpening || editingOpening ? (
        <OpeningFloat
          storeId={storeId}
          date={summary.date}
          current={summary.openingCents}
          suggestedCents={view.suggestedOpeningCents}
          onSaved={async () => {
            await refresh();
            setEditingOpening(false);
          }}
        />
      ) : null}

      <DrawerCard
        summary={summary}
        onEditOpening={hasOpening && !editingOpening ? () => setEditingOpening(true) : undefined}
      />
      <Movements storeId={storeId} summary={summary} onChanged={refresh} />
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="w-full"
        onClick={() => setMoving(true)}
      >
        <Plus aria-hidden="true" /> Lançar retirada ou entrada
      </Button>

      <MoneyField
        large
        label="Quanto você contou?"
        value={draft.counted}
        onChange={(counted) => update({ counted })}
      />
      {check ? (
        <CheckBanner check={check} help="Conte de novo ou feche com essa diferença." />
      ) : null}
      {check && check.kind !== 'EXACT' ? (
        <div>
          <Label htmlFor="closing-note" className="mb-2 block font-semibold">
            Explicar a diferença (opcional)
          </Label>
          <Textarea
            id="closing-note"
            rows={2}
            maxLength={500}
            value={draft.note}
            onChange={(event) => update({ note: event.target.value })}
          />
        </div>
      ) : null}
      {changed ? (
        <Notice>
          Entrou movimento enquanto você contava. Os números acima já estão atualizados: confira e
          feche de novo.
        </Notice>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {kind === 'NEXT' ? (
        <Notice tone="neutral">Este dia ainda não começou. Ele poderá ser fechado depois.</Notice>
      ) : null}

      <ActionBar
        note={
          kind === 'NEXT'
            ? undefined
            : !hasOpening
              ? 'Informe o troco da abertura para fechar'
              : countedCents === null
                ? 'Conte o dinheiro para fechar'
                : undefined
        }
      >
        <ConfirmDialog
          title={open.length ? 'Fechar com pendências?' : 'Fechar o dia?'}
          description={[
            open.length ? `Ainda há ${open.join(', ')}. Isso fica anotado no resumo do dia.` : null,
            view.salesHidden ? null : `Recebido: ${formatCurrency(summary.sales.totalCents)}.`,
            countedCents === null ? null : `Contado: ${formatCurrency(countedCents)}.`,
            check ? `${checkLabel(check)}.` : null,
            'Depois de fechar, os números não mudam mais.',
          ]
            .filter(Boolean)
            .join(' ')}
          confirmLabel={open.length ? 'Fechar assim mesmo' : 'Fechar o dia'}
          pendingLabel="Fechando…"
          cancelLabel="Voltar"
          onConfirm={close}
          trigger={
            <Button
              type="button"
              size="lg"
              className="h-13 w-full text-base"
              disabled={!check || kind === 'NEXT'}
            >
              <LockKeyhole aria-hidden="true" /> Fechar o dia
            </Button>
          }
        />
      </ActionBar>
      <CashMovementSheet
        storeId={storeId}
        date={date}
        open={moving}
        onOpenChange={setMoving}
        onSaved={() => void refresh()}
      />
    </ClosingPage>
  );
}

function DrawerCard({
  summary,
  onEditOpening,
}: {
  summary: StoreDaySummary;
  onEditOpening?: () => void;
}) {
  const { drawer, cashReceivers, openingCents, untrackedDeliveryCents } = summary;
  const received =
    cashReceivers.length > 1
      ? cashReceivers.map(({ name, cents }) => `${name} ${formatCurrency(cents)}`).join(' · ')
      : (cashReceivers[0]?.name ?? null);
  return (
    <Card label="Conta do caixa">
      <MoneyRow
        label="Troco na abertura"
        value={openingCents === null ? 'Falta informar' : formatCurrency(openingCents)}
        tone={openingCents === null ? 'warning' : undefined}
        action={
          onEditOpening ? (
            <button
              type="button"
              onClick={onEditOpening}
              className="text-brand-700 focus-visible:ring-brand-600 min-h-9 rounded text-sm font-semibold underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              Corrigir
            </button>
          ) : null
        }
      />
      <MoneyRow
        label="Dinheiro recebido na loja"
        hint={
          received || untrackedDeliveryCents ? (
            <>
              {received ? `Recebido por ${received}` : null}
              {untrackedDeliveryCents ? (
                <span className="block">
                  Inclui {formatCurrency(untrackedDeliveryCents)} de entregas sem turno de
                  entregador
                </span>
              ) : null}
            </>
          ) : undefined
        }
        value={plus(drawer.storeCashCents)}
      />
      {drawer.inCents ? <MoneyRow label="Entradas" value={plus(drawer.inCents)} /> : null}
      {drawer.outCents ? <MoneyRow label="Retiradas" value={minus(drawer.outCents)} /> : null}
      {drawer.refundCents ? (
        <MoneyRow label="Devoluções em dinheiro" value={minus(drawer.refundCents)} />
      ) : null}
      {drawer.courierFloatCents ? (
        <MoneyRow label="Troco levado por entregadores" value={minus(drawer.courierFloatCents)} />
      ) : null}
      {drawer.courierReturnCents ? (
        <MoneyRow
          label="Entregue nos acertos"
          value={
            drawer.courierReturnCents > 0
              ? plus(drawer.courierReturnCents)
              : minus(-drawer.courierReturnCents)
          }
        />
      ) : null}
      <MoneyRow
        strong
        label="Deve ter no caixa"
        value={openingCents === null ? '—' : formatCurrency(drawer.expectedCents)}
      />
      {summary.withCouriersCents ? (
        <MoneyRow
          label="Ainda com entregadores"
          hint="Fora desta conta até o acerto"
          value={formatCurrency(summary.withCouriersCents)}
        />
      ) : null}
    </Card>
  );
}

function Movements({
  storeId,
  summary,
  onChanged,
}: {
  storeId: string;
  summary: StoreDaySummary;
  onChanged: () => unknown;
}) {
  // Um número por desfazer, para repetir sem lançar duas vezes.
  const ids = useRef(new Map<string, string>());
  if (!summary.movements.length) return null;

  async function undo(movement: CashMovementDto) {
    const id = ids.current.get(movement.id) ?? crypto.randomUUID();
    ids.current.set(movement.id, id);
    const result = await undoCashMovementAction({ storeId, id, movementId: movement.id }).catch(
      () => null,
    );
    if (!result?.success) {
      toast.error(result ? result.error.message : CONNECTION_ERROR);
      return false;
    }
    await onChanged();
    return true;
  }

  return (
    <Card label="Retiradas e entradas">
      <ul>
        {summary.movements.map((movement) => (
          <li
            key={movement.id}
            className="border-border flex items-center gap-3 border-b py-2.5 last:border-b-0"
          >
            <div className="min-w-0 flex-1">
              <p className="wrap-anywhere">{movement.reason}</p>
              <p className="text-text-secondary text-sm">
                {timeLabel(movement.at, summary.timeZone)} · {movement.byName}
                {movement.reversed ? ' · desfeito' : ''}
              </p>
            </div>
            <p className="shrink-0 font-semibold">
              {(movement.direction === 'IN' ? plus : minus)(movement.amountCents)}
            </p>
            {movement.reversed || movement.isReversal ? null : (
              <ConfirmDialog
                title="Desfazer este lançamento?"
                description={`${movement.reason}, ${formatCurrency(movement.amountCents)}. Os dois registros continuam na lista.`}
                confirmLabel="Desfazer"
                cancelLabel="Voltar"
                onConfirm={() => undo(movement)}
                trigger={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Desfazer ${movement.reason}`}
                  >
                    <Undo2 aria-hidden="true" />
                  </Button>
                }
              />
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
