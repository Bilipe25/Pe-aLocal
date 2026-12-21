'use client';

import { Button } from '@/components/ui/button';
import { FormSubmitButton } from '@/components/shared/form-submit-button';

export function FormActions({
  isDirty,
  onRestore,
  submitLabel,
  pending = false,
  submitDisabled = false,
}: {
  isDirty: boolean;
  onRestore: () => void;
  submitLabel: string;
  pending?: boolean;
  submitDisabled?: boolean;
}) {
  return (
    <div
      data-store-actions=""
      hidden={!isDirty && !pending}
      className="max-xl:bg-surface sticky bottom-[var(--dashboard-bottom-nav-offset,0px)] z-20 max-xl:pb-[env(safe-area-inset-bottom)]"
    >
      <div className="border-border bg-surface flex flex-wrap items-center justify-between gap-2 border-t py-3">
        <span aria-live="polite" className="text-text-secondary sr-only text-sm sm:not-sr-only">
          {pending ? 'Salvando…' : 'Alterações não salvas'}
        </span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 max-[360px]:[&_button]:text-xs max-sm:[&_button]:px-2">
          <Button
            type="button"
            variant="ghost"
            onClick={onRestore}
            disabled={!isDirty || pending}
            aria-label="Descartar alterações"
          >
            Descartar<span className="hidden sm:inline"> alterações</span>
          </Button>
          <FormSubmitButton disabled={!isDirty || pending || submitDisabled} pending={pending}>
            {pending ? 'Salvando…' : submitLabel}
          </FormSubmitButton>
        </div>
      </div>
    </div>
  );
}
