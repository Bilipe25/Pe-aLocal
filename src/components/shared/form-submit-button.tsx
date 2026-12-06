'use client';

import { useFormStatus } from 'react-dom';
import { Loader2 } from 'lucide-react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { usePreservingFormPending } from '@/components/shared/preserving-form';

interface FormSubmitButtonProps extends ButtonProps {
  pendingLabel?: string;
}

export function FormSubmitButton({
  children,
  pendingLabel = 'Salvando…',
  disabled,
  ...props
}: FormSubmitButtonProps) {
  const { pending: actionPending } = useFormStatus();
  const preservingFormPending = usePreservingFormPending();
  const pending = actionPending || preservingFormPending;

  return (
    <Button type="submit" disabled={disabled || pending} aria-busy={pending} {...props}>
      {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
      {pending ? pendingLabel : children}
    </Button>
  );
}
