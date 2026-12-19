'use client';

import { useFormStatus } from 'react-dom';
import { Loader2 } from 'lucide-react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { usePreservingFormPending } from '@/components/shared/preserving-form';

interface FormSubmitButtonProps extends ButtonProps {
  pendingLabel?: string;
  /** Mantém o botão ocupado enquanto a próxima tela carrega. */
  pending?: boolean;
}

export function FormSubmitButton({
  children,
  pendingLabel = 'Salvando…',
  disabled,
  pending: pendingProp = false,
  ...props
}: FormSubmitButtonProps) {
  const { pending: actionPending } = useFormStatus();
  const preservingFormPending = usePreservingFormPending();
  // `pending` de fora cobre a troca de tela que vem depois de salvar.
  const pending = actionPending || preservingFormPending || pendingProp;

  return (
    <Button type="submit" disabled={disabled || pending} aria-busy={pending} {...props}>
      {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
      {pending ? pendingLabel : children}
    </Button>
  );
}
