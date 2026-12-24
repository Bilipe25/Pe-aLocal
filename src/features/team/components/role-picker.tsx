'use client';

import { useId } from 'react';

import { ROLE_PRESENTATION } from '@/features/team/presentation';
import { cn } from '@/lib/utils';
import type { TenantRole } from '@/server/permissions';

/** Escolha do papel em cartões com ícone. */
export function RolePicker<Role extends TenantRole>({
  options,
  value,
  onChange,
}: {
  options: readonly Role[];
  value: Role;
  onChange: (role: Role) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="text-text-primary font-semibold">Papel</legend>
      <div className={cn('mt-2 grid gap-2', options.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
        {options.map((option) => {
          const { label, icon: Icon } = ROLE_PRESENTATION[option];
          return (
            <label
              key={option}
              className={cn(
                'has-focus-visible:ring-brand-600 flex min-h-18 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border px-1 py-2.5 text-center text-sm font-semibold transition-colors has-focus-visible:ring-2 has-focus-visible:ring-offset-2',
                value === option
                  ? 'border-brand-600 bg-brand-50 text-brand-800 ring-brand-600 ring-1'
                  : 'border-border text-text-primary hover:bg-surface-secondary',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option}
                checked={value === option}
                onChange={() => onChange(option)}
                className="sr-only"
              />
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
