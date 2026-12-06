'use client';

import type { ComponentProps, ReactNode } from 'react';

import { FieldMessage } from '@/components/shared/form-message';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type FieldErrors = Record<string, string[]>;

/** Converte os `details` de um `ActionResult` em erros por campo. */
export function toFieldErrors(details: Record<string, unknown>[] | undefined): FieldErrors {
  const errors: FieldErrors = {};
  for (const detail of details ?? []) {
    const field = typeof detail.field === 'string' ? detail.field : '';
    const message = typeof detail.message === 'string' ? detail.message : '';
    if (!field || !message) continue;
    (errors[field] ??= []).push(message);
  }
  return errors;
}

type AdminFormFieldProps = Omit<ComponentProps<typeof Input>, 'id' | 'name'> & {
  id: string;
  name: string;
  label: string;
  hint?: ReactNode;
  errors?: string[];
  action?: ReactNode;
};

export function AdminFormField({
  id,
  name,
  label,
  hint,
  errors,
  action,
  ...inputProps
}: AdminFormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = errors?.length ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          name={name}
          aria-invalid={errors?.length ? true : undefined}
          aria-describedby={describedBy}
          className={errors?.length ? 'border-error' : undefined}
          {...inputProps}
        />
        {action}
      </div>
      {hint && (
        <p id={hintId} className="text-text-muted text-xs">
          {hint}
        </p>
      )}
      <FieldMessage id={errorId ?? `${id}-error`} errors={errors} />
    </div>
  );
}
