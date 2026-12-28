'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { ArrowDown, ArrowUp, Loader2, Trash2, X } from 'lucide-react';
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/utils';

import {
  createPosShortcutAction as rawCreatePosShortcutAction,
  deactivatePosTerminalAction as rawDeactivatePosTerminalAction,
  deletePosShortcutAction as rawDeletePosShortcutAction,
  getPosManualDiscountReportAction as rawGetPosManualDiscountReportAction,
  reorderPosShortcutsAction as rawReorderPosShortcutsAction,
  savePosTerminalAction as rawSavePosTerminalAction,
} from '../actions';
import { withNetworkGuard } from '../pos-client-utils';
import type { PosManualDiscountReport, Workspace } from '../pos-types';

const createPosShortcutAction = withNetworkGuard(rawCreatePosShortcutAction);
const deactivatePosTerminalAction = withNetworkGuard(rawDeactivatePosTerminalAction);
const deletePosShortcutAction = withNetworkGuard(rawDeletePosShortcutAction);
const getPosManualDiscountReportAction = withNetworkGuard(rawGetPosManualDiscountReportAction);
const reorderPosShortcutsAction = withNetworkGuard(rawReorderPosShortcutsAction);
const savePosTerminalAction = withNetworkGuard(rawSavePosTerminalAction);

export const DISCOUNT_REASON_LABEL: Record<string, string> = {
  COURTESY: 'Cortesia',
  SERVICE_RECOVERY: 'Compensar um problema',
  NEGOTIATED: 'Negociado',
  OTHER: 'Outro',
};

