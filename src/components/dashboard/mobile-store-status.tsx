'use client';

import Link from 'next/link';
import { useState, type ReactElement } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, ChevronDown, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  StoreStatusControl,
  type StoreStatusChoice,
} from '@/features/stores/components/store-status-control';
import type { EffectiveStoreAvailabilityState } from '@/features/stores/availability';
import { cn } from '@/lib/utils';

export interface DashboardStoreStatus {
  storeId: string;
  status: 'OPEN' | 'CLOSED' | 'PAUSED';
  configurationVersion: number;
  state: EffectiveStoreAvailabilityState;
  reason: string;
  canChange: boolean;
  /** Mostra o atalho para mudar os horários. */
  canEditHours?: boolean;
  schedulingEnabled?: boolean;
}

export const STATE_PRESENTATION: Record<
  EffectiveStoreAvailabilityState,
  { label: string; pill: string; dot: string }
> = {
  OPEN: {
    label: 'Aberta',
    pill: 'border-success/30 bg-success-light text-success',
    dot: 'bg-success',
  },
  CLOSED_BY_SCHEDULE: {
    label: 'Fechada',
    pill: 'border-border bg-surface-secondary text-text-secondary',
    dot: 'bg-text-tertiary',
  },
  MANUALLY_CLOSED: {
    label: 'Fechada',
    pill: 'border-error/30 bg-error-light text-error',
    dot: 'bg-error',
  },
  PAUSED: {
    label: 'Pausada',
    pill: 'border-warning/40 bg-warning-light text-warning',
    dot: 'bg-warning',
  },
  TENANT_SUSPENDED: {
    label: 'Suspensa',
    pill: 'border-error/30 bg-error-light text-error',
    dot: 'bg-error',
  },
  ON_HOLD: {
    label: 'Pausada',
    pill: 'border-error/30 bg-error-light text-error',
    dot: 'bg-error',
  },
  STORE_INACTIVE: {
    label: 'Inativa',
    pill: 'border-error/30 bg-error-light text-error',
    dot: 'bg-error',
  },
  NOT_READY: {
    label: 'Incompleta',
    pill: 'border-warning/40 bg-warning-light text-warning',
    dot: 'bg-warning',
  },
};

/**
 * Selo de status da loja no cabeçalho do celular: mostra se a loja recebe
 * pedidos agora e, com um toque, abre, pausa ou fecha.
 */
export function MobileStoreStatus({
  storeStatus,
  share,
  trigger,
  initialChoice,
}: {
  storeStatus: DashboardStoreStatus;
  share?: { storeName: string; storeUrl: string };
  trigger?: ReactElement;
  initialChoice?: StoreStatusChoice;
}) {
  const [open, setOpen] = useState(false);
  const presentation = STATE_PRESENTATION[storeStatus.state];

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        {trigger ?? (
          <button
            type="button"
            aria-label={`Status da loja: ${presentation.label}. Gerenciar funcionamento`}
            className={cn(
              'dashboard-status-pill focus-visible:ring-brand-500 inline-flex shrink-0 items-center gap-1.5 rounded-full border font-semibold focus-visible:ring-2 focus-visible:outline-none',
              presentation.pill,
            )}
          >
            <span className={cn('h-2 w-2 rounded-full', presentation.dot)} aria-hidden="true" />
            {presentation.label}
            <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
          </button>
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-backdrop bg-tinta/50 fixed inset-0 z-40" />
        <Dialog.Content
          className="panel-motion panel-motion-sheet bg-surface fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl p-4 shadow-lg focus:outline-none sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-xl"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          <div className="flex min-h-11 items-start justify-between gap-3">
            <div className="min-w-0">
              <Dialog.Title className="text-text-primary text-lg font-bold">
                Status da loja
              </Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-0.5 text-sm">
                {storeStatus.reason}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Fechar status da loja">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="border-border mt-4 border-t pt-4">
            {storeStatus.state === 'ON_HOLD' ? (
              <p className="text-text-secondary text-sm">
                A loja está pausada. Os pedidos já recebidos podem ser terminados. O proprietário vê
                em Início como voltar a receber pedidos.
              </p>
            ) : storeStatus.canChange ? (
              <StoreStatusControl
                storeId={storeStatus.storeId}
                status={storeStatus.status}
                expectedConfigurationVersion={storeStatus.configurationVersion}
                initialChoice={initialChoice}
                share={share}
                onChanged={() => setOpen(false)}
              />
            ) : (
              <p className="text-text-secondary text-sm">
                Somente o proprietário pode abrir, pausar ou fechar a loja.
              </p>
            )}
          </div>
          {storeStatus.canEditHours ? (
            <Button asChild variant="ghost" className="mt-2 min-h-11 w-full">
              <Link
                href={`/dashboard/stores/${storeStatus.storeId}/hours`}
                onClick={() => setOpen(false)}
              >
                Mudar horários <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
