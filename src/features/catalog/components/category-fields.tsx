'use client';

import type { ReactNode } from 'react';
import { Check } from 'lucide-react';

import { AiWritingAssist } from '@/features/ai/components/ai-writing-assist';
import {
  CATEGORY_WEEKDAYS,
  minuteToTime,
  type CategoryWeekday,
} from '@/domain/catalog/category-schedule';
import { cn } from '@/lib/utils';

// Peças comuns à criação e à página da categoria, no visual do painel.

export const categoryFieldBox =
  'border-border bg-surface text-text-primary focus-within:border-brand-500! flex h-12 items-center gap-2 rounded-[0.625rem] border px-3.5';
export const categoryFieldInput =
  'placeholder:text-text-muted min-w-0 flex-1 bg-transparent text-[0.9375rem] outline-none!';
export const categoryLabelText = 'text-text-primary text-sm font-semibold';
export const categoryDivider = 'border-t border-[rgb(28_25_21/0.07)]! dark:border-white/[0.07]!';

export function CategoryCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-border bg-surface rounded-[0.875rem] border p-4 xl:p-5">
      <h3 className="text-text-primary mb-3 text-base font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** Foto, nome e descrição. */
export function CategoryInfoFields({
  imageSlot,
  defaultName,
  defaultDescription,
}: {
  imageSlot?: ReactNode;
  defaultName: string;
  defaultDescription: string;
}) {
  return (
    <div className="flex flex-col gap-4">
      {imageSlot}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="category-name" className={categoryLabelText}>
          Nome
        </label>
        <span className={categoryFieldBox}>
          <input
            id="category-name"
            name="name"
            defaultValue={defaultName}
            required
            placeholder="Ex.: Hambúrgueres"
            className={categoryFieldInput}
          />
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="category-description" className={categoryLabelText}>
          Descrição
        </label>
        <textarea
          id="category-description"
          name="description"
          defaultValue={defaultDescription}
          placeholder="Breve descrição desta categoria"
          className="border-border bg-surface text-text-primary placeholder:text-text-muted focus:border-brand-500! min-h-[5.5rem] w-full rounded-[0.625rem] border px-3.5 py-3 text-[0.9375rem] outline-none!"
        />
        <AiWritingAssist
          kind="CATEGORY_DESCRIPTION"
          targetId="category-description"
          nameId="category-name"
        />
      </div>
    </div>
  );
}

/** Caixa de marcar do painel (marcada = cor de seleção), com texto de apoio opcional. */
export function CheckRow({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-[0.6875rem]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        className={cn(
          'peer-focus-visible:ring-brand-500 flex size-[1.375rem] shrink-0 items-center justify-center rounded-md border-2 peer-focus-visible:ring-2',
          checked
            ? 'border-surface-inverse! bg-surface-inverse dark:bg-success dark:border-success! text-white'
            : 'border-text-muted!',
        )}
        aria-hidden="true"
      >
        {checked ? <Check className="size-4" strokeWidth={3} /> : null}
      </span>
      <span className="min-w-0">
        <span className="text-text-primary block text-[0.9375rem] leading-[1.375rem] font-semibold">
          {label}
        </span>
        {description ? (
          <span className="text-text-secondary block text-[0.8125rem]">{description}</span>
        ) : null}
      </span>
    </label>
  );
}

/** "Quando aparece": visível no cardápio, dias da semana e horário. */
export function CategoryScheduleFields({
  isActive,
  onActiveChange,
  weekdays,
  onToggleWeekday,
  hasHours,
  onHasHoursChange,
  startMinute,
  endMinute,
}: {
  isActive: boolean;
  onActiveChange: (next: boolean) => void;
  weekdays: CategoryWeekday[];
  onToggleWeekday: (day: CategoryWeekday) => void;
  hasHours: boolean;
  onHasHoursChange: (next: boolean) => void;
  startMinute: number | null;
  endMinute: number | null;
}) {
  return (
    <>
      <div className="flex min-h-16 items-center gap-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-text-primary text-[0.9375rem] font-semibold">Visível no cardápio</p>
          <p className="text-text-secondary text-[0.8125rem]">
            Desligada, a categoria e os produtos dela somem do cardápio.
          </p>
        </div>
        <input type="hidden" name="isActive" value={isActive ? 'true' : 'false'} />
        <button
          type="button"
          role="switch"
          aria-checked={isActive}
          aria-label="Visível no cardápio"
          onClick={() => onActiveChange(!isActive)}
          className="focus-visible:ring-brand-500 flex h-11 w-14 shrink-0 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
        >
          <span
            className={cn(
              'flex h-[1.625rem] w-11 items-center rounded-full p-[3px] transition-colors duration-150',
              isActive ? 'bg-[#276B43] dark:bg-[#3E9B66]' : 'bg-[#8A8176] dark:bg-[#746B60]',
            )}
            aria-hidden="true"
          >
            <span
              className={cn(
                'size-5 rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.3)] transition-transform duration-150',
                isActive && 'translate-x-[1.125rem]',
              )}
            />
          </span>
        </button>
      </div>

      <div className={cn(categoryDivider, 'flex flex-col gap-2.5 pt-3.5')}>
        <div>
          <p className="text-text-primary text-sm font-semibold">Dias</p>
          <p className="text-text-secondary text-[0.8125rem]">
            Sem dias e sem horário, aparece sempre que a loja está aberta.
          </p>
        </div>
        <input type="hidden" name="availableWeekdays" value={weekdays.join(',')} />
        <div
          role="group"
          aria-label="Dias da semana"
          className="grid max-w-[23.75rem] grid-cols-7 gap-[3px]"
        >
          {CATEGORY_WEEKDAYS.map((day) => {
            const active = weekdays.includes(day.value);
            return (
              <button
                key={day.value}
                type="button"
                aria-pressed={active}
                onClick={() => onToggleWeekday(day.value)}
                className={cn(
                  'focus-visible:ring-brand-500 h-11 rounded-full border text-[0.8125rem] font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none',
                  active
                    ? 'border-surface-inverse! bg-surface-inverse dark:bg-success-light dark:text-success dark:border-success-light! text-white'
                    : 'bg-surface text-text-primary hover:bg-surface-secondary',
                )}
              >
                {day.short}
              </button>
            );
          })}
        </div>
        <CheckRow checked={hasHours} onChange={onHasHoursChange} label="Só em um horário" />
        {hasHours ? (
          <div className="flex flex-wrap items-end gap-3">
            {(
              [
                ['availableStart', 'Das', startMinute, '06:00'],
                ['availableEnd', 'Até', endMinute, '11:00'],
              ] as const
            ).map(([name, label, minute, fallback]) => (
              <div key={name} className="flex flex-col gap-1.5">
                <label htmlFor={`category-${name}`} className={categoryLabelText}>
                  {label}
                </label>
                <span className={cn(categoryFieldBox, 'w-36')}>
                  <input
                    id={`category-${name}`}
                    name={name}
                    type="time"
                    required
                    defaultValue={minuteToTime(minute) || fallback}
                    className={categoryFieldInput}
                  />
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}
