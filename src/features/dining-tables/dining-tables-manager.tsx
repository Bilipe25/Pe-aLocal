'use client';

import Link from 'next/link';
import { Download, Eye, Pencil, Plus, Printer, RefreshCw, ToggleLeft } from 'lucide-react';
import { useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  downloadBlob,
  downloadQrPng as downloadPng,
  qrSvg,
  safeFilename as qrFilename,
} from '@/lib/qr/qr-download';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  createDiningTablesBatchAction,
  renameDiningTableAction,
  rotateDiningTableTokenAction,
  setDiningTableActiveAction,
} from '@/features/dining-tables/actions';

interface DiningTableItem {
  id: string;
  label: string;
  sortOrder: number;
  publicToken: string;
  isActive: boolean;
  version: number;
}

export function DiningTablesManager({
  storeId,
  storeName,
  enabled,
  canManage,
  initialTables,
  siteOrigin,
  acceptsPayment,
}: {
  storeId: string;
  storeName: string;
  enabled: boolean;
  canManage: boolean;
  initialTables: DiningTableItem[];
  siteOrigin: string;
  /** Sem forma de pagamento na mesa o cliente não consegue enviar o pedido. */
  acceptsPayment: boolean;
}) {
  const [tables, setTables] = useState(initialTables);
  const [prefix, setPrefix] = useState('Mesa');
  const [start, setStart] = useState(() =>
    Math.min(
      9999,
      1 + Math.max(0, ...initialTables.map((t) => Number(/^Mesa (\d+)$/i.exec(t.label)?.[1] ?? 0))),
    ),
  );
  const [creating, setCreating] = useState(!initialTables.length);
  const [count, setCount] = useState(12);
  const duplicate = tables.find((t) => {
    const number = Number(t.label.slice(prefix.trim().length + 1));
    return (
      number >= start &&
      number < start + count &&
      t.label.toLowerCase() === prefix.trim().toLowerCase() + ' ' + String(number).padStart(2, '0')
    );
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [printTarget, setPrintTarget] = useState<string | 'ALL' | null>(null);
  const [rotationReceipt, setRotationReceipt] = useState<{ tableId: string; at: Date } | null>(
    null,
  );
  const [isPending, startTransition] = useTransition();
  const printableTables = useMemo(() => tables.filter((table) => table.isActive), [tables]);

  function print(target: string | 'ALL') {
    setPrintTarget(target);
    window.setTimeout(() => {
      window.print();
      setPrintTarget(null);
    }, 50);
  }

  async function createBatch() {
    const result = await createDiningTablesBatchAction(storeId, { prefix, start, count });
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    setTables((current) => [...current, ...result.data.tables]);
    setStart(Math.min(9999, start + count));
    setCreating(false);
    toast.success(`${result.data.tables.length} mesas criadas.`);
    return true;
  }

  function rename(table: DiningTableItem) {
    startTransition(async () => {
      const result = await renameDiningTableAction(storeId, {
        tableId: table.id,
        expectedVersion: table.version,
        label: editingLabel,
      });
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      setTables((current) =>
        current.map((item) => (item.id === table.id ? { ...item, ...result.data.table } : item)),
      );
      setEditingId(null);
      toast.success('Mesa renomeada. Pedidos antigos mantêm o nome original.');
    });
  }

  async function toggle(table: DiningTableItem) {
    const result = await setDiningTableActiveAction(storeId, {
      tableId: table.id,
      expectedVersion: table.version,
      isActive: !table.isActive,
    });
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    setTables((current) =>
      current.map((item) => (item.id === table.id ? { ...item, ...result.data.table } : item)),
    );
    toast.success(table.isActive ? 'Mesa desativada.' : 'Mesa reativada.');
  }

  async function rotate(table: DiningTableItem) {
    const result = await rotateDiningTableTokenAction(storeId, {
      tableId: table.id,
      expectedVersion: table.version,
    });
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    setTables((current) =>
      current.map((item) => (item.id === table.id ? { ...item, ...result.data.table } : item)),
    );
    setRotationReceipt({ tableId: table.id, at: new Date() });
    toast.success('QR Code rotacionado. O anterior deixou de funcionar.');
    return true;
  }

  if (!enabled) {
    return (
      <section className="border-border bg-surface max-w-3xl rounded-xl border p-5" role="status">
        <h2 className="text-text-primary text-lg font-bold">Salão não está no plano da loja</h2>
        <p className="text-text-secondary mt-2 text-sm">
          Mesas, pedidos pelo QR Code e pedidos de mesa no PDV não fazem parte do plano atual. Para
          liberar, fale com o suporte PedidoLocal.{' '}
          <Link href="/dashboard/plan" className="text-brand-700 font-medium underline">
            Ver o plano da loja
          </Link>
        </p>
      </section>
    );
  }

  const temporaryAddress = new URL(siteOrigin).hostname.endsWith('.workers.dev');

  return (
    <div
      className="dining-tables-admin max-w-6xl"
      data-print-target={printTarget ?? undefined}
      data-print-mode={printTarget === 'ALL' ? 'A4' : printTarget ? 'A6' : undefined}
    >
      {!acceptsPayment ? (
        <div
          className="bg-warning-light text-text-primary mb-4 rounded-xl p-4 text-sm print:hidden"
          role="status"
        >
          <strong className="block">Os clientes não conseguem pedir pela mesa</strong>
          Ative dinheiro, cartão na maquininha ou Pix online para liberar os pedidos pelo QR Code.{' '}
          <Link
            href={`/dashboard/stores/${storeId}/payments`}
            className="text-brand-700 font-medium underline"
          >
            Escolher formas de pagamento
          </Link>
        </div>
      ) : null}
      {temporaryAddress ? (
        <div
          className="bg-warning-light text-text-primary mb-4 rounded-xl p-4 text-sm print:hidden"
          role="status"
        >
          <strong className="block">Ainda não imprima os QR Codes</strong>
          Este endereço é provisório. Quando o site mudar para o endereço definitivo, os cartões
          impressos agora podem parar de funcionar.
        </div>
      ) : null}
      {canManage && (
        <div className="flex justify-end print:hidden">
          <Button
            type="button"
            variant="outline"
            aria-expanded={creating}
            onClick={() => setCreating(!creating)}
          >
            {creating ? 'Cancelar cadastro' : '+ Criar mesas'}
          </Button>
        </div>
      )}
      {canManage && creating ? (
        <section className="dining-tables-batch" aria-labelledby="dining-batch-title">
          <div>
            <h2 id="dining-batch-title">Criar mesas em lote</h2>
            <p className="min-h-10 sm:min-h-5">
              {duplicate ? (
                <span id="table-conflict" role="alert" className="text-error block">
                  {duplicate.label} já existe. Altere o início ou o prefixo.
                </span>
              ) : (
                'Escolha a sequência e revise antes de criar.'
              )}
            </p>
          </div>
          <div className="dining-tables-batch-fields">
            <label>
              Prefixo
              <input
                value={prefix}
                onChange={(event) => setPrefix(event.target.value)}
                maxLength={40}
              />
            </label>
            <label>
              Primeiro número
              <input
                type="number"
                min={1}
                max={9999}
                aria-invalid={!!duplicate}
                aria-describedby={duplicate ? 'table-conflict' : undefined}
                value={start}
                onChange={(event) => setStart(Number(event.target.value))}
              />
            </label>
            <label>
              Quantidade
              <input
                type="number"
                min={1}
                max={100}
                value={count}
                onChange={(event) => setCount(Number(event.target.value))}
              />
            </label>
            <ConfirmDialog
              trigger={
                <Button type="button" disabled={isPending || !!duplicate}>
                  <Plus aria-hidden="true" /> Criar {count} mesas
                </Button>
              }
              title={`Criar ${count} mesas?`}
              description={`Serão criadas ${prefix} ${String(start).padStart(2, '0')} até ${prefix} ${String(start + count - 1).padStart(2, '0')}. Revise a sequência antes de confirmar.`}
              confirmLabel={`Criar ${count} mesas`}
              pendingLabel="Criando mesas…"
              onConfirm={createBatch}
            />
          </div>
        </section>
      ) : null}

      <header className="dining-tables-list-header">
        <div>
          <h2>Mesas cadastradas</h2>
          <p>
            {tables.length} no total · {printableTables.length} ativas
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={!printableTables.length}
          onClick={() => print('ALL')}
        >
          <Printer aria-hidden="true" /> Imprimir ativos
        </Button>
      </header>

      {tables.length === 0 ? (
        <div className="dining-tables-empty">
          <p>Nenhuma mesa cadastrada.</p>
          {canManage && (
            <span>
              {creating
                ? 'Escolha a numeração acima para criar as mesas.'
                : 'Selecione “Criar mesas” para começar.'}
            </span>
          )}
        </div>
      ) : (
        <ul className="dining-tables-list">
          {tables.map((table) => {
            const url = `${siteOrigin}/q/${encodeURIComponent(table.publicToken)}`;
            const svg = qrSvg(url);
            return (
              <li
                key={table.id}
                data-table-id={table.id}
                data-active={table.isActive}
                data-print-selected={printTarget === 'ALL' || printTarget === table.id}
              >
                <div className="dining-table-row">
                  <div className="dining-table-identity">
                    <strong>{table.label}</strong>
                    <span>{table.isActive ? 'QR ativo' : 'Desativada'}</span>
                  </div>
                  <div className="dining-table-actions">
                    <details>
                      <summary>
                        <Eye aria-hidden="true" /> Ver QR
                      </summary>
                      <div className="dining-table-qr-panel">
                        <div
                          className="dining-table-qr"
                          dangerouslySetInnerHTML={{ __html: svg }}
                        />
                        <p>{url}</p>
                        <div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              downloadBlob(
                                svg,
                                'image/svg+xml',
                                `${qrFilename(table.label, 'mesa')}.svg`,
                              )
                            }
                          >
                            <Download aria-hidden="true" /> SVG
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              void downloadPng(svg, `${qrFilename(table.label, 'mesa')}.png`)
                            }
                          >
                            <Download aria-hidden="true" /> PNG
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => print(table.id)}
                          >
                            <Printer aria-hidden="true" /> Cartão A6
                          </Button>
                        </div>
                      </div>
                    </details>
                    {canManage ? (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditingId(table.id);
                            setEditingLabel(table.label);
                          }}
                        >
                          <Pencil aria-hidden="true" /> Renomear
                        </Button>
                        <details>
                          <summary className="cursor-pointer py-3 text-sm font-medium">
                            Mais ações
                          </summary>
                          <ConfirmDialog
                            trigger={
                              <Button type="button" variant="ghost" size="sm">
                                <ToggleLeft aria-hidden="true" />{' '}
                                {table.isActive ? 'Desativar' : 'Reativar'}
                              </Button>
                            }
                            title={`${table.isActive ? 'Desativar' : 'Reativar'} ${table.label}?`}
                            description={
                              table.isActive
                                ? 'O QR deixará de aceitar novos pedidos. Pedidos existentes continuam intactos.'
                                : 'O QR atual voltará a aceitar novos pedidos.'
                            }
                            confirmLabel={table.isActive ? 'Desativar mesa' : 'Reativar mesa'}
                            onConfirm={() => toggle(table)}
                          />
                          <ConfirmDialog
                            trigger={
                              <Button type="button" variant="ghost" size="sm">
                                <RefreshCw aria-hidden="true" /> Gerar novo QR
                              </Button>
                            }
                            title={`Gerar novo QR para ${table.label}?`}
                            description="O QR impresso anteriormente deixará de funcionar imediatamente. Será necessário imprimir o novo cartão."
                            confirmLabel="Gerar novo QR"
                            onConfirm={() => rotate(table)}
                            destructive
                          />
                        </details>
                      </>
                    ) : null}
                  </div>
                </div>
                {editingId === table.id ? (
                  <form
                    className="dining-table-rename"
                    onSubmit={(event) => {
                      event.preventDefault();
                      rename(table);
                    }}
                  >
                    <label htmlFor={`rename-${table.id}`}>Novo nome</label>
                    <input
                      id={`rename-${table.id}`}
                      value={editingLabel}
                      onChange={(event) => setEditingLabel(event.target.value)}
                      maxLength={80}
                      autoFocus
                    />
                    <Button type="submit" size="sm" disabled={isPending}>
                      {isPending ? 'Salvando…' : 'Salvar'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditingId(null)}
                    >
                      Cancelar
                    </Button>
                  </form>
                ) : null}
                {rotationReceipt?.tableId === table.id ? (
                  <div className="dining-table-rotation-receipt" role="status">
                    <div>
                      <strong>Novo QR ativo</strong>
                      <span>
                        Rotacionado às{' '}
                        {rotationReceipt.at.toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        . O anterior foi invalidado.
                      </span>
                    </div>
                    <Button type="button" size="sm" onClick={() => print(table.id)}>
                      <Printer aria-hidden="true" /> Imprimir e substituir cartão
                    </Button>
                  </div>
                ) : null}
                <article className="dining-table-print-card" aria-hidden="true">
                  <p>{storeName}</p>
                  <h3>{table.label}</h3>
                  <div dangerouslySetInnerHTML={{ __html: svg }} />
                  <strong>Escaneie para pedir</strong>
                  <span>Cardápio, pedido e acompanhamento no seu celular.</span>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
