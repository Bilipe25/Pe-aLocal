'use client';

import * as Dialog from '@radix-ui/react-dialog';
import {
  ChevronRight,
  EllipsisVertical,
  Eraser,
  History,
  Keyboard,
  Layers,
  PauseCircle,
  ReceiptText,
  Settings,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import type { Workspace } from '../pos-types';

interface MenuItem {
  label: string;
  icon: LucideIcon;
  count?: number;
  countLabel?: string;
  disabled?: boolean;
  className?: string;
  href?: string;
  onSelect?: () => void;
}

const ROW =
  'text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-600 disabled:text-text-muted flex min-h-13 w-full items-center gap-3 px-4 text-left font-medium focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset disabled:cursor-not-allowed';

/** Menu de três pontos: no celular sobe de baixo, nas telas maiores abre no canto. */
export function PosMenu({
  capabilities,
  canHold,
  canClear,
  draftCount,
  openTableCount,
  terminals,
  terminalId,
  onTerminalChange,
  onHold,
  onOpenDrafts,
  onOpenRecents,
  onOpenCash,
  onOpenSettings,
  onOpenShortcuts,
  onClear,
}: {
  capabilities: Workspace['capabilities'];
  canHold: boolean;
  canClear: boolean;
  draftCount: number;
  openTableCount: number;
  /** Balcões em uso. Sem nenhum, a escolha não aparece. */
  terminals: Array<{ id: string; name: string }>;
  terminalId: string;
  onTerminalChange: (id: string) => void;
  onHold: () => void;
  onOpenDrafts: () => void;
  onOpenRecents: () => void;
  onOpenCash: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const items: MenuItem[] = [
    { label: 'Guardar este pedido', icon: PauseCircle, disabled: !canHold, onSelect: onHold },
    {
      label: 'Pedidos guardados',
      icon: Layers,
      count: draftCount,
      countLabel: 'guardados',
      onSelect: onOpenDrafts,
    },
    ...(capabilities.canViewRecentOrders
      ? [{ label: 'Últimos pedidos', icon: History, onSelect: onOpenRecents }]
      : []),
    ...(capabilities.canUseDiningRoom
      ? [
          {
            label: 'Contas das mesas',
            icon: ReceiptText,
            count: openTableCount,
            countLabel: 'abertas',
            href: '/dashboard/dining-room?filtro=contas',
          },
        ]
      : []),
    ...(capabilities.canRegisterCashMovement
      ? [{ label: 'Tirar ou colocar dinheiro', icon: Wallet, onSelect: onOpenCash }]
      : []),
    ...(capabilities.canManagePosShortcuts || capabilities.canManagePosTerminals
      ? [{ label: 'Configurar o PDV', icon: Settings, onSelect: onOpenSettings }]
      : []),
    // Teclado só faz sentido no computador.
    {
      label: 'Atalhos de teclado',
      icon: Keyboard,
      className: 'hidden xl:flex',
      onSelect: onOpenShortcuts,
    },
  ];

  function choose(action?: () => void) {
    setOpen(false);
    action?.();
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Menu do PDV">
          <EllipsisVertical className="size-5!" aria-hidden="true" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(20_18_15/0.45)]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="bg-surface shadow-overlay fixed inset-x-0 bottom-0 z-50 max-h-[90dvh] overflow-y-auto rounded-t-2xl pb-[max(1rem,env(safe-area-inset-bottom))] focus:outline-none md:inset-x-auto md:top-16 md:right-3 md:bottom-auto md:max-h-[calc(100dvh-5rem)] md:w-80 md:rounded-2xl"
        >
          <div className="flex items-center justify-between py-2 pr-2 pl-4">
            <Dialog.Title className="text-text-primary text-lg font-bold">Menu do PDV</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" className="size-11" aria-label="Fechar o menu">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          {terminals.length > 0 ? (
            <label className="text-text-secondary block px-4 pb-3 text-sm font-semibold">
              Balcão deste aparelho
              <select
                className="border-border-strong bg-surface text-text-primary focus-visible:ring-brand-600 mt-1 h-11 w-full rounded-lg border px-3 text-base focus-visible:ring-2 focus-visible:outline-none"
                value={terminalId}
                onChange={(event) => onTerminalChange(event.target.value)}
              >
                {terminals.map((terminal) => (
                  <option key={terminal.id} value={terminal.id}>
                    {terminal.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <ul className="divide-border border-border divide-y border-t">
            {items.map(({ icon: Icon, ...item }) => {
              const content = (
                <>
                  <Icon className="size-5 shrink-0" aria-hidden="true" />
                  <span className="flex-1">{item.label}</span>
                  {item.count ? (
                    <span className="bg-garrafa-900 grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-bold text-white tabular-nums">
                      {item.count}
                      <span className="sr-only"> {item.countLabel}</span>
                    </span>
                  ) : (
                    <ChevronRight className="text-text-muted size-4" aria-hidden="true" />
                  )}
                </>
              );
              return (
                <li key={item.label} className={item.className}>
                  {item.href ? (
                    <Link href={item.href} className={ROW} onClick={() => setOpen(false)}>
                      {content}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className={ROW}
                      disabled={item.disabled}
                      onClick={() => choose(item.onSelect)}
                    >
                      {content}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="border-border border-t px-4 pt-3">
            <Button
              variant="outline"
              className={cn('min-h-12 w-full text-base', canClear && 'text-error')}
              disabled={!canClear}
              onClick={() => choose(onClear)}
            >
              <Eraser aria-hidden="true" /> Limpar pedido
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
