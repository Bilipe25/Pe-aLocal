'use client';

import { useId, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import {
  AdminFormField,
  toFieldErrors,
  type FieldErrors,
} from '@/components/admin/admin-form-field';
import { FieldMessage, FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import type { ActionResult } from '@/server/errors';

export interface BillingField {
  name: string;
  label: string;
  type?: 'text' | 'date' | 'money' | 'number' | 'select';
  defaultValue?: string;
  hint?: string;
  min?: string;
  max?: string;
  maxLength?: number;
  required?: boolean;
  options?: { value: string; label: string }[];
}

export type BillingFormAction = (formData: FormData) => Promise<ActionResult<unknown>>;

function FieldInput({ field, errors }: { field: BillingField; errors?: string[] }) {
  const id = useId();
  if (field.type === 'select') {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>{field.label}</Label>
        <select
          id={id}
          name={field.name}
          defaultValue={field.defaultValue}
          aria-invalid={errors?.length ? true : undefined}
          aria-describedby={errors?.length ? `${id}-error` : undefined}
          className="border-border-strong bg-surface text-text-primary focus-visible:border-brand-600 focus-visible:ring-brand-100 aria-invalid:border-error h-10 w-full rounded-lg border px-3 text-sm focus-visible:ring-3 focus-visible:outline-none pointer-coarse:min-h-11 pointer-coarse:text-base"
        >
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <FieldMessage id={`${id}-error`} errors={errors} />
      </div>
    );
  }
  return (
    <AdminFormField
      id={id}
      name={field.name}
      label={field.label}
      hint={field.hint}
      type={field.type === 'date' || field.type === 'number' ? field.type : 'text'}
      inputMode={field.type === 'money' ? 'decimal' : undefined}
      placeholder={field.type === 'money' ? '0,00' : undefined}
      defaultValue={field.defaultValue}
      min={field.min}
      max={field.max}
      maxLength={field.maxLength}
      required={field.required}
      autoComplete="off"
      errors={errors}
    />
  );
}

/** Campos, erros e envio de uma ação de cobrança. */
export function BillingForm({
  fields,
  action,
  submitLabel,
  success,
  submitVariant,
  description,
  onDone,
  className,
  label,
}: {
  fields: BillingField[];
  action: BillingFormAction;
  submitLabel: string;
  success: string;
  submitVariant?: ButtonProps['variant'];
  description?: string;
  /** Com `onDone`, mostra "Voltar" e fecha depois de salvar. */
  onDone?: () => void;
  className?: string;
  label: string;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  return (
    <PreservingForm
      aria-label={label}
      className={cn('space-y-4', className)}
      action={async (formData) => {
        setMessage(null);
        setErrors({});
        const result = await action(formData);
        if (!result.success) {
          setErrors(toFieldErrors(result.error.details));
          setMessage(result.error.message);
          return;
        }
        toast.success(success);
        onDone?.();
      }}
    >
      {description ? <p className="text-text-secondary text-sm">{description}</p> : null}
      <FormMessage message={message} />
      {fields.map((field) => (
        <FieldInput key={field.name} field={field} errors={errors[field.name]} />
      ))}
      <div className="flex flex-wrap justify-end gap-2">
        {onDone ? (
          <Button type="button" variant="ghost" onClick={onDone}>
            Voltar
          </Button>
        ) : null}
        <FormSubmitButton variant={submitVariant}>{submitLabel}</FormSubmitButton>
      </div>
    </PreservingForm>
  );
}

/** Botão que abre a própria confirmação no lugar, com os campos necessários. */
export function BillingActionButton({
  label,
  icon,
  variant = 'outline',
  size,
  className,
  destructive = false,
  ...form
}: {
  label: string;
  icon?: ReactNode;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  className?: string;
  destructive?: boolean;
  fields?: BillingField[];
  action: BillingFormAction;
  submitLabel: string;
  success: string;
  description?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        onClick={() => setOpen(true)}
      >
        {icon}
        {label}
      </Button>
    );
  }
  return (
    <div className="bg-surface-secondary w-full basis-full rounded-lg p-4">
      <p className="text-text-primary mb-2 text-sm font-semibold">{label}</p>
      <BillingForm
        {...form}
        fields={form.fields ?? []}
        label={label}
        submitVariant={destructive ? 'destructive' : 'default'}
        onDone={() => setOpen(false)}
      />
    </div>
  );
}
