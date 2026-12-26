'use client';

import { ArrowLeft, CircleCheck, TriangleAlert, WifiOff } from 'lucide-react';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import type { CashCheck } from '@/domain/store-day/summary';
import { cents } from '@/features/deliveries/commands';
import { cn, formatCurrency } from '@/lib/utils';

export function ClosingPage({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-2xl space-y-4 pb-6">{children}</div>;
}

export function ClosingHeader({
  title,
  subtitle,
  back,
  icon,
  action,
}: {
  title: string;
  subtitle: string;
  back?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="flex items-center gap-3">
      {back ? (
        <Button asChild variant="secondary" size="icon" className="size-11 shrink-0 rounded-full">
          <Link href={back} aria-label="Voltar">
            <ArrowLeft aria-hidden="true" />
          </Link>
        </Button>
      ) : null}
      {icon}
      <div className="min-w-0 flex-1">
        <h1 className="font-display text-text-primary text-[1.75rem] leading-[1.1] font-semibold tracking-[-0.01em] wrap-anywhere">
          {title}
        </h1>
        <p className="text-text-secondary mt-0.5 text-sm">{subtitle}</p>
      </div>
      {action}
    </header>
  );
}

export function Card({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <section
      aria-label={label}
      className={cn('border-border bg-surface rounded-2xl border px-4', className)}
    >
      {children}
    </section>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-text-primary px-0.5 pt-1 font-semibold">{children}</h2>;
}

export function MoneyRow({
  label,
  hint,
  value,
  strong,
  tone,
  action,
}: {
  label: string;
  hint?: ReactNode;
  value: ReactNode;
  strong?: boolean;
  tone?: 'warning' | 'success';
  action?: ReactNode;
}) {
  return (
    <div className="border-border flex min-h-14 items-center justify-between gap-4 border-b py-2.5 last:border-b-0">
      <div className="min-w-0">
        <p className={cn('text-text-primary', strong && 'text-lg font-bold')}>{label}</p>
        {hint ? <p className="text-text-secondary text-sm wrap-anywhere">{hint}</p> : null}
        {action}
      </div>
      <p
        className={cn(
          'text-text-primary shrink-0 text-right font-semibold tabular-nums',
          strong && 'text-lg font-bold',
          tone === 'warning' && 'text-warning',
          tone === 'success' && 'text-success',
        )}
      >
        {value}
      </p>
    </div>
  );
}

/** Aceita "660", "660,5" e "1.234,50". Nulo enquanto não for um valor. */
export function parseMoney(text: string) {
  const value = cents(text.replace(/\.(?=\d{3}(\D|$))/g, ''));
  return value < 0 ? null : value;
}

export function moneyText(value: number) {
  return (value / 100).toFixed(2).replace('.', ',');
}

export function MoneyField({
  label,
  value,
  onChange,
  disabled,
  large,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  large?: boolean;
  hint?: string;
}) {
  const id = useId();
  const invalid = value.trim() !== '' && parseMoney(value) === null;
  return (
    <div>
      <label htmlFor={id} className="text-text-primary mb-2 block px-0.5 font-semibold">
        {label}
      </label>
      <div
        className={cn(
          'bg-surface border-border-hover focus-within:border-garrafa-700 flex items-center gap-2 rounded-2xl border-2 px-4',
          large ? 'min-h-18' : 'min-h-13',
          invalid && 'border-error focus-within:border-error',
          disabled && 'opacity-60',
        )}
      >
        <span
          className={cn('text-text-primary font-bold', large ? 'text-3xl' : 'text-lg')}
          aria-hidden="true"
        >
          R$
        </span>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={14}
          value={value}
          disabled={disabled}
          aria-invalid={invalid}
          aria-describedby={invalid || hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(event.target.value.replace(/[^\d.,]/g, ''))}
          onBlur={() => {
            const parsed = parseMoney(value);
            if (parsed !== null) onChange(moneyText(parsed));
          }}
          className={cn(
            'text-text-primary w-full min-w-0 bg-transparent font-bold tabular-nums outline-none',
            large ? 'text-3xl' : 'text-lg',
          )}
        />
      </div>
      {invalid || hint ? (
        <p
          id={`${id}-hint`}
          className={cn('mt-1.5 px-0.5 text-sm', invalid ? 'text-error' : 'text-text-secondary')}
        >
          {invalid ? 'Escreva só o valor, como 25,50.' : hint}
        </p>
      ) : null}
    </div>
  );
}

export function CheckBanner({ check, help }: { check: CashCheck; help?: string }) {
  if (check.kind === 'EXACT') {
    return (
      <p
        role="status"
        className="bg-success-light text-success flex min-h-14 items-center gap-3 rounded-2xl px-4 font-semibold"
      >
        <CircleCheck className="size-5 shrink-0" aria-hidden="true" /> Bateu certinho
      </p>
    );
  }
  return (
    <div role="status" className="bg-warning-light text-warning rounded-2xl px-4 py-3">
      <p className="flex items-baseline justify-between gap-3 text-lg font-bold">
        <span>{check.kind === 'MISSING' ? 'Faltam' : 'Sobram'}</span>{' '}
        <span className="tabular-nums">{formatCurrency(check.cents)}</span>
      </p>
      {help ? <p className="mt-0.5 text-sm">{help}</p> : null}
    </div>
  );
}

export function Notice({
  children,
  tone = 'warning',
}: {
  children: ReactNode;
  tone?: 'warning' | 'error' | 'neutral';
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 rounded-2xl px-4 py-3 text-sm',
        tone === 'warning' && 'bg-warning-light text-warning',
        tone === 'error' && 'bg-error-light text-error',
        tone === 'neutral' && 'bg-surface-tertiary text-text-primary',
      )}
    >
      {tone === 'neutral' ? null : (
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function OfflineNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="status"
      className="bg-surface-tertiary text-text-primary flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2 text-sm"
    >
      <span className="flex items-center gap-2">
        <WifiOff className="size-4 shrink-0" aria-hidden="true" />
        Sem conexão. Estes números podem estar desatualizados.
      </span>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Atualizar
      </Button>
    </div>
  );
}

/** Barra fixa da ação principal: no celular ocupa o lugar do menu de baixo. */
export function ActionBar({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <div
      data-store-actions=""
      className="border-border bg-surface sticky bottom-0 z-20 -mx-4 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:mx-0 sm:rounded-2xl sm:border"
    >
      {children}
      {note ? <p className="text-text-secondary mt-2 text-center text-sm">{note}</p> : null}
    </div>
  );
}
