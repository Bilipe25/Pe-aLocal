'use client';

import { Button } from '@/components/ui/button';
import { usePreservingFormPending } from '@/components/shared/preserving-form';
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
  const saving = usePreservingFormPending() || pending;
  return (
    <div
      data-store-actions=""
      hidden={!isDirty && !saving}
      className="max-xl:bg-surface sticky bottom-[var(--dashboard-bottom-nav-offset,0px)] z-20 max-xl:pb-[env(safe-area-inset-bottom)]"
    >
      <div className="border-border bg-surface flex flex-wrap items-center justify-between gap-2 border-t py-3">
        <span aria-live="polite" className="text-text-secondary sr-only text-sm sm:not-sr-only">
          {saving ? 'Salvando…' : 'Alterações não salvas'}
        </span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 max-sm:w-full max-sm:[&_button]:h-auto max-sm:[&_button]:min-h-11 max-sm:[&_button]:grow max-sm:[&_button]:px-2 max-sm:[&_button]:whitespace-normal">
          <Button
            type="button"
            variant="ghost"
            onClick={onRestore}
            disabled={!isDirty || saving}
            aria-label="Descartar alterações"
          >
            Descartar<span className="hidden sm:inline"> alterações</span>
          </Button>
          <FormSubmitButton disabled={!isDirty || pending || submitDisabled} pending={pending}>
            {submitLabel}
          </FormSubmitButton>
        </div>
      </div>
    </div>
  );
}
