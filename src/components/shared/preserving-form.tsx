'use client';

import {
  createContext,
  use,
  useRef,
  useTransition,
  type ComponentPropsWithRef,
  type FormEvent,
} from 'react';

const FormPendingContext = createContext(false);

/** Estado de envio do `PreservingForm` mais próximo. */
export function usePreservingFormPending() {
  return use(FormPendingContext);
}

type PreservingFormAction = (formData: FormData, form: HTMLFormElement) => unknown;

export type PreservingFormProps = Omit<ComponentPropsWithRef<'form'>, 'action' | 'onSubmit'> & {
  action: PreservingFormAction;
};

function readFormData(form: HTMLFormElement, submitter: HTMLElement | null) {
  if (!submitter) return new FormData(form);
  try {
    return new FormData(form, submitter);
  } catch {
    return new FormData(form);
  }
}

/**
 * Formulário que envia em uma Transition sem o reset automático do React 19.
 *
 * Com `<form action={fn}>`, o React restaura os campos não controlados para o
 * `defaultValue` sempre que a função termina sem lançar erro, inclusive quando
 * ela devolve um erro de validação. Isso apagava o que o usuário digitou. Aqui
 * os valores permanecem; quem precisar limpar pode chamar `form.reset()` na ação.
 */
export function PreservingForm({ action, children, ...props }: PreservingFormProps) {
  const [pending, startTransition] = useTransition();
  const submittingRef = useRef(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;

    const form = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter ?? null;
    const formData = readFormData(form, submitter);

    submittingRef.current = true;
    startTransition(async () => {
      try {
        await action(formData, form);
      } finally {
        submittingRef.current = false;
      }
    });
  }

  return (
    <FormPendingContext value={pending}>
      <form {...props} onSubmit={handleSubmit}>
        {children}
      </form>
    </FormPendingContext>
  );
}
