'use client';

import { useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CirclePause, Clock, LockKeyhole, type LucideIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';

import { toggleStoreStatusAction } from '@/features/stores/actions';
import {
  StoreLiveCelebration,
  markStoreLiveCelebrated,
  wasStoreLiveCelebrated,
} from '@/features/stores/components/store-live-celebration';

export type StoreStatusChoice = 'OPEN' | 'CLOSED' | 'PAUSED';

const CHOICES: {
  value: StoreStatusChoice;
  icon: LucideIcon;
  label: string;
  help: string;
  /** O que o botão final faz. */
  action: string;
  effect: string;
  done: string;
}[] = [
  {
    value: 'OPEN',
    icon: Clock,
    label: 'Seguir o horário da loja',
    help: 'Abre e fecha sozinha',
    action: 'Seguir o horário da loja',
    effect: 'A loja recebe pedidos sempre que estiver dentro do horário.',
    done: 'A loja voltou a seguir o horário.',
  },
  {
    value: 'PAUSED',
    icon: CirclePause,
    label: 'Pausar pedidos',
    help: 'Não entram pedidos novos',
    action: 'Pausar pedidos',
    effect:
      'A pausa não termina sozinha: ela vale até você voltar aqui. Os pedidos já recebidos continuam no painel.',
    done: 'Pedidos pausados até você retomar.',
  },
  {
    value: 'CLOSED',
    icon: LockKeyhole,
    label: 'Manter fechada',
    help: 'Só abre quando você reabrir',
    action: 'Manter a loja fechada',
    effect:
      'A loja não abre no próximo horário, nem aceita agendamentos. Os pedidos já recebidos continuam no painel.',
    done: 'Loja fechada para novos pedidos.',
  },
];

/** Três escolhas, com a atual marcada. Nada muda antes do botão final. */
export function StoreStatusControl({
  storeId,
  status,
  expectedConfigurationVersion,
  initialChoice,
  share,
  onChanged,
}: {
  storeId: string;
  status: StoreStatusChoice;
  expectedConfigurationVersion: number;
  /** Escolha já selecionada quando a janela abre por um atalho. */
  initialChoice?: StoreStatusChoice;
  /** Link público: com ele, a primeira abertura da loja vira comemoração com link e QR. */
  share?: { storeName: string; storeUrl: string };
  onChanged?: () => void;
}) {
  const name = useId();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [current, setCurrent] = useState(status);
  const [choice, setChoice] = useState(initialChoice ?? status);
  const [configurationVersion, setConfigurationVersion] = useState(expectedConfigurationVersion);
  const [celebrating, setCelebrating] = useState(false);
  const selected = CHOICES.find((item) => item.value === choice)!;
  const unchanged = choice === current;

  function save() {
    startTransition(async () => {
      const result = await toggleStoreStatusAction(storeId, configurationVersion, choice).catch(
        () => null,
      );
      if (!result?.success) {
        toast.error(result?.error.message ?? 'Não foi possível salvar. Tente de novo.');
        return;
      }
      setCurrent(choice);
      setConfigurationVersion(result.data.configurationVersion);
      router.refresh();
      if (choice === 'OPEN' && share && !wasStoreLiveCelebrated(storeId)) {
        markStoreLiveCelebrated(storeId);
        setCelebrating(true);
        return;
      }
      toast.success(selected.done);
      onChanged?.();
    });
  }

  return (
    <>
      <form
        aria-busy={pending}
        onSubmit={(event) => {
          event.preventDefault();
          if (!unchanged && !pending) save();
        }}
      >
        <fieldset disabled={pending} className="space-y-2">
          <legend className="sr-only">Status da loja</legend>
          {CHOICES.map(({ value, icon: Icon, label, help }) => (
            <label key={value} className="store-status-choice">
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2">
                  <span className="font-semibold">{label}</span>
                  {value === current ? (
                    <span className="bg-success-light text-success rounded-full px-2 text-xs leading-5 font-semibold">
                      Atual
                    </span>
                  ) : null}
                </span>
                <span className="text-text-secondary block text-sm">{help}</span>
              </span>
              <input
                type="radio"
                name={name}
                value={value}
                checked={choice === value}
                onChange={() => setChoice(value)}
                className="accent-brand-700 size-5 shrink-0"
              />
            </label>
          ))}
        </fieldset>
        <p className="text-text-secondary mt-3 min-h-15 text-sm" aria-live="polite">
          {unchanged ? 'É assim que a loja está agora.' : selected.effect}
        </p>
        <Button
          type="submit"
          className="overview-primary mt-2 h-12 w-full"
          disabled={pending || unchanged}
        >
          {pending ? 'Salvando…' : unchanged ? 'Nada para mudar' : selected.action}
        </Button>
      </form>
      {share ? (
        <StoreLiveCelebration
          open={celebrating}
          onOpenChange={setCelebrating}
          storeName={share.storeName}
          storeUrl={share.storeUrl}
        />
      ) : null}
    </>
  );
}
