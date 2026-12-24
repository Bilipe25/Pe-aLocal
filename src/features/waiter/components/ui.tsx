'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { ArrowLeft, Minus, Plus, X } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { MAX_TABLE_PEOPLE } from '@/domain/table-bill';
import { cn } from '@/lib/utils';

/** Folha que sobe de baixo, ao alcance do polegar. */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-backdrop fixed inset-0 z-50 bg-[rgb(20_18_15/0.5)]" />
        <Dialog.Content
          className="bg-surface shadow-overlay fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl p-4 focus:outline-none"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="min-w-0 pt-1.5">
              <Dialog.Title className="font-display text-text-primary text-2xl leading-tight font-semibold wrap-anywhere">
                {title}
              </Dialog.Title>
              {description ? (
                <Dialog.Description className="text-text-secondary mt-1 text-sm">
                  {description}
                </Dialog.Description>
              ) : null}
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" className="size-12 shrink-0" aria-label="Fechar">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ScreenHeader({
  title,
  subtitle,
  onBack,
  action,
}: {
  title: string;
  subtitle: string;
  onBack: () => void;
  action?: ReactNode;
}) {
  return (
    <header className="mx-auto flex w-full max-w-3xl items-center gap-3 px-4 pt-3 pb-3">
      <button
        type="button"
        onClick={onBack}
        aria-label="Voltar"
        className="bg-surface-tertiary text-text-primary focus-visible:ring-brand-600 flex size-12 shrink-0 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <ArrowLeft className="size-5" aria-hidden="true" />
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="font-display text-text-primary text-title leading-tight font-semibold wrap-anywhere">
          {title}
        </h1>
        <p className="text-text-secondary text-sm">{subtitle}</p>
      </div>
      {action}
    </header>
  );
}

/** Rodapé fixo com a ação principal, acima da barra do aparelho. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div
      className="border-border bg-surface sticky bottom-0 z-20 border-t px-4 pt-3"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <div className="mx-auto w-full max-w-3xl">{children}</div>
    </div>
  );
}

export function Stepper({
  value,
  min = 0,
  max,
  label,
  disabled,
  onChange,
}: {
  value: number;
  min?: number;
  max: number;
  /** O que está sendo contado, para quem usa leitor de tela. */
  label: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const button =
    'text-text-primary focus-visible:ring-brand-600 flex size-12 items-center justify-center rounded-xl focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40';
  return (
    <div
      role="group"
      aria-label={label}
      className="border-border-strong bg-surface flex shrink-0 items-center rounded-xl border"
    >
      <button
        type="button"
        className={button}
        aria-label={`Diminuir: ${label}`}
        disabled={disabled || value <= min}
        onClick={() => onChange(value - 1)}
      >
        <Minus className="size-5" aria-hidden="true" />
      </button>
      <span
        className="text-text-primary min-w-6 text-center text-lg font-bold tabular-nums"
        aria-live="polite"
      >
        {value}
      </span>
      <button
        type="button"
        className={button}
        aria-label={`Aumentar: ${label}`}
        disabled={disabled || value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}

const QUICK_COUNTS = Array.from({ length: 12 }, (_, index) => index + 1);

/** Um toque para até 12 pessoas; grupo maior digita. */
export function GuestPicker({
  current,
  disabled,
  onPick,
}: {
  current?: number | null;
  disabled: boolean;
  onPick: (count: number) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="Quantas pessoas">
        {QUICK_COUNTS.map((count) => (
          <button
            key={count}
            type="button"
            disabled={disabled}
            aria-pressed={current === count}
            onClick={() => onPick(count)}
            className={cn(
              'border-border-strong text-text-primary focus-visible:ring-brand-600 h-14 rounded-xl border text-xl font-bold focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50',
              current === count && 'border-brand-600! bg-brand-50 text-brand-800',
            )}
          >
            {count}
          </button>
        ))}
      </div>
      <form
        className="mt-3 flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const count = Number(new FormData(event.currentTarget).get('count'));
          if (Number.isInteger(count) && count > 0) onPick(count);
        }}
      >
        <label className="text-text-secondary flex-1 text-sm">
          Grupo maior
          <input
            name="count"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_TABLE_PEOPLE}
            required
            disabled={disabled}
            placeholder="Ex.: 20"
            className="border-border-strong bg-surface text-text-primary focus-visible:ring-brand-600 mt-1 h-12 w-full rounded-xl border px-3 text-base focus-visible:ring-2 focus-visible:outline-none"
          />
        </label>
        <Button type="submit" variant="outline" className="h-12" disabled={disabled}>
          Usar
        </Button>
      </form>
    </>
  );
}

export function Notice({
  tone = 'warning',
  children,
  action,
}: {
  tone?: 'warning' | 'error' | 'info';
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role="status"
      className={cn(
        'text-text-primary flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl p-3 text-sm',
        tone === 'warning' && 'bg-warning-light',
        tone === 'error' && 'bg-error-light',
        tone === 'info' && 'bg-info-light',
      )}
    >
      <div className="min-w-0 flex-1 basis-40">{children}</div>
      {action}
    </div>
  );
}
