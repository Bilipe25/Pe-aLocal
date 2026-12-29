'use client';

import { ChevronDown, type LucideIcon, Plus } from 'lucide-react';
import { type ReactNode, useId } from 'react';

import { cn } from '@/lib/utils';

/** Linha recolhida do pedido. Preenchida, mostra o resumo sem precisar abrir. */
export function PosFoldRow({
  icon: Icon,
  label,
  hint,
  summary,
  problem,
  open,
  onToggle,
  children,
}: {
  icon: LucideIcon;
  label: string;
  /** Texto da linha ainda vazia. */
  hint?: string;
  summary: string;
  /** Erro no que está dentro: aparece mesmo com a linha fechada. */
  problem?: string | null;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const contentId = useId();
  const detail = problem ?? (summary || hint);
  return (
    <div className="border-border border-b last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={onToggle}
        className="hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
      >
        <Icon className="size-5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{label}</span>
          {detail ? (
            <span
              className={cn(
                'block truncate text-sm',
                problem ? 'text-error font-semibold' : 'text-text-secondary',
              )}
            >
              {detail}
            </span>
          ) : null}
        </span>
        {open || summary ? (
          <ChevronDown
            className={cn('size-5 shrink-0 transition-transform', open && 'rotate-180')}
            aria-hidden="true"
          />
        ) : (
          <Plus className="size-5 shrink-0" aria-hidden="true" />
        )}
      </button>
      <div id={contentId} hidden={!open} className="px-3 pt-1 pb-4">
        {open ? children : null}
      </div>
    </div>
  );
}
