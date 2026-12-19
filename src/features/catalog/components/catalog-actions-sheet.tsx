'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import * as Dialog from '@radix-ui/react-dialog';
import { Archive, ArrowUpDown, MoreHorizontal, Plus, X, type LucideIcon } from 'lucide-react';

import type { ToolMenuItem } from '@/features/catalog/components/tool-menu';

interface SheetAction {
  key: string;
  label: string;
  description?: string;
  icon: LucideIcon;
  href?: string;
  onSelect?: () => void;
}

/**
 * O ⋯ do catálogo no celular: junta o que é raro (nova categoria, organizar,
 * arquivados, ferramentas e IA) numa folha de baixo, com seções.
 */
export function CatalogActionsSheet({
  canManageCatalog,
  canReorderCatalog,
  canArchiveCatalog,
  onReorder,
  tools,
  aiTools,
}: {
  canManageCatalog: boolean;
  canReorderCatalog: boolean;
  canArchiveCatalog: boolean;
  onReorder: () => void;
  tools: ToolMenuItem[];
  aiTools: ToolMenuItem[];
}) {
  const [open, setOpen] = useState(false);

  const candidates: Array<SheetAction | false> = [
    canManageCatalog && {
      key: 'new-category',
      label: 'Nova categoria',
      icon: Plus,
      href: '/dashboard/catalog/categories/new',
    },
    canReorderCatalog && {
      key: 'reorder',
      label: 'Organizar ordem',
      icon: ArrowUpDown,
      onSelect: onReorder,
    },
    canArchiveCatalog && {
      key: 'archived',
      label: 'Arquivados',
      icon: Archive,
      href: '/dashboard/catalog/archived',
    },
  ];
  const main = candidates.filter((item): item is SheetAction => item !== false);

  if (main.length + tools.length + aiTools.length === 0) return null;

  function run(action: SheetAction) {
    setOpen(false);
    // A janela da ferramenta abre depois que a folha fecha, sem disputar o foco.
    if (action.onSelect) window.setTimeout(action.onSelect, 0);
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        aria-label="Mais ações do catálogo"
        className="border-border bg-surface text-text-secondary hover:bg-surface-secondary focus-visible:ring-brand-500 flex size-11 shrink-0 items-center justify-center rounded-[0.625rem] border focus-visible:ring-2 focus-visible:outline-none"
      >
        <MoreHorizontal className="size-5" aria-hidden="true" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="data-[state=open]:animate-fade fixed inset-0 z-40 bg-[rgb(28_25_21/0.5)] dark:bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="bg-surface fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-[0.875rem] pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgb(0_0_0/0.2)] focus:outline-none data-[state=open]:animate-[order-details-sheet-in_260ms_var(--ease-out)_both]"
        >
          <div className="bg-border mx-auto mb-1 h-[5px] w-10 rounded-full" aria-hidden="true" />
          <div className="flex items-center gap-2 py-1 pr-2 pl-4">
            <Dialog.Title className="text-text-primary flex-1 text-[1.0625rem] font-bold">
              Catálogo
            </Dialog.Title>
            <Dialog.Close
              aria-label="Fechar"
              className="bg-surface-tertiary text-text-secondary focus-visible:ring-brand-500 flex size-11 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none"
            >
              <X className="size-5" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <nav aria-label="Ações do catálogo">
            {main.map((action) => (
              <SheetRow key={action.key} action={action} onRun={() => run(action)} />
            ))}
            {tools.length > 0 ? (
              <SheetSection title="Ferramentas">
                {tools.map((action) => (
                  <SheetRow key={action.key} action={action} onRun={() => run(action)} />
                ))}
              </SheetSection>
            ) : null}
            {aiTools.length > 0 ? (
              <SheetSection title="IA">
                {aiTools.map((action) => (
                  <SheetRow key={action.key} action={action} onRun={() => run(action)} />
                ))}
              </SheetSection>
            ) : null}
          </nav>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SheetSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-text-muted px-4 pt-3.5 pb-1 text-xs font-bold">{title}</h3>
      {children}
    </section>
  );
}

function SheetRow({ action, onRun }: { action: SheetAction; onRun: () => void }) {
  const className = `text-text-primary hover:bg-surface-secondary focus-visible:bg-surface-secondary flex w-full items-center gap-3.5 px-4 py-2 text-left focus-visible:outline-none ${
    action.description ? 'min-h-[3.75rem]' : 'min-h-[3.25rem]'
  }`;
  const content = (
    <>
      <span className="text-text-secondary flex shrink-0">
        <action.icon className="size-5" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[0.9375rem] font-semibold">{action.label}</span>
        {action.description ? (
          <span className="text-text-secondary text-[0.8125rem]">{action.description}</span>
        ) : null}
      </span>
    </>
  );

  if (action.href) {
    return (
      <Link href={action.href} onClick={onRun} className={className}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onRun} className={className}>
      {content}
    </button>
  );
}
