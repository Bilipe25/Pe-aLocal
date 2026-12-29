'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { CircleCheck, Loader2, Search, TriangleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { optionNameKey } from '@/domain/catalog/option-stock';
import {
  listOptionStockAction,
  pauseOptionsTodayAction,
  resumeOptionsAction,
} from '@/features/catalog/option-stock-actions';
import { formatTransition } from '@/features/stores/availability';
import { formatCurrency } from '@/lib/utils';
import type { OptionStockListDto, OptionStockRowDto } from '@/types/option-stock';

/** Outra pessoa pode mudar a lista com a janela aberta. */
const REFRESH_MS = 20_000;
const CONNECTION_ERROR = 'Sem resposta do servidor. Confira a conexão e tente de novo.';

type Feedback =
  | { kind: 'paused'; name: string; optionIds: string[]; until: string }
  | { kind: 'resumed'; name: string }
  | { kind: 'error'; message: string };

function productsLabel(row: OptionStockRowDto) {
  return row.products.length === 1
    ? `em ${row.products[0]!.name}`
    : `em ${row.products.length} produtos`;
}

function priceLabel(row: OptionStockRowDto) {
  if (row.maxPrice === 0) return 'Grátis';
  return row.minPrice === row.maxPrice
    ? formatCurrency(row.minPrice)
    : `${formatCurrency(row.minPrice)} a ${formatCurrency(row.maxPrice)}`;
}

/**
 * "Acabou hoje": tira um adicional de todos os produtos até a loja abrir em
 * outro dia. O interruptor do cadastro continua sendo a pausa sem prazo.
 */
