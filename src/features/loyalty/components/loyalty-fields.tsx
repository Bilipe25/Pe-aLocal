'use client';

import { ChevronDown, CircleAlert, Minus, Plus } from 'lucide-react';
import type { ReactNode } from 'react';

import { FieldMessage } from '@/components/shared/form-message';
import { Input } from '@/components/ui/input';
import type { LoyaltyProductOption } from '@/features/loyalty/loyalty-draft';
import { cn, formatCurrency } from '@/lib/utils';

export const CARD = 'border-border bg-surface rounded-[0.875rem] border p-4';
export const PAGE = 'grid max-w-2xl gap-3 text-[0.9375rem] md:max-w-none md:gap-4';
export const PAGE_TITLE =
  'font-display text-[1.75rem] leading-[1.1] font-semibold tracking-[-0.01em] lg:text-4xl';
/** Tablet deitado e computador: bloco principal à esquerda, apoio e botões à direita. */
export const COLUMNS =
  'grid gap-3 md:gap-4 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] lg:items-start';
export const MAIN = 'min-w-0 lg:col-start-1 lg:row-start-1';
export const SIDE = 'grid min-w-0 gap-3 lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1';
const SELECTED = 'border-brand-600 bg-brand-50 ring-brand-600 ring-1 ring-inset';
const FOCUS =
  'has-focus-visible:ring-brand-600 has-focus-visible:ring-2 has-focus-visible:ring-offset-2';

/** Número com botões de menos e mais, sem abrir o teclado. */
export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const button =
    'focus-visible:ring-brand-600 disabled:text-text-muted disabled:bg-surface-secondary grid size-[2.875rem] place-items-center focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none';
  return (
    <div role="group" aria-label={label} className="flex items-center justify-between gap-3">
      <span className="font-semibold">{label}</span>
      <span className="border-border-strong flex shrink-0 overflow-hidden rounded-[0.625rem] border">
        <button
          type="button"
          aria-label="Menos um"
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
          className={button}
        >
          <Minus className="size-5" aria-hidden="true" />
        </button>
        <output className="w-11 self-center text-center text-lg font-bold">{value}</output>
        <button
          type="button"
          aria-label="Mais um"
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
          className={button}
        >
          <Plus className="size-5" aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}

