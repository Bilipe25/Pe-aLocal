'use client';

import { useId } from 'react';

import {
  composeWhatsappMessage,
  WHATSAPP_MESSAGE_MAX_LENGTH,
  whatsappMessageLength,
  type WhatsappMessageParts,
} from '@/domain/store-whatsapp/messages';
import { cn } from '@/lib/utils';

const FIELD =
  'block w-full resize-none field-sizing-content bg-transparent px-3 text-base leading-relaxed focus:outline-none disabled:opacity-60';

function rowsFor(value: string) {
  return value.split('\n').reduce((rows, line) => rows + Math.ceil((line.length + 1) / 30), 0);
}

/** Dois campos com o link preso no meio: não há como apagá-lo sem querer. */
export function MessageEditor({
  title,
  parts,
  menuUrl,
  disabled,
  onChange,
  onRestore,
}: {
  title: string;
  parts: WhatsappMessageParts;
  menuUrl: string;
  disabled: boolean;
  onChange: (parts: WhatsappMessageParts) => void;
  onRestore: () => void;
}) {
  const id = useId();
  const length = whatsappMessageLength(composeWhatsappMessage(parts, menuUrl));
  const tooLong = length > WHATSAPP_MESSAGE_MAX_LENGTH;
  return (
    <fieldset className="border-border bg-surface min-w-0 rounded-xl border p-4 sm:p-5">
      <legend className="sr-only">Texto de {title}</legend>
      <p className="text-text-primary text-base font-bold" aria-hidden="true">
        Sua mensagem
      </p>
      <div
        className={cn(
          'focus-within:border-brand-600 focus-within:ring-brand-100 mt-3 rounded-xl border py-1 focus-within:ring-3',
          tooLong ? 'border-error' : 'border-border-strong',
        )}
      >
        <textarea
          aria-label="Texto antes do link"
          aria-describedby={`${id}-help ${id}-count`}
          aria-invalid={tooLong}
          className={cn(FIELD, 'min-h-14 pt-2.5')}
          rows={Math.max(2, rowsFor(parts.before))}
          value={parts.before}
          disabled={disabled}
          onChange={(event) => onChange({ ...parts, before: event.target.value })}
        />
        <p className="px-3 py-1">
          <span className="bg-info-light text-info inline-block rounded-md px-2 py-0.5 text-[15px] font-semibold">
            link do cardápio
          </span>
        </p>
        <textarea
          aria-label="Texto depois do link"
          aria-describedby={`${id}-help ${id}-count`}
          aria-invalid={tooLong}
          placeholder="Texto depois do link, se quiser"
          className={cn(FIELD, 'placeholder:text-text-muted min-h-11 pb-2.5')}
          rows={Math.max(1, rowsFor(parts.after))}
          value={parts.after}
          disabled={disabled}
          onChange={(event) => onChange({ ...parts, after: event.target.value })}
        />
      </div>
      <div className="mt-2 flex items-start justify-between gap-3 text-sm">
        <p id={`${id}-help`} className="text-text-secondary">
          O link entra sozinho e não pode ser apagado.
        </p>
        <p
          id={`${id}-count`}
          className={cn(
            'shrink-0 tabular-nums',
            tooLong ? 'text-error font-semibold' : 'text-text-secondary',
          )}
        >
          <span className="sr-only">Tamanho com o link: </span>
          {length}/{WHATSAPP_MESSAGE_MAX_LENGTH}
        </p>
      </div>
      {tooLong && (
        <p className="text-error mt-1 text-sm" role="alert">
          A mensagem passou do limite. Encurte um pouco para salvar.
        </p>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={onRestore}
        className="text-brand-700 focus-visible:ring-brand-600 mt-1 -ml-2 inline-flex min-h-11 items-center rounded-lg px-2 text-[15px] font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
      >
        Voltar ao texto original
      </button>
    </fieldset>
  );
}
