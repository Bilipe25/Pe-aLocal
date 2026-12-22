'use client';

import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Download, Share, SquarePlus, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type InstallMode = 'hidden' | 'prompt' | 'ios';

export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return (
    iosStandalone ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches)
  );
}

export function isIosSafariLike(userAgent: string, maxTouchPoints: number): boolean {
  // iPadOS se apresenta como Mac; o toque denuncia o tablet.
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/**
 * Oferece instalar o app da página atual (Painel, Cozinha ou Admin). No Chrome
 * usa o prompt nativo; no iPhone mostra o passo a passo do Safari. Some quando
 * o app já está instalado e aberto.
 */
export function InstallAppButton({
  appName,
  appearance = 'light',
  compact = false,
  className,
}: {
  appName: string;
  appearance?: 'light' | 'dark';
  compact?: boolean;
  className?: string;
}) {
  const [mode, setMode] = useState<InstallMode>('hidden');
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (isStandaloneDisplay()) return;

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
      setMode('prompt');
    };
    const onInstalled = () => {
      setPromptEvent(null);
      setMode('hidden');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    const iosTimer = window.setTimeout(() => {
      if (isIosSafariLike(navigator.userAgent, navigator.maxTouchPoints ?? 0)) {
        setMode((current) => (current === 'hidden' ? 'ios' : current));
      }
    }, 0);

    return () => {
      window.clearTimeout(iosTimer);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (mode === 'hidden') return null;

  const label = compact ? 'Instalar app' : `Instalar app ${appName}`;
  const triggerClass = cn(
    appearance === 'dark' &&
      'border-white/15 bg-white/5 text-white hover:bg-white/10 hover:text-white',
    className,
  );

  if (mode === 'prompt') {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={triggerClass}
        onClick={async () => {
          if (!promptEvent) return;
          await promptEvent.prompt();
          await promptEvent.userChoice.catch(() => null);
          // O mesmo evento não pode ser reutilizado: o navegador avisa de novo se puder.
          setPromptEvent(null);
          setMode('hidden');
        }}
      >
        <Download aria-hidden="true" /> <span>{label}</span>
      </Button>
    );
  }

  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button type="button" variant="outline" size="sm" className={triggerClass}>
          <Download aria-hidden="true" /> <span>{label}</span>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="order-details-overlay fixed inset-0 z-50" />
        <Dialog.Content
          className="bg-surface fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-md rounded-t-2xl p-5 shadow-lg focus:outline-none sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-2xl"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-text-primary text-lg font-bold">
                Instalar o app {appName}
              </Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-1 text-sm">
                No iPhone e no iPad, a instalação é feita pelo Safari.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Fechar instruções de instalação">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <ol className="text-text-primary mt-4 space-y-3 text-sm">
            <li className="flex items-center gap-3">
              <span className="bg-surface-secondary flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <Share className="h-5 w-5" aria-hidden="true" />
              </span>
              <span>
                Toque em <strong>Compartilhar</strong> na barra do Safari.
              </span>
            </li>
            <li className="flex items-center gap-3">
              <span className="bg-surface-secondary flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                <SquarePlus className="h-5 w-5" aria-hidden="true" />
              </span>
              <span>
                Escolha <strong>Adicionar à Tela de Início</strong> e confirme.
              </span>
            </li>
          </ol>
          <p className="text-text-secondary mt-4 text-xs">
            Abra o app pelo ícone {appName} na tela inicial. As notificações de pedidos no iPhone só
            funcionam pelo app instalado.
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
