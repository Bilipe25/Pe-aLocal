'use client';

import { Copy, Monitor, Printer } from 'lucide-react';
import Link from 'next/link';
import { useState, useSyncExternalStore, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import type { PrintSettingsDTO } from '@/types/order-printing';

import { savePrintSettingsAction, setPrintStationAction } from './actions';
import { rememberPaperWidth } from './paper';
import { readPrintStation, rememberPrintStation, subscribePrintStation } from './print-station';
import { printThermal } from './thermal-print';

const COPY_OPTIONS = [
  { value: 'BOTH', label: 'Cozinha e entregador' },
  { value: 'KITCHEN', label: 'Só cozinha' },
  { value: 'COURIER', label: 'Só entregador' },
] as const;
const PAPER_OPTIONS = [
  { value: '80', label: '80 mm' },
  { value: '58', label: '58 mm' },
] as const;

const cardClass = 'border-border bg-surface rounded-xl border p-4 sm:p-6';

function RadioGroup<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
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
      <p className="ticket-number">TESTE</p>
      <hr />
      <p className="ticket-large">2× Item de exemplo</p>
      <p className="ticket-option">+ Adicional</p>
      <p className="ticket-note">OBS.: se você lê isto inteiro, está certo.</p>
      <hr />
    </section>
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
  const [autoPrintEnabled, setAutoPrintEnabled] = useState(
    autoPrintIncluded && initialSettings.autoPrintEnabled,
  );
  const [copies, setCopies] = useState(initialSettings.copies);
  const [paperWidth, setPaperWidth] = useState(initialSettings.paperWidth);
  const [stationName, setStationName] = useState('');
  const [pending, startTransition] = useTransition();
  const localStationId = useSyncExternalStore(
    subscribePrintStation,
    () => readPrintStation(storeId),
    () => null,
  );
  const { station } = settings;
  const isThisComputer = station !== null && station.id === localStationId;
  const shortcut = `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir="%LOCALAPPDATA%\\PedidoLocalImpressao" --kiosk-printing ${panelUrl}`;

  function save() {
    startTransition(async () => {
      const result = await savePrintSettingsAction(storeId, {
        autoPrintEnabled,
        copies,
        paperWidth,
      });
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      setSettings(result.data);
      rememberPaperWidth(paperWidth);
      toast.success('Impressão atualizada!');
    });
  }

  function chooseThisComputer() {
    startTransition(async () => {
      const stationId = crypto.randomUUID();
      const result = await setPrintStationAction(storeId, { stationId, name: stationName });
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      setSettings(result.data);
      if (rememberPrintStation(storeId, stationId)) {
        toast.success('Este computador agora imprime as comandas.');
      } else {
        toast.error('Este navegador não guarda dados. Use uma janela normal, não anônima.');
      }
    });
  }

  function printTest() {
    printThermal([<TestSheet key="test" />], paperWidth, 'Teste de impressão').catch(() =>
      toast.error('Não foi possível imprimir o teste.'),
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <section className={cardClass} aria-label="Preferências de impressão">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="auto-print" className="font-semibold">
              Imprimir sozinho quando a loja aceitar o pedido
            </Label>
            <p className="text-text-secondary mt-1 text-sm">
              Pedido agendado sai 1 hora antes do horário. O botão Imprimir de cada pedido funciona
              sempre, mesmo com isto desligado.
            </p>
          </div>
          <Switch
            id="auto-print"
            checked={autoPrintEnabled}
            disabled={!autoPrintIncluded || pending}
            onCheckedChange={setAutoPrintEnabled}
          />
        </div>
        {!autoPrintIncluded ? (
          <p className="bg-info-light text-text-primary mt-3 rounded-lg p-3 text-sm">
            A impressão automática está nos planos Profissional e Completo.{' '}
            <Link href="/dashboard/plan" className="text-brand-700 font-semibold underline">
              Ver planos
            </Link>
          </p>
        ) : null}
        <div className="mt-4 space-y-3">
          <RadioGroup
            legend="O que imprimir sozinho"
            name="copies"
            options={COPY_OPTIONS}
            value={copies}
            onChange={setCopies}
          />
          <p className="text-text-secondary text-sm">
            A via do entregador só sai em pedidos de entrega.
          </p>
          <RadioGroup
            legend="Largura do papel"
            name="paper"
            options={PAPER_OPTIONS}
            value={paperWidth}
            onChange={setPaperWidth}
          />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" onClick={save} disabled={pending}>
            Salvar
          </Button>
          <Button type="button" variant="outline" onClick={printTest}>
            <Printer aria-hidden="true" /> Imprimir teste
          </Button>
        </div>
      </section>

      {autoPrintIncluded ? (
        <section className={cardClass} aria-labelledby="print-station-title">
          <h2 id="print-station-title" className="flex items-center gap-2 text-lg font-semibold">
            <Monitor className="size-5" aria-hidden="true" /> Computador que imprime
          </h2>
          <p className="text-text-secondary mt-1 text-sm">
            Só um computador imprime sozinho, para a comanda não sair repetida. Deixe o painel
            aberto nele.
          </p>
          <p className="mt-3 text-sm" role="status">
            {station ? (
              <>
                <strong>{station.name}</strong>
                {isThisComputer ? ' (este computador)' : ''} ·{' '}
                {station.online ? 'funcionando' : 'sem sinal agora'}
              </>
            ) : (
              'Nenhum computador escolhido. Sem isso, nada sai sozinho.'
            )}
          </p>
          {!isThisComputer ? (
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                chooseThisComputer();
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
              <Button type="submit" variant="outline" disabled={pending}>
                Usar este computador
              </Button>
            </form>
          ) : null}
        </section>
      ) : null}

      {autoPrintIncluded ? (
        <section className={cardClass} aria-labelledby="print-silent-title">
          <h2 id="print-silent-title" className="text-lg font-semibold">
            Para sair direto, sem a janela de impressão
          </h2>
          <ol className="text-text-secondary mt-2 list-decimal space-y-2 pl-5 text-sm">
            <li>No Windows, deixe a impressora de comandas como impressora padrão.</li>
            <li>
              Na área de trabalho, clique com o botão direito, escolha Novo, Atalho, e cole o texto
              abaixo.
            </li>
            <li>
              Abra o painel por esse atalho e entre com a sua conta. Depois volte a esta página, por
              ele, e toque em “Usar este computador”.
            </li>
          </ol>
          <code className="bg-surface-secondary mt-3 block rounded-lg p-3 text-xs break-all">
            {shortcut}
          </code>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() =>
              navigator.clipboard.writeText(shortcut).then(
                () => toast.success('Texto do atalho copiado.'),
                () => toast.error('Não foi possível copiar. Selecione o texto e copie.'),
              )
            }
          >
            <Copy aria-hidden="true" /> Copiar
          </Button>
        </section>
      ) : null}
    </div>
  );
}
