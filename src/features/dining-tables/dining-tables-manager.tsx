'use client';

import Link from 'next/link';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  Eye,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  ToggleLeft,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { Button } from '@/components/ui/button';
import { DINING_TABLE_BATCH_LIMIT } from '@/domain/dining-tables';
import {
  DiningTablePrint,
  type DiningTableCardStore,
} from '@/features/dining-tables/dining-table-print';
import {
  downloadBlob,
  downloadQrPng as downloadPng,
  labeledQrSvg,
  qrSvg,
  safeFilename as qrFilename,
} from '@/lib/qr/qr-download';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  createDiningTablesBatchAction,
  deleteDiningTableAction,
  renameDiningTableAction,
  reorderDiningTablesAction,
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
  /** Só mesa que nunca teve pedido pode ser excluída. */
  canDelete: boolean;
}

const tableCollator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

export function DiningTablesManager({
  storeId,
  cardStore,
  enabled,
  canManage,
  initialTables,
  siteOrigin,
  acceptsPayment,
}: {
  storeId: string;
  cardStore: DiningTableCardStore;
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
  const invalidBatch =
    !Number.isInteger(count) || count < 1 || count > DINING_TABLE_BATCH_LIMIT
      ? `Crie de 1 a ${DINING_TABLE_BATCH_LIMIT} mesas por vez.`
      : !Number.isInteger(start) || start < 1 || start > 9999
        ? 'O primeiro número deve ficar entre 1 e 9999.'
        : !prefix.trim()
          ? 'Informe o prefixo, por exemplo “Mesa”.'
          : null;
  const batchLabel = `Criar ${count} ${count === 1 ? 'mesa' : 'mesas'}`;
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
  const [receipt, setReceipt] = useState<{
    tableId: string;
    kind: 'ROTATED' | 'RENAMED';
    at: Date;
  } | null>(null);
  /** Ordem ainda não salva; nula fora do modo de organizar. */
  const [draftOrder, setDraftOrder] = useState<DiningTableItem[] | null>(null);
  const [isPending, startTransition] = useTransition();
  const printableTables = useMemo(() => tables.filter((table) => table.isActive), [tables]);

  function move(index: number, offset: -1 | 1) {
    setDraftOrder((current) => {
      if (!current) return current;
      const next = [...current];
      const [table] = next.splice(index, 1);
      next.splice(index + offset, 0, table!);
      return next;
    });
  }

  function saveOrder(order: DiningTableItem[]) {
    startTransition(async () => {
      const result = await reorderDiningTablesAction(storeId, {
        tableIds: order.map((table) => table.id),
      });
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      setTables(order.map((table, sortOrder) => ({ ...table, sortOrder })));
      setDraftOrder(null);
      toast.success('Ordem das mesas salva.');
    });
  }

  async function remove(table: DiningTableItem) {
    const result = await deleteDiningTableAction(storeId, {
      tableId: table.id,
      expectedVersion: table.version,
    });
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    setTables((current) => current.filter((item) => item.id !== table.id));
    toast.success(`${table.label} excluída.`);
    return true;
  }

  async function createBatch() {
    const result = await createDiningTablesBatchAction(storeId, { prefix, start, count });
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    setTables((current) => [
      ...current,
      ...result.data.tables.map((table) => ({ ...table, canDelete: true })),
    ]);
    setStart(Math.min(9999, start + count));
    setCreating(false);
    toast.success(
      result.data.tables.length === 1
        ? '1 mesa criada.'
        : `${result.data.tables.length} mesas criadas.`,
    );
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
      setReceipt({ tableId: table.id, kind: 'RENAMED', at: new Date() });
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
    setReceipt({ tableId: table.id, kind: 'ROTATED', at: new Date() });
    toast.success('QR Code rotacionado. O anterior deixou de funcionar.');
    return true;
  }

  if (!enabled) {
    return (
      <section className="border-border bg-surface max-w-3xl rounded-xl border p-5" role="status">
        <h2 className="text-text-primary text-lg font-bold">Salão não está no plano da loja</h2>
        <p className="text-text-secondary mt-2 text-sm">
          Mesas, pedidos pelo QR Code e pedidos de mesa no PDV não fazem parte do plano atual. Para
          liberar, fale com o suporte {MERCHANT_BRAND_NAME}.{' '}
          <Link href="/dashboard/plan" className="text-brand-700 font-medium underline">
            Ver o plano da loja
          </Link>
        </p>
      </section>
    );
  }

  const temporaryAddress = new URL(siteOrigin).hostname.endsWith('.workers.dev');

  return (
    <div className="dining-tables-admin max-w-6xl">
      {printTarget ? (
        <DiningTablePrint
          tables={
            printTarget === 'ALL'
              ? printableTables
              : tables.filter((table) => table.id === printTarget)
          }
          store={cardStore}
          siteOrigin={siteOrigin}
          format={printTarget === 'ALL' ? 'A4' : 'A6'}
          onDone={() => setPrintTarget(null)}
        />
      ) : null}
      {!acceptsPayment ? (
        <div
          className="bg-warning-light text-text-primary mb-4 rounded-xl p-4 text-sm"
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
          className="bg-warning-light text-text-primary mb-4 rounded-xl p-4 text-sm"
          role="status"
        >
          <strong className="block">Ainda não imprima os QR Codes</strong>
          Este endereço é provisório. Quando o site mudar para o endereço definitivo, as placas
          impressas agora podem parar de funcionar.
        </div>
      ) : null}
      {canManage && (
        <div className="flex justify-end">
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
              ) : invalidBatch ? (
                <span id="table-conflict" role="alert" className="text-error block">
                  {invalidBatch}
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
                max={DINING_TABLE_BATCH_LIMIT}
                aria-describedby={invalidBatch ? 'table-conflict' : undefined}
                value={count}
                onChange={(event) => setCount(Number(event.target.value))}
              />
            </label>
            <ConfirmDialog
              trigger={
                <Button type="button" disabled={isPending || !!duplicate || !!invalidBatch}>
                  <Plus aria-hidden="true" /> {batchLabel}
                </Button>
              }
              title={`${batchLabel}?`}
              description={`Serão criadas ${prefix} ${String(start).padStart(2, '0')} até ${prefix} ${String(start + count - 1).padStart(2, '0')}. Revise a sequência antes de confirmar.`}
              confirmLabel={batchLabel}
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
        <div className="flex flex-wrap justify-end gap-2">
          {canManage && tables.length > 1 && !draftOrder ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setEditingId(null);
                setDraftOrder(tables);
              }}
            >
              <ArrowUpDown aria-hidden="true" /> Organizar
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={!printableTables.length || !!draftOrder}
            onClick={() => setPrintTarget('ALL')}
          >
            <Printer aria-hidden="true" /> Imprimir ativos
          </Button>
        </div>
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
      ) : draftOrder ? (
        <section aria-label="Organizar mesas">
          <div className="flex flex-wrap items-center gap-2 pb-3">
            <Button type="button" disabled={isPending} onClick={() => saveOrder(draftOrder)}>
              {isPending ? 'Salvando…' : 'Salvar ordem'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() =>
                setDraftOrder(
                  draftOrder.toSorted((left, right) =>
                    tableCollator.compare(left.label, right.label),
                  ),
                )
              }
            >
              Ordenar por nome
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={isPending}
              onClick={() => setDraftOrder(null)}
            >
              Cancelar
            </Button>
          </div>
          <ol className="dining-tables-list">
            {draftOrder.map((table, index) => (
              <li key={table.id} className="flex items-center justify-between gap-4 px-4 py-2">
                <strong className="text-text-primary min-w-0 break-words">{table.label}</strong>
                <span className="flex shrink-0 gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Subir ${table.label}`}
                    disabled={isPending || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Descer ${table.label}`}
                    disabled={isPending || index === draftOrder.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown aria-hidden="true" />
                  </Button>
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <ul className="dining-tables-list">
          {tables.map((table) => {
            const url = `${siteOrigin}/q/${encodeURIComponent(table.publicToken)}`;
            return (
              <li key={table.id} data-table-id={table.id} data-active={table.isActive}>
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
                          dangerouslySetInnerHTML={{ __html: qrSvg(url, 4) }}
                        />
                        <p>{url}</p>
                        <div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              downloadBlob(
                                labeledQrSvg(url, table.label, cardStore.name),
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
                              void downloadPng(
                                labeledQrSvg(url, table.label, cardStore.name),
                                `${qrFilename(table.label, 'mesa')}.png`,
                              ).catch(() => toast.error('Não foi possível gerar o PNG.'))
                            }
                          >
                            <Download aria-hidden="true" /> PNG
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setPrintTarget(table.id)}
                          >
                            <Printer aria-hidden="true" /> Placa A6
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
                            description="O QR impresso anteriormente deixará de funcionar imediatamente. Será necessário imprimir a nova placa."
                            confirmLabel="Gerar novo QR"
                            onConfirm={() => rotate(table)}
                            destructive
                          />
                          {table.canDelete ? (
                            <ConfirmDialog
                              trigger={
                                <Button type="button" variant="ghost" size="sm">
                                  <Trash2 aria-hidden="true" /> Excluir
                                </Button>
                              }
                              title={`Excluir ${table.label}?`}
                              description="A mesa some da lista e o QR impresso deixa de funcionar. Não é possível desfazer."
                              confirmLabel="Excluir mesa"
                              onConfirm={() => remove(table)}
                              destructive
                            />
                          ) : null}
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
                {receipt?.tableId === table.id ? (
                  <div className="dining-table-rotation-receipt" role="status">
                    <div>
                      <strong>
                        {receipt.kind === 'ROTATED'
                          ? 'Novo QR ativo'
                          : 'A placa ficou desatualizada'}
                      </strong>
                      <span>
                        {receipt.kind === 'ROTATED'
                          ? `Trocado às ${receipt.at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. O anterior foi invalidado.`
                          : 'O QR impresso continua funcionando, mas a placa ainda mostra o nome antigo.'}
                      </span>
                    </div>
                    <Button type="button" size="sm" onClick={() => setPrintTarget(table.id)}>
                      <Printer aria-hidden="true" /> Imprimir e substituir placa
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