/** Balcões, produtos rápidos e descontos dados: cada parte só para quem tem a permissão. */
export function PosSettingsDialog({
  data: initialData,
  operations,
  onOperationsChange,
  onError,
  open,
  onOpenChange,
}: {
  data: Workspace;
  operations: Workspace['operations'];
  onOperationsChange: Dispatch<SetStateAction<Workspace['operations']>>;
  onError: (message: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [discountReport, setDiscountReport] = useState<PosManualDiscountReport | null>(null);
  const [discountReportState, setDiscountReportState] = useState<'idle' | 'loading' | 'error'>(
    'idle',
  );
  const [newTerminalName, setNewTerminalName] = useState('');
  const [shortcutTarget, setShortcutTarget] = useState('');

  async function loadDiscountReport() {
    setDiscountReportState('loading');
    const result = await getPosManualDiscountReportAction();
    if (!result.success) {
      setDiscountReportState('error');
      return;
    }
    setDiscountReport(result.data);
    setDiscountReportState('idle');
  }

  // O relatório carrega ao abrir "Configurar PDV" (só para quem dá desconto).
  useEffect(() => {
    if (!open || !initialData.capabilities.canApplyManualDiscount) return;
    const timeout = window.setTimeout(() => void loadDiscountReport(), 0);
    return () => window.clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function createTerminal() {
    if (!newTerminalName.trim()) return;
    const result = await savePosTerminalAction({ name: newTerminalName });
    if (!result.success) {
      onError(result.error.message);
      return;
    }
    onOperationsChange((current) => ({
      ...current,
      terminals: [...current.terminals, result.data].sort((left, right) =>
        left.name.localeCompare(right.name, 'pt-BR'),
      ),
    }));
    setNewTerminalName('');
  }

  async function deactivateTerminal(id: string, expectedVersion: number) {
    const result = await deactivatePosTerminalAction({ id, expectedVersion });
    if (!result.success) {
      onError(result.error.message);
      return;
    }
    onOperationsChange((current) => ({
      ...current,
      terminals: current.terminals.map((terminal) =>
        terminal.id === id
          ? { ...terminal, isActive: false, version: result.data.version }
          : terminal,
      ),
    }));
  }

  async function createShortcut() {
    const [kind, id] = shortcutTarget.split(':');
    if (!id) return;
    const result = await createPosShortcutAction(
      kind === 'product' ? { productId: id } : { offerId: id },
    );
    if (!result.success) {
      onError(result.error.message);
      return;
    }
    onOperationsChange((current) => ({ ...current, shortcuts: result.data }));
    setShortcutTarget('');
  }

  async function removeShortcut(id: string) {
    const result = await deletePosShortcutAction({ id });
    if (!result.success) {
      onError(result.error.message);
      return;
    }
    onOperationsChange((current) => ({ ...current, shortcuts: result.data }));
  }

  async function moveShortcut(id: string, direction: -1 | 1) {
    const ids = operations.shortcuts.map((shortcut) => shortcut.id);
    const index = ids.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    const result = await reorderPosShortcutsAction({ shortcutIds: ids });
    if (!result.success) {
      onError(result.error.message);
      return;
    }
    onOperationsChange((current) => ({ ...current, shortcuts: result.data }));
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[rgb(20_18_15/0.55)]" />
        <Dialog.Content className="bg-surface fixed inset-x-3 top-1/2 z-50 max-h-[90dvh] -translate-y-1/2 overflow-y-auto rounded-2xl p-5 shadow-xl sm:inset-x-auto sm:left-1/2 sm:w-[42rem] sm:-translate-x-1/2">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-xl font-bold">Configurar o PDV</Dialog.Title>
              <Dialog.Description className="text-text-secondary mt-1 text-sm">
                O nome do balcão sai no pedido e no comprovante. Os produtos rápidos aparecem antes
                dos outros.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 shrink-0"
                aria-label="Fechar configurações do PDV"
              >
                <X />
              </Button>
            </Dialog.Close>
          </div>

          {initialData.capabilities.canManagePosTerminals ? (
            <section className="mt-6" aria-labelledby="terminals-settings-heading">
              <h2 id="terminals-settings-heading" className="font-bold">
                Balcões
              </h2>
              <div className="mt-2 flex gap-2">
                <Input
                  maxLength={80}
                  value={newTerminalName}
                  onChange={(event) => setNewTerminalName(event.target.value)}
                  placeholder="Ex.: Balcão 02"
                  aria-label="Nome do novo balcão"
                />
                <Button onClick={() => void createTerminal()}>Adicionar</Button>
              </div>
              <ul className="divide-border mt-3 divide-y">
                {operations.terminals.map((terminal) => (
                  <li
                    key={terminal.id}
                    className="flex min-h-12 items-center justify-between gap-3 py-2"
                  >
                    <span className="min-w-0">
                      <strong className="block truncate">{terminal.name}</strong>
                      <small className="text-text-secondary">
                        {terminal.isActive ? 'Ativo' : 'Inativo'}
                      </small>
                    </span>
                    {terminal.isActive ? (
                      <Button
                        variant="ghost"
                        onClick={() => void deactivateTerminal(terminal.id, terminal.version)}
                      >
                        Desativar
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {initialData.capabilities.canManagePosShortcuts ? (
            <section
              className="border-border mt-6 border-t pt-5"
              aria-labelledby="shortcuts-settings-heading"
            >
              <h2 id="shortcuts-settings-heading" className="font-bold">
                Produtos rápidos
              </h2>
              <div className="mt-2 flex gap-2">
                <select
                  className="border-border bg-surface focus-visible:ring-brand-500 h-11 min-w-0 flex-1 rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
                  value={shortcutTarget}
                  onChange={(event) => setShortcutTarget(event.target.value)}
                  aria-label="Produto ou oferta para fixar"
                >
                  <option value="">Selecione um produto ou oferta</option>
                  <optgroup label="Produtos">
                    {initialData.products.map((product) => (
                      <option key={product.id} value={`product:${product.id}`}>
                        {product.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Ofertas">
                    {initialData.offers
                      .filter((offer) => offer.kind === 'COMBO' || offer.kind === 'FLEXIBLE_COMBO')
                      .map((offer) => (
                        <option key={offer.id} value={`offer:${offer.id}`}>
                          {offer.name}
                        </option>
                      ))}
                  </optgroup>
                </select>
                <Button disabled={!shortcutTarget} onClick={() => void createShortcut()}>
                  Fixar
                </Button>
              </div>
              <ul className="divide-border mt-3 divide-y">
                {operations.shortcuts.map((shortcut, index) => (
                  <li key={shortcut.id} className="flex min-h-12 items-center gap-2 py-2">
                    <strong className="min-w-0 flex-1 truncate">
                      {shortcut.product?.name ?? shortcut.offer?.name}
                    </strong>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={index === 0}
                      aria-label="Mover para cima"
                      onClick={() => void moveShortcut(shortcut.id, -1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={index === operations.shortcuts.length - 1}
                      aria-label="Mover para baixo"
                      onClick={() => void moveShortcut(shortcut.id, 1)}
                    >
                      <ArrowDown />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remover produto rápido"
                      onClick={() => void removeShortcut(shortcut.id)}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {initialData.capabilities.canApplyManualDiscount ? (
            <section
              className="border-border mt-6 border-t pt-5"
              aria-labelledby="pos-discount-report"
            >
              <h3 id="pos-discount-report" className="font-bold">
                Descontos manuais nos últimos {discountReport?.days ?? 30} dias
              </h3>
              {discountReportState === 'loading' ? (
                <p className="text-text-secondary mt-2 flex items-center gap-2 text-sm">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Carregando…
                </p>
              ) : discountReportState === 'error' ? (
                <p className="text-error mt-2 text-sm font-semibold">
                  Não foi possível carregar o relatório.{' '}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => void loadDiscountReport()}
                  >
                    Tentar de novo
                  </button>
                </p>
              ) : discountReport && discountReport.count === 0 ? (
                <p className="text-text-secondary mt-2 text-sm">
                  Nenhum desconto manual no período.
                </p>
              ) : discountReport ? (
                <div className="mt-3 space-y-4 text-sm">
                  <p>
                    <strong className="font-mono">{formatCurrency(discountReport.amount)}</strong>{' '}
                    em {discountReport.count}{' '}
                    {discountReport.count === 1 ? 'desconto' : 'descontos'}.
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <h4 className="text-text-secondary text-xs font-semibold uppercase">
                        Por pessoa
                      </h4>
                      <ul className="mt-1 space-y-1">
                        {discountReport.byOperator.map((row) => (
                          <li key={row.userId} className="flex justify-between gap-2">
                            <span className="truncate">{row.name}</span>
                            <span className="font-mono whitespace-nowrap">
                              {row.count}× · {formatCurrency(row.amount)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h4 className="text-text-secondary text-xs font-semibold uppercase">
                        Por motivo
                      </h4>
                      <ul className="mt-1 space-y-1">
                        {discountReport.byReason.map((row) => (
                          <li key={row.reasonCode} className="flex justify-between gap-2">
                            <span>{DISCOUNT_REASON_LABEL[row.reasonCode] ?? row.reasonCode}</span>
                            <span className="font-mono whitespace-nowrap">
                              {row.count}× · {formatCurrency(row.amount)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div>
                    <h4 className="text-text-secondary text-xs font-semibold uppercase">
                      Últimos lançamentos
                    </h4>
                    <ul className="divide-border mt-1 divide-y">
                      {discountReport.recent.map((row) => (
                        <li key={row.id} className="flex items-start justify-between gap-3 py-2">
                          <span className="min-w-0">
                            <span className="block font-semibold">
                              {row.orderNumber ? `#${row.orderNumber}` : 'Pedido'} ·{' '}
                              {row.operatorName}
                              {row.orderCancelled ? (
                                <span className="text-error ml-1 text-xs">(cancelado)</span>
                              ) : null}
                            </span>
                            <span className="text-text-secondary block text-xs">
                              {DISCOUNT_REASON_LABEL[row.reasonCode] ?? row.reasonCode}
                              {row.reasonNote ? ` — ${row.reasonNote}` : ''} ·{' '}
                              {new Date(row.createdAt).toLocaleString('pt-BR', {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </span>
                          <span className="font-mono whitespace-nowrap">
                            -{formatCurrency(row.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
