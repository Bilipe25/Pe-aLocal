'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, Loader2, TriangleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  EXTRA_PREP_DURATIONS,
  EXTRA_PREP_MINUTES,
  extraPrepUntil,
  formatPrepRange,
  type ExtraPrepDuration,
} from '@/domain/orders/prep-time';
import { formatTransition } from '@/features/stores/availability';
import {
  applyExtraPrepAction,
  endExtraPrepAction,
  getExtraPrepAction,
} from '@/features/stores/extra-prep-actions';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import type { ExtraPrepDto } from '@/types/extra-prep';

const CONNECTION_ERROR = 'Sem resposta do servidor. Confira a conexão e tente de novo.';
const DURATION_LABEL: Record<ExtraPrepDuration, string> = {
  HOUR_1: '1 hora',
  HOUR_2: '2 horas',
  CLOSE: 'Até fechar',
};

interface ExtraPrepSheetProps {
  storeId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** O prazo mudou: quem abriu atualiza o que mostra. */
  onChanged?: () => void;
}

/** "Mais tempo": soma minutos ao prazo por um período. A configuração da loja não muda. */
export function ExtraPrepSheet({ storeId, open, onOpenChange, onChanged }: ExtraPrepSheetProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-backdrop bg-tinta/50 fixed inset-0 z-40" />
        <Dialog.Content
          className="panel-motion panel-motion-sheet bg-surface text-text-primary fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-2xl shadow-lg focus:outline-none sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-xl"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
        >
          <header className="flex items-start justify-between gap-3 p-4 pb-3">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-bold">Mais tempo de preparo</Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-0.5 text-sm">
                Use quando a cozinha apertar.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Fechar Mais tempo">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </header>
          <ExtraPrepPanel
            storeId={storeId}
            onDone={() => {
              onOpenChange(false);
              onChanged?.();
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ExtraPrepPanel({ storeId, onDone }: { storeId: string; onDone: () => void }) {
  const [data, setData] = useState<ExtraPrepDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'apply' | 'end' | null>(null);
  const [minutes, setMinutes] = useState<number>(20);
  const [duration, setDuration] = useState<ExtraPrepDuration>('HOUR_1');
  // Relógio da folha: "às 20:40" acompanha a hora se ela ficar aberta.
  const minute = useMinuteClock();
  const [loadedAt, setLoadedAt] = useState(0);
  const active = useRef(true);

  const load = useCallback(async () => {
    const result = await getExtraPrepAction({ storeId }).catch(() => null);
    if (!active.current) return;
    if (!result?.success) {
      setError(result ? result.error.message : CONNECTION_ERROR);
      return;
    }
    setData(result.data);
    setLoadedAt(Date.now());
    setError(null);
    if (result.data.extra) setMinutes(result.data.extra.minutes);
  }, [storeId]);

  useEffect(() => {
    active.current = true;
    const first = window.setTimeout(() => void load(), 0);
    return () => {
      active.current = false;
      window.clearTimeout(first);
    };
  }, [load]);

  async function apply() {
    setBusy('apply');
    setError(null);
    const result = await applyExtraPrepAction({ storeId, minutes, duration }).catch(() => null);
    setBusy(null);
    if (!result?.success) {
      setError(result ? result.error.message : CONNECTION_ERROR);
      return;
    }
    toast.success(`Prazo com +${result.data.minutes} min para pedidos novos.`);
    onDone();
  }

  async function end() {
    setBusy('end');
    setError(null);
    const result = await endExtraPrepAction({ storeId }).catch(() => null);
    setBusy(null);
    if (!result?.success) {
      setError(result ? result.error.message : CONNECTION_ERROR);
      return;
    }
    toast.success('O prazo voltou ao normal.');
    onDone();
  }

  const errorMessage = error ? (
    <p className="flex items-start gap-2 text-sm" role="alert">
      <TriangleAlert className="text-error mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {error}
    </p>
  ) : null;

  if (!data) {
    return (
      <div className="space-y-3 px-4 pb-6">
        {errorMessage ? (
          <>
            {errorMessage}
            <Button type="button" variant="outline" className="h-11" onClick={() => void load()}>
              Tentar de novo
            </Button>
          </>
        ) : (
          <p className="text-text-secondary flex items-center gap-2 text-sm" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Carregando…
          </p>
        )}
      </div>
    );
  }

  if (!data.limits) {
    return (
      <p className="text-text-secondary px-4 pb-6 text-sm">
        A loja está fechada. O Mais tempo só funciona com a loja aberta e sempre acaba quando ela
        fecha.
      </p>
    );
  }

  const now = minute || loadedAt;
  const until = extraPrepUntil(data.limits, duration, now);
  const endsAtClosing = until.toISOString() === data.limits.closesAt;
  const current = data.extra?.minutes ?? 0;
  const range = (extra: number) =>
    formatPrepRange({ min: data.min + extra, max: data.max + extra });

  return (
    <>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4">
        <Choice
          legend="Quanto a mais?"
          name="extra-prep-minutes"
          options={EXTRA_PREP_MINUTES.map((value) => ({ value, label: `+${value} min` }))}
          value={minutes}
          onChange={setMinutes}
        />
        <Choice
          legend="Por quanto tempo?"
          name="extra-prep-duration"
          options={EXTRA_PREP_DURATIONS.map((value) => ({ value, label: DURATION_LABEL[value] }))}
          value={duration}
          onChange={setDuration}
        />
        <div className="bg-success-light text-success rounded-xl p-4">
          <p className="text-sm">O cliente vai ver</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="sr-only">Agora:</span>
            <del className="text-base">{range(current)}</del>
            <ArrowRight className="size-5 shrink-0" aria-hidden="true" />
            <span className="sr-only">Vai para:</span>
            <strong className="text-2xl">{range(minutes)}</strong>
          </p>
        </div>
        <p className="text-text-secondary text-sm">
          Vale só para pedidos novos, em entrega, retirada e mesa. Volta sozinho ao normal{' '}
          {formatTransition(until, data.timeZone, new Date(now))}
          {endsAtClosing ? ', quando a loja fecha' : ''}.
          {data.zonesWithOwnTime
            ? ` Regiões de entrega com prazo próprio também recebem +${minutes} min.`
            : ''}
        </p>
        {errorMessage}
      </div>
      <div
        className="border-border grid gap-2 border-t p-4"
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
      >
        <Button
          type="button"
          className="h-12"
          disabled={busy !== null}
          onClick={() => void apply()}
        >
          {busy === 'apply' ? 'Salvando…' : `Aplicar +${minutes} min`}
        </Button>
        {data.extra ? (
          <Button
            type="button"
            variant="outline"
            className="h-12"
            disabled={busy !== null}
            onClick={() => void end()}
          >
            {busy === 'end' ? 'Salvando…' : 'Voltar ao normal agora'}
          </Button>
        ) : null}
      </div>
    </>
  );
}

function Choice<T extends string | number>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      <div className="grid grid-cols-3 gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="border-border has-checked:border-brand-600 has-checked:bg-brand-50 has-checked:text-brand-800 has-focus-visible:outline-brand-600 flex min-h-14 cursor-pointer items-center justify-center rounded-xl border-2 px-1 text-center text-[15px] font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
          >
            <input
              type="radio"
              className="sr-only"
              name={name}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