/** Escolha única em botões lado a lado, com rádios de verdade por baixo. */
export function Chips<T extends string | number | null>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string;
  name: string;
  value: T;
  options: { value: T; label: string; spoken?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 font-semibold">{legend}</legend>
      <div className="grid auto-cols-fr grid-flow-col gap-2">
        {options.map((option) => (
          <label
            key={String(option.value)}
            className={cn(
              'relative flex min-h-11 cursor-pointer items-center justify-center rounded-[0.625rem] border px-1 text-center text-sm leading-tight font-semibold',
              FOCUS,
              option.value === value ? SELECTED : 'border-border-strong bg-surface',
            )}
          >
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              aria-label={option.spoken ?? option.label}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
            <span aria-hidden="true">{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function PresetOption({
  name,
  title,
  description,
  checked,
  disabled = false,
  onSelect,
}: {
  name: string;
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <label
      className={cn(
        'relative flex min-h-16 items-center gap-3 rounded-xl border px-3.5 py-2.5 md:items-start md:py-3.5',
        FOCUS,
        checked ? SELECTED : 'border-border-strong bg-surface',
        disabled ? 'bg-surface-secondary cursor-not-allowed' : 'cursor-pointer',
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
        aria-label={`${title}. ${description}`}
        className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
      <span
        aria-hidden="true"
        className={cn(
          'grid size-5 shrink-0 place-items-center rounded-full',
          checked ? 'bg-brand-600' : 'bg-text-muted',
        )}
      >
        <span className={cn('bg-surface rounded-full', checked ? 'size-2' : 'size-4')} />
      </span>
      <span aria-hidden="true" className="min-w-0">
        <b className="block">{title}</b>
        <span className="text-text-secondary block text-sm">{description}</span>
      </span>
    </label>
  );
}

export function ValueField({
  id,
  label,
  hint,
  unit = 'R$',
  value,
  onChange,
  errors,
}: {
  id: string;
  label: string;
  hint?: string;
  unit?: 'R$' | '%';
  value: string;
  onChange: (value: string) => void;
  errors?: string[];
}) {
  const described = [hint ? `${id}-help` : null, errors ? `${id}-error` : null].filter(Boolean);
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <label htmlFor={id} className="font-semibold">
            {label}
          </label>
          {hint ? (
            <span id={`${id}-help`} className="text-text-secondary block text-sm">
              {hint}
            </span>
          ) : null}
        </span>
        <span className="relative w-32 shrink-0">
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute top-1/2 -translate-y-1/2',
              unit === 'R$' ? 'left-3' : 'right-3',
            )}
          >
            {unit}
          </span>
          <Input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            value={value}
            placeholder={unit === 'R$' ? '0,00' : undefined}
            onChange={(event) => onChange(event.target.value)}
            aria-invalid={Boolean(errors)}
            aria-describedby={described.length ? described.join(' ') : undefined}
            className={cn(
              'aria-invalid:ring-error h-[2.875rem] rounded-[0.625rem] text-base font-semibold aria-invalid:ring-1',
              unit === 'R$' ? 'pl-10' : 'pr-9',
            )}
          />
        </span>
      </div>
      {errors ? (
        <div className="mt-1.5">
          <FieldMessage id={`${id}-error`} errors={errors} />
        </div>
      ) : null}
    </div>
  );
}

export function ProductField({
  id,
  value,
  products,
  onChange,
  errors,
}: {
  id: string;
  value: string;
  products: LoyaltyProductOption[];
  onChange: (value: string) => void;
  errors?: string[];
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 block font-semibold">
        Produto que ele ganha
      </label>
      <div className="relative">
        <select
          id={id}
          value={products.some((product) => product.id === value) ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(errors)}
          aria-describedby={errors ? `${id}-help ${id}-error` : `${id}-help`}
          className="border-border-strong bg-surface aria-invalid:ring-error focus-visible:ring-brand-100 focus-visible:border-brand-600 h-[2.875rem] w-full appearance-none rounded-[0.625rem] border pr-10 pl-3 text-base font-semibold focus-visible:ring-3 focus-visible:outline-none aria-invalid:ring-1"
        >
          <option value="">Escolha o produto</option>
          {products.map((product) => (
            <option key={product.id} value={product.id} disabled={product.isSoldOut}>
              {product.name} · {product.isSoldOut ? 'esgotado' : formatCurrency(product.basePrice)}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2"
        />
      </div>
      <p id={`${id}-help`} className="text-text-secondary mt-1.5 text-sm">
        Vale uma unidade. Adicionais continuam pagos.
      </p>
      <FieldMessage id={`${id}-error`} errors={errors} />
    </div>
  );
}

export function CustomerPreview({
  preview,
}: {
  preview: { promise: string; usage: string; earning: string | null };
}) {
  return (
    <section
      aria-label="O cliente vai ver"
      className="bg-surface-tertiary rounded-xl p-3.5 wrap-anywhere"
    >
      <p className="text-text-secondary text-sm">O cliente vai ver</p>
      <p className="font-bold">{preview.promise}</p>
      <p className="text-text-secondary mt-1 text-sm">{preview.usage}</p>
      {preview.earning ? <p className="text-text-secondary text-sm">{preview.earning}</p> : null}
    </section>
  );
}

export function PrizeCost({ cost }: { cost: { headline: string; detail: string | null } | null }) {
  if (!cost) return null;
  return (
    <section
      aria-label="Quanto custa"
      className="bg-surface-tertiary rounded-xl p-3.5 wrap-anywhere"
    >
      <p className="text-text-secondary text-sm">Quanto custa</p>
      <p className="font-bold">{cost.headline}</p>
      {cost.detail ? <p className="text-text-secondary mt-1 text-sm">{cost.detail}</p> : null}
    </section>
  );
}

export function SaveError({ title, detail }: { title: string; detail?: ReactNode }) {
  return (
    <div
      role="alert"
      className="bg-error-light text-error flex gap-2.5 rounded-xl px-3.5 py-3 text-sm"
    >
      <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
      <div>
        <p className="font-bold">{title}</p>
        {detail ? <p>{detail}</p> : null}
      </div>
    </div>
  );
}