export function OptionStockSheet({
  storeId,
  open,
  onOpenChange,
  onChanged,
}: {
  storeId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Algo saiu ou voltou: quem abriu atualiza o que mostra. */
  onChanged?: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="panel-backdrop bg-tinta/50 fixed inset-0 z-40" />
        <Dialog.Content
          className="panel-motion panel-motion-sheet bg-surface text-text-primary fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[90dvh] w-full max-w-xl flex-col rounded-t-2xl shadow-lg focus:outline-none sm:top-1/2 sm:bottom-auto sm:h-[min(44rem,90dvh)] sm:-translate-y-1/2 sm:rounded-xl"
          // Abrir com o teclado do celular na frente esconderia a lista.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
        >
          <header className="flex items-start justify-between gap-3 p-4 pb-3">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-bold">Acabou hoje</Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-0.5 text-sm">
                Lista de adicionais. O que você desligar sai de todos os produtos e volta sozinho
                quando a loja abrir em outro dia.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Fechar Acabou hoje">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </header>
          <OptionStockPanel storeId={storeId} onChanged={onChanged} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function OptionStockPanel({ storeId, onChanged }: { storeId: string; onChanged?: () => void }) {
  const [list, setList] = useState<OptionStockListDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [confirming, setConfirming] = useState<{
    row: OptionStockRowDto;
    products: string[];
  } | null>(null);
  // Uma leitura antiga não pode passar por cima da mais nova.
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    const result = await listOptionStockAction({ storeId }).catch(() => null);
    if (request !== latest.current) return;
    if (result?.success) {
      setList(result.data);
      setLoadError(null);
    } else {
      setLoadError(result ? result.error.message : CONNECTION_ERROR);
    }
  }, [storeId]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, REFRESH_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      latest.current += 1;
    };
  }, [load]);

  async function pause(row: OptionStockRowDto, confirmed = false) {
    setBusyKey(row.key);
    setFeedback(null);
    const result = await pauseOptionsTodayAction({
      storeId,
      optionIds: row.optionIds,
      confirmed,
    }).catch(() => null);
    if (!result?.success) {
      await load();
      setFeedback({ kind: 'error', message: result ? result.error.message : CONNECTION_ERROR });
    } else if (result.data.status === 'NEEDS_CONFIRMATION') {
      setConfirming({ row, products: result.data.products });
      setBusyKey(null);
      return;
    } else {
      await load();
      setFeedback({
        kind: 'paused',
        name: result.data.name,
        optionIds: result.data.optionIds,
        until: result.data.until,
      });
      onChanged?.();
    }
    setConfirming(null);
    setBusyKey(null);
  }

  async function resume(name: string, optionIds: string[], reason: 'ARRIVED' | 'UNDO') {
    setBusyKey(optionNameKey(name));
    setFeedback(null);
    const result = await resumeOptionsAction({ storeId, optionIds, reason }).catch(() => null);
    // O aviso e a lista mudam juntos, para um não desmentir o outro.
    await load();
    if (result?.success) {
      setFeedback({ kind: 'resumed', name });
      onChanged?.();
    } else {
      setFeedback({ kind: 'error', message: result ? result.error.message : CONNECTION_ERROR });
    }
    setBusyKey(null);
  }

  if (confirming) {
    const { row, products } = confirming;
    return (
      <div className="flex min-h-0 flex-1 flex-col p-4 pt-0" role="alert">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <p className="flex items-start gap-2 font-semibold">
            <TriangleAlert className="text-warning mt-0.5 size-5 shrink-0" aria-hidden="true" />
            Sem {row.name},{' '}
            {products.length === 1
              ? 'este produto não pode ser montado'
              : `estes ${products.length} produtos não podem ser montados`}
          </p>
          <p className="text-text-secondary mt-1 text-sm">
            {products.length === 1
              ? 'Ele pede uma escolha obrigatória e fica sem opções suficientes. No cardápio, aparece como esgotado'
              : 'Eles pedem uma escolha obrigatória e ficam sem opções suficientes. No cardápio, aparecem como esgotados'}{' '}
            até {row.name} voltar.
          </p>
          <ul className="border-border divide-border mt-3 divide-y rounded-xl border">
            {products.map((name, index) => (
              <li key={`${name}-${index}`} className="px-3 py-2.5 text-sm font-medium">
                {name}
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <Button
            type="button"
            variant="outline"
            className="h-12"
            disabled={busyKey !== null}
            onClick={() => setConfirming(null)}
          >
            Voltar
          </Button>
          <Button
            type="button"
            className="h-12"
            disabled={busyKey !== null}
            onClick={() => void pause(row, true)}
          >
            {busyKey ? 'Salvando…' : 'Tirar mesmo assim'}
          </Button>
        </div>
      </div>
    );
  }

  const term = optionNameKey(query);
  const matches = (row: OptionStockRowDto) => row.key.includes(term);
  const out = list?.out.filter(matches) ?? [];
  const available = list?.available.filter(matches) ?? [];

  return (
    <>
      <div className="px-4 pb-3">
        <div className="relative">
          <Search
            className="text-text-muted absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar adicional"
            aria-label="Buscar adicional"
            className="h-12 pl-9 text-base"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {list === null ? (
          loadError ? (
            <div className="space-y-3 py-6 text-sm" role="alert">
              <p>{loadError}</p>
              <Button type="button" variant="outline" className="h-11" onClick={() => void load()}>
                Tentar de novo
              </Button>
            </div>
          ) : (
            <p className="text-text-secondary flex items-center gap-2 py-6 text-sm" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Carregando…
            </p>
          )
        ) : list.out.length + list.available.length === 0 ? (
          <p className="text-text-secondary py-6 text-sm">
            Nenhum adicional à venda. Cadastre adicionais em Produtos.
          </p>
        ) : out.length + available.length === 0 ? (
          <p className="text-text-secondary py-6 text-sm">Nenhum adicional com esse nome.</p>
        ) : (
          <>
            {out.length > 0 ? (
              <section aria-label="Em falta" className="mb-5">
                <h3 className="text-warning mb-1 text-sm font-semibold">Em falta</h3>
                <ul className="border-border divide-border bg-warning-light divide-y rounded-xl border">
                  {out.map((row) => (
                    <li key={row.key} className="flex items-center gap-3 px-3 py-2.5">
                      <RowText
                        row={row}
                        detail={
                          row.until
                            ? `Volta ${formatTransition(new Date(row.until), list.timeZone)}`
                            : null
                        }
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="bg-surface h-11 shrink-0"
                        disabled={busyKey !== null}
                        aria-label={`Já chegou ${row.name}`}
                        onClick={() => void resume(row.name, row.optionIds, 'ARRIVED')}
                      >
                        {busyKey === row.key ? (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        ) : null}
                        Já chegou
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {available.length > 0 ? (
              <section aria-label="Disponíveis">
                <h3 className="text-text-secondary mb-1 text-sm font-semibold">Disponíveis</h3>
                <ul className="divide-border divide-y">
                  {available.map((row) => (
                    <li key={row.key} className="flex items-center gap-3 py-2.5">
                      <RowText row={row} detail={priceLabel(row)} />
                      <Switch
                        checked={busyKey !== row.key}
                        disabled={busyKey !== null}
                        aria-label={`${row.name} disponível`}
                        onCheckedChange={() => void pause(row)}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <p className="text-text-secondary mt-4 text-xs">
              Tamanhos e sabores de pizza não entram aqui. O que está desligado no cadastro do
              produto também não aparece.
            </p>
          </>
        )}
      </div>

      <div role="status" aria-live="polite">
        {feedback ? (
          <div
            className="border-border flex flex-wrap items-center gap-x-3 gap-y-2 border-t p-4"
            style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
          >
            {feedback.kind === 'error' ? (
              <TriangleAlert className="text-error size-5 shrink-0" aria-hidden="true" />
            ) : (
              <CircleCheck className="text-success size-5 shrink-0" aria-hidden="true" />
            )}
            <p className="min-w-0 flex-1 basis-40 text-sm">
              {feedback.kind === 'error' ? (
                feedback.message
              ) : feedback.kind === 'resumed' ? (
                <strong>{feedback.name} voltou ao cardápio</strong>
              ) : (
                <>
                  <strong className="block">{feedback.name} saiu do cardápio</strong>
                  {list
                    ? `Volta ${formatTransition(new Date(feedback.until), list.timeZone)}`
                    : null}
                </>
              )}
            </p>
            {feedback.kind === 'paused' && feedback.optionIds.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                className="h-11"
                disabled={busyKey !== null}
                onClick={() => void resume(feedback.name, feedback.optionIds, 'UNDO')}
              >
                Desfazer
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

function RowText({ row, detail }: { row: OptionStockRowDto; detail: string | null }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-[15px] leading-5 font-semibold wrap-anywhere">{row.name}</span>
      <span className="text-text-secondary mt-0.5 block text-xs wrap-anywhere">
        {[detail, row.groups.join(', '), productsLabel(row)].filter(Boolean).join(' · ')}
      </span>
    </span>
  );
}
