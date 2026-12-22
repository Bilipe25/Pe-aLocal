'use client';

import { Check, Copy, Printer } from 'lucide-react';
import Link from 'next/link';
import { useState, useSyncExternalStore, useTransition, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import type { PrintSettingsDTO } from '@/types/order-printing';

import { savePrintSettingsAction, setPrintStationAction } from './actions';
import {
  DEFAULT_PRINT_FIT,
  MAX_PRINT_MARGIN,
  readPrintFit,
  rememberPaperWidth,
  rememberPrintFit,
} from './paper';
import { readPrintStation, rememberPrintStation, subscribePrintStation } from './print-station';
import { printThermal } from './thermal-print';

const COPY_OPTIONS = [
  { value: 'BOTH', label: 'Cozinha e entregador' },
  { value: 'KITCHEN', label: 'Só cozinha' },
  { value: 'COURIER', label: 'Só entregador' },
] as const;
const PAPER_OPTIONS = [
  { value: '80', label: '80 mm (mais larga)' },
  { value: '58', label: '58 mm (mais estreita)' },
] as const;

type Preferences = Pick<PrintSettingsDTO, 'autoPrintEnabled' | 'copies' | 'paperWidth'>;
/** Onde a pessoa está no passo do teste. */
type TestState = 'idle' | 'asking' | 'ok' | 'problem' | 'dialog' | 'nothing';

function Step({
  number,
  title,
  done,
  children,
}: {
  number: number;
  title: string;
  done?: boolean;
  children: ReactNode;
}) {
  const id = `print-step-${number}`;
  return (
    <section aria-labelledby={id} className="border-border bg-surface rounded-xl border p-4 sm:p-6">
      <h2 id={id} className="text-text-primary flex items-center gap-3 text-lg font-semibold">
        <span
          aria-hidden="true"
          className={`grid size-7 shrink-0 place-items-center rounded-full text-sm ${
            done ? 'bg-success text-white' : 'bg-surface-tertiary text-text-primary'
          }`}
        >
          {done ? <Check className="size-4" /> : number}
        </span>
        {title}
      </h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

function RadioGroup<T extends string>({
  legend,
  name,
  options,
  value,
  disabled,
  onChange,
}: {
  legend: string;
  name: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="text-text-primary mb-1 text-sm font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-x-5">
        {options.map((option) => (
          <label key={option.value} className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="accent-brand-600 size-4"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function TestSheet() {
  return (
    <section className="ticket">
      <p className="ticket-banner">TESTE</p>
      <p className="ticket-number">#123</p>
      <hr />
      <p className="ticket-large">2× Item de exemplo</p>
      <p className="ticket-option">+ Adicional</p>
      <p className="ticket-note">OBS.: sem cebola</p>
      <hr />
      <p className="ticket-center">As duas pontas da linha acima devem aparecer.</p>
    </section>
  );
}

/** Atalho do Chrome que imprime sem perguntar. Só aparece para quem precisa dele. */
function SilentPrintGuide({ panelUrl }: { panelUrl: string }) {
  const shortcut = `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir="%LOCALAPPDATA%\\PedidoLocalImpressao" --kiosk-printing ${panelUrl}`;
  return (
    <div className="space-y-2">
      <p className="text-text-primary text-sm font-semibold">
        Para sair direto, sem abrir a janela de impressão:
      </p>
      <ol className="text-text-secondary list-decimal space-y-1 pl-5 text-sm">
        <li>No Windows, deixe a impressora de comandas como impressora padrão.</li>
        <li>Na área de trabalho, clique com o botão direito em Novo, Atalho, e cole este texto.</li>
        <li>Abra o painel por esse atalho, entre com a sua conta e volte a esta página por ele.</li>
      </ol>
      <code className="bg-surface-secondary block rounded-lg p-3 text-xs break-all">
        {shortcut}
      </code>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          navigator.clipboard.writeText(shortcut).then(
            () => toast.success('Texto do atalho copiado.'),
            () => toast.error('Não foi possível copiar. Selecione o texto e copie.'),
          )
        }
      >
        <Copy aria-hidden="true" /> Copiar texto
      </Button>
    </div>
  );
}

export function PrintSettingsForm({
  storeId,
  initialSettings,
  autoPrintIncluded,
  panelUrl,
}: {
  storeId: string;
  initialSettings: PrintSettingsDTO;
  autoPrintIncluded: boolean;
  panelUrl: string;
}) {
  const [settings, setSettings] = useState(initialSettings);
  const [stationName, setStationName] = useState('');
  const [choosingOther, setChoosingOther] = useState(false);
  const [test, setTest] = useState<TestState>('idle');
  const [pending, startTransition] = useTransition();
  const localStationId = useSyncExternalStore(
    subscribePrintStation,
    () => readPrintStation(storeId),
    () => null,
  );
  const { station } = settings;
  const isThisComputer = station !== null && station.id === localStationId;
  const working = settings.autoPrintEnabled && Boolean(station?.online);

  async function savePreferences(change: Partial<Preferences>) {
    const { autoPrintEnabled, copies, paperWidth } = { ...settings, ...change };
    const result = await savePrintSettingsAction(storeId, {
      // Loja que perdeu o recurso ainda precisa conseguir trocar o papel.
      autoPrintEnabled: autoPrintIncluded && autoPrintEnabled,
      copies,
      paperWidth,
    });
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    setSettings(result.data);
    return true;
  }

  function change(preferences: Partial<Preferences>, message: string) {
    startTransition(async () => {
      if (!(await savePreferences(preferences))) return;
      if (preferences.paperWidth) {
        rememberPaperWidth(preferences.paperWidth);
        setTest('idle');
      }
      toast.success(message);
    });
  }

  function printTest() {
    // O papel escolhido na loja passa a valer também para este computador.
    rememberPaperWidth(settings.paperWidth);
    printThermal([<TestSheet key="test" />], settings.paperWidth, 'Teste de impressão')
      .then(() => setTest('asking'))
      .catch(() => toast.error('Não foi possível imprimir o teste.'));
  }

  function fixAndRetry(problem: 'cut' | 'small') {
    const fit = readPrintFit();
    if (problem === 'cut' && fit.margin >= MAX_PRINT_MARGIN) {
      toast.error('A margem já está no máximo.', {
        description: 'Confira se a largura do papel, no passo 1, é a da sua bobina.',
      });
      return;
    }
    rememberPrintFit(
      problem === 'cut' ? { ...fit, margin: fit.margin + 1 } : { ...fit, largeText: true },
    );
    printTest();
  }

  function printHere() {
    startTransition(async () => {
      const stationId = crypto.randomUUID();
      const result = await setPrintStationAction(storeId, { stationId, name: stationName });
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      setSettings(result.data);
      setChoosingOther(false);
      if (!rememberPrintStation(storeId, stationId)) {
        toast.error('Este navegador não guarda dados. Use uma janela normal, não anônima.');
        return;
      }
      if (await savePreferences({ autoPrintEnabled: true })) {
        toast.success('Pronto! As comandas vão sair neste computador.');
      }
    });
  }

  return (
    <div className="max-w-3xl space-y-4">
      <Step number={1} title="Qual é o papel?">
        <RadioGroup
          legend="Largura da bobina"
          name="paper"
          options={PAPER_OPTIONS}
          value={settings.paperWidth}
          disabled={pending}
          onChange={(paperWidth) => change({ paperWidth }, 'Papel atualizado.')}
        />
      </Step>

      <Step number={2} title="Faça um teste" done={test === 'ok'}>
        <Button type="button" variant="outline" onClick={printTest}>
          <Printer aria-hidden="true" /> {test === 'idle' ? 'Imprimir teste' : 'Imprimir de novo'}
        </Button>
        <div aria-live="polite" className="space-y-3">
          {test === 'asking' ? (
            <div>
              <p className="text-text-primary text-sm font-semibold">Saiu certo?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" onClick={() => setTest('ok')}>
                  Sim
                </Button>
                <Button type="button" variant="outline" onClick={() => setTest('problem')}>
                  Não
                </Button>
              </div>
            </div>
          ) : null}
          {test === 'ok' ? (
            <p className="text-success text-sm font-semibold">Impressora pronta.</p>
          ) : null}
          {test === 'problem' ? (
            <div>
              <p className="text-text-primary text-sm font-semibold">O que aconteceu?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => fixAndRetry('cut')}>
                  Cortou nos lados
                </Button>
                <Button type="button" variant="outline" onClick={() => fixAndRetry('small')}>
                  Letra pequena
                </Button>
                <Button type="button" variant="outline" onClick={() => setTest('dialog')}>
                  Abriu uma janela
                </Button>
                <Button type="button" variant="outline" onClick={() => setTest('nothing')}>
                  Não saiu ou saiu em branco
                </Button>
              </div>
            </div>
          ) : null}
          {test === 'dialog' ? <SilentPrintGuide panelUrl={panelUrl} /> : null}
          {test === 'nothing' ? (
            <ul className="text-text-secondary list-disc space-y-1 pl-5 text-sm">
              <li>A impressora está ligada, com papel e sem luz de erro?</li>
              <li>
                A bobina está com o lado certo para cima? Papel térmico só imprime de um lado.
              </li>
              <li>Ela é a impressora padrão do Windows neste computador?</li>
            </ul>
          ) : null}
          {test === 'problem' || test === 'asking' ? (
            <button
              type="button"
              className="text-text-secondary min-h-11 text-sm underline"
              onClick={() => {
                rememberPrintFit(DEFAULT_PRINT_FIT);
                toast.success('Letra e margem voltaram ao padrão.');
              }}
            >
              Voltar letra e margem ao padrão
            </button>
          ) : null}
        </div>
      </Step>

      <Step number={3} title="Imprimir sozinho" done={working}>
        {!autoPrintIncluded ? (
          <p className="text-text-secondary text-sm">
            A comanda sai sozinha nos planos Profissional e Completo. O botão Imprimir de cada
            pedido funciona em todos.{' '}
            <Link href="/dashboard/plan" className="text-brand-700 font-semibold underline">
              Ver planos
            </Link>
          </p>
        ) : (
          <>
            <p className="text-text-secondary text-sm">
              A comanda sai quando a loja aceita o pedido; se for agendado, 1 hora antes. Só um
              computador imprime, para nada sair repetido. Deixe o painel aberto nele.
            </p>
            {station ? (
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="auto-print" className="font-semibold">
                    Imprimir sozinho em “{station.name}”
                  </Label>
                  <p className="text-text-secondary text-sm" role="status">
                    {!settings.autoPrintEnabled
                      ? 'Desligado.'
                      : station.online
                        ? `Funcionando${isThisComputer ? ', é este computador' : ''}.`
                        : 'Sem sinal agora. Abra o painel nesse computador.'}
                  </p>
                </div>
                <Switch
                  id="auto-print"
                  checked={settings.autoPrintEnabled}
                  disabled={pending}
                  onCheckedChange={(autoPrintEnabled) =>
                    change(
                      { autoPrintEnabled },
                      autoPrintEnabled ? 'Impressão ligada.' : 'Impressão desligada.',
                    )
                  }
                />
              </div>
            ) : null}
            {station && !isThisComputer && !choosingOther ? (
              <Button type="button" variant="outline" onClick={() => setChoosingOther(true)}>
                Imprimir neste computador
              </Button>
            ) : null}
            {!station || choosingOther ? (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  printHere();
                }}
              >
                <div className="min-w-56 flex-1">
                  <Label htmlFor="station-name">Nome deste computador</Label>
                  <Input
                    id="station-name"
                    value={stationName}
                    onChange={(event) => setStationName(event.target.value)}
                    placeholder="Ex.: Caixa"
                    minLength={2}
                    maxLength={60}
                    required
                  />
                </div>
                <Button type="submit" disabled={pending}>
                  Ligar neste computador
                </Button>
              </form>
            ) : null}
            <RadioGroup
              legend="O que sai sozinho"
              name="copies"
              options={COPY_OPTIONS}
              value={settings.copies}
              disabled={pending}
              onChange={(copies) => change({ copies }, 'Vias atualizadas.')}
            />
            <p className="text-text-secondary text-sm">
              A via do entregador só sai em pedidos de entrega. Se um pedido já impresso for
              cancelado, sai um papel avisando.
            </p>
            {test !== 'dialog' ? (
              <details>
                <summary className="text-brand-700 min-h-11 cursor-pointer content-center text-sm font-semibold">
                  A janela de impressão abre a cada comanda?
                </summary>
                <SilentPrintGuide panelUrl={panelUrl} />
              </details>
            ) : null}
          </>
        )}
      </Step>
    </div>
  );
}
