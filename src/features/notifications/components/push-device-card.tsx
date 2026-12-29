'use client';

import {
  BellOff,
  BellRing,
  LoaderCircle,
  Share,
  SquarePlus,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useSyncExternalStore, type ReactNode } from 'react';

import { useStorePushSubscription } from '@/components/dashboard/store-push-subscription';
import { isIosSafariLike, isStandaloneDisplay } from '@/components/pwa/install-app-button';
import { Button } from '@/components/ui/button';
import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { cn } from '@/lib/utils';

type Device = 'ios-browser' | 'ios-app' | 'android' | 'computer';

function currentDevice(): Device {
  if (isIosSafariLike(navigator.userAgent, navigator.maxTouchPoints ?? 0)) {
    return isStandaloneDisplay() ? 'ios-app' : 'ios-browser';
  }
  return /Android/.test(navigator.userAgent) ? 'android' : 'computer';
}

const subscribeNever = () => () => undefined;

/** Nulo só enquanto a página monta. */
function useDevice() {
  return useSyncExternalStore<Device | null>(subscribeNever, currentDevice, () => null);
}

function Card({
  tone = 'off',
  icon: Icon,
  title,
  children,
  action,
}: {
  tone?: 'on' | 'off' | 'warning';
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section
      aria-label="Situação deste aparelho"
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl p-4 sm:p-5',
        tone === 'on' && 'bg-success-light text-success',
        tone === 'off' && 'bg-surface shadow-card text-text-primary',
        tone === 'warning' && 'bg-warning-light text-warning',
      )}
    >
      <Icon className="size-6 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-40">
        <h2 className="font-semibold">{title}</h2>
        {children ? <div className="mt-1 text-sm leading-snug">{children}</div> : null}
      </div>
      {action}
    </section>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="mt-2 list-decimal space-y-1.5 pl-5">{children}</ol>;
}

/** Mostra a situação real do aparelho e o passo para resolver. */
export function PushDeviceCard({ storeName }: { storeName: string }) {
  const push = useStorePushSubscription();
  const device = useDevice();
  const here = device === 'computer' ? 'neste computador' : 'neste celular';

  if (!push || push.state === 'blocked') {
    return (
      <Card icon={BellOff} title="Avisos no celular ainda não disponíveis">
        Enquanto isso, tudo continua chegando no sininho.
      </Card>
    );
  }
  // No iPhone o navegador não oferece o recurso até o painel ser instalado.
  if (device === 'ios-browser') {
    return (
      <Card tone="warning" icon={TriangleAlert} title="Falta instalar o painel neste iPhone">
        <p>No iPhone, os avisos só chegam com o {MERCHANT_BRAND_NAME} na tela de início.</p>
        <Steps>
          <li>
            Toque em <Share className="inline size-4 align-text-bottom" aria-hidden="true" />{' '}
            <strong>Compartilhar</strong>.
          </li>
          <li>
            Escolha <SquarePlus className="inline size-4 align-text-bottom" aria-hidden="true" />{' '}
            <strong>Adicionar à Tela de Início</strong>.
          </li>
          <li>Abra pelo ícone, volte a esta tela e toque em Ativar.</li>
        </Steps>
      </Card>
    );
  }
  if (!device || !push.checked) {
    return (
      <Card icon={LoaderCircle} title="Verificando este aparelho…">
        <span className="sr-only" role="status">
          Verificando
        </span>
      </Card>
    );
  }
  if (push.state === 'unsupported') {
    return (
      <Card tone="warning" icon={TriangleAlert} title="Este navegador não recebe avisos">
        {device === 'ios-app'
          ? 'Atualize o iPhone para a versão mais nova do iOS e abra o painel de novo.'
          : 'Abra o painel no Chrome, no Edge ou no Firefox atualizado e volte a esta tela.'}
      </Card>
    );
  }
  if (push.state === 'permission-denied') {
    return (
      <Card tone="warning" icon={TriangleAlert} title="Avisos bloqueados neste navegador">
        {device === 'ios-app' ? (
          <Steps>
            <li>Abra os Ajustes do iPhone e toque em Notificações.</li>
            <li>Escolha {MERCHANT_BRAND_NAME} e ligue Permitir Notificações.</li>
            <li>Volte a esta tela.</li>
          </Steps>
        ) : (
          <Steps>
            <li>Toque no ícone ao lado do endereço do site.</li>
            <li>Abra Permissões e libere Notificações.</li>
            <li>Volte a esta tela.</li>
          </Steps>
        )}
      </Card>
    );
  }

  const { state, message } = push;
  const busy = state === 'subscribing' || state === 'disabling' || state === 'testing';
  const spinner = busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null;
  const status = message ? (
    <p role="status" className="mt-1">
      {message}
    </p>
  ) : null;

  if (state === 'enabled' || state === 'testing' || state === 'disabling') {
    return (
      <Card
        tone="on"
        icon={BellRing}
        title={`Ativados ${here}`}
        action={
          <div className="flex gap-2">
            <Button
              type="button"
              variant="ghost"
              className="h-11"
              disabled={busy}
              onClick={() => void push.disable()}
            >
              Desligar
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={busy}
              onClick={() => void push.test()}
            >
              {state === 'testing' ? spinner : null}
              Testar
            </Button>
          </div>
        }
      >
        <p>Loja: {storeName}</p>
        {status}
      </Card>
    );
  }
  return (
    <Card
      icon={BellOff}
      title={`Desligados ${here}`}
      action={
        <Button type="button" className="h-11" disabled={busy} onClick={() => void push.enable()}>
          {spinner}
          Ativar
        </Button>
      }
    >
      <p className="text-text-secondary">
        Ative para saber de um pedido novo mesmo com o painel fechado. O navegador vai pedir a sua
        permissão.
      </p>
      {status}
    </Card>
  );
}
