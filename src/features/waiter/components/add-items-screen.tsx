'use client';

import { useQuery } from '@tanstack/react-query';
import { MessageSquarePlus, NotebookPen, Plus, Search, Send, Trash2, Utensils } from 'lucide-react';
import Image from 'next/image';
import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { selectedOptionIdsCharge } from '@/domain/catalog/option-pricing';
import { applySelectedPizzaSize } from '@/domain/catalog/pizza-sizes';
import { tableTitle } from '@/domain/waiter-table';
import { ProductDialog } from '@/features/pos/components/product-dialog';
import { describeCartLine, type PosCartLine } from '@/features/pos/pos-cart';
import { cn, formatCurrency } from '@/lib/utils';
import type { WaiterMenuDto, WaiterProduct } from '@/types/waiter';

import { callWaiter } from '../client';
import {
  draftFor,
  linesCount,
  linesTotal,
  queueDraft,
  reviewQueued,
  saveDraft,
  type DraftLine,
} from '../device-orders';
import { useDeviceOrders, useOnline, useWaiter, waiterKeys } from '../waiter-context';
import { BottomBar, Notice, ScreenHeader, Stepper } from './ui';

const TOP = 'TOP';
const MAX_QUANTITY = 99;

function normalize(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim();
}

const isSoldOut = (product: WaiterProduct) => product.isSoldOut || !product.isAvailable;

/** O item ainda pode ser pedido do jeito que foi montado? */
function lineAvailable(line: DraftLine, products: readonly WaiterProduct[]) {
  const product = products.find((item) => item.id === line.productId);
  if (!product || isSoldOut(product)) return false;
  const options = new Set(
    product.optionGroups.flatMap((group) =>
      group.options.filter((option) => !option.outToday).map((option) => option.id),
    ),
  );
  return line.optionIds.every((id) => options.has(id));
}

/** Adicionais da linha que acabaram e a linha sem eles; nulo se só dá para refazer ou tirar. */
function withoutOutToday(line: DraftLine, products: readonly WaiterProduct[]) {
  const product = products.find((item) => item.id === line.productId);
  if (!product || isSoldOut(product)) return null;
  const all = product.optionGroups.flatMap((group) => group.options);
  const out = all.filter((option) => option.outToday && line.optionIds.includes(option.id));
  const optionIds = line.optionIds.filter((id) => !out.some((option) => option.id === id));
  const groups = applySelectedPizzaSize(product.optionGroups, optionIds);
  const fits = groups.every(
    (group) =>
      group.options.filter((option) => optionIds.includes(option.id)).length >= group.minSelections,
  );
  if (!out.length || !fits || !optionIds.every((id) => all.some((option) => option.id === id))) {
    return null;
  }
  const next = {
    ...line,
    optionIds,
    displayPrice: product.basePrice + selectedOptionIdsCharge(groups, optionIds),
  };
  return {
    names: out.map((option) => option.name),
    line: { ...next, details: describeCartLine(toCartLine(next), products, []).details },
  };
}

const toCartLine = (line: DraftLine): PosCartLine => ({
  kind: 'PRODUCT',
  lineId: line.lineId,
  productId: line.productId,
  quantity: line.quantity,
  notes: line.notes,
  optionIds: line.optionIds,
  label: line.label,
  displayPrice: line.displayPrice,
});

export function AddItemsScreen({
  sessionId,
  tableLabel,
  onBack,
}: {
  sessionId: string;
  tableLabel: string;
  onBack: () => void;
}) {
  const { storeId, device, flush } = useWaiter();
  const online = useOnline();
  const draft = draftFor(useDeviceOrders(), sessionId);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ product: WaiterProduct; line: DraftLine | null } | null>(
    null,
  );
  const [editingNotes, setEditingNotes] = useState(false);
  const [sending, setSending] = useState(false);
  const term = useDeferredValue(normalize(search));

  const menu = useQuery({
    queryKey: waiterKeys.menu(storeId),
    queryFn: async ({ signal }) => {
      const result = await callWaiter(storeId, 'menu', undefined, signal);
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
    // O item pode acabar enquanto o pedido é montado.
    staleTime: 15_000,
    refetchInterval: 30_000,
    gcTime: Infinity,
    retry: 1,
  });

  const products = menu.data?.products ?? [];
  const setLines = (change: (lines: DraftLine[]) => DraftLine[]) =>
    saveDraft(device, sessionId, (current) => ({ ...current, lines: change(current.lines) }));

  function addPlain(product: WaiterProduct) {
    setLines((lines) => [
      ...lines,
      {
        lineId: crypto.randomUUID(),
        productId: product.id,
        quantity: 1,
        notes: '',
        optionIds: [],
        label: product.name,
        details: [],
        displayPrice: product.basePrice,
      },
    ]);
  }

  function setQuantity(lineId: string, quantity: number) {
    setLines((lines) =>
      quantity < 1
        ? lines.filter((line) => line.lineId !== lineId)
        : lines.map((line) => (line.lineId === lineId ? { ...line, quantity } : line)),
    );
  }

  function saveLine(line: PosCartLine) {
    if (line.kind === 'COMBO') return;
    const next: DraftLine = {
      lineId: line.lineId,
      productId: line.productId,
      quantity: line.quantity,
      notes: line.notes.trim(),
      optionIds: line.optionIds,
      label: line.label,
      displayPrice: line.displayPrice,
      details: describeCartLine(line, products, []).details,
    };
    setLines((lines) =>
      lines.some((item) => item.lineId === next.lineId)
        ? lines.map((item) => (item.lineId === next.lineId ? next : item))
        : [...lines, next],
    );
  }

  const unavailable = menu.data ? draft.lines.filter((line) => !lineAvailable(line, products)) : [];

  // Só o adicional acabou: o item pode seguir sem ele, se o garçom confirmar com a mesa.
  const fixes = new Map(
    unavailable.flatMap((line) => {
      const fix = withoutOutToday(line, products);
      return fix ? [[line.lineId, fix] as const] : [];
    }),
  );
  const outNames = [...new Set([...fixes.values()].flatMap((fix) => fix.names))];
  const blocked = unavailable.filter((line) => !fixes.has(line.lineId));

  async function send() {
    const id = queueDraft(device, { sessionId, tableLabel });
    if (!id) return;
    setSending(true);
    await flush();
    setSending(false);
    const queued = device.read().queue.find((order) => order.id === id);
    if (queued?.status === 'FAILED') {
      // Continua nesta tela com os itens de volta, para corrigir.
      reviewQueued(device, id);
      toast.error(queued.message ?? 'A cozinha não recebeu o pedido.');
      void menu.refetch();
      return;
    }
    if (queued) {
      toast.warning('Sem conexão. Os itens ficaram guardados e vão sozinhos quando voltar.');
    }
    onBack();
  }

  const count = linesCount(draft.lines);
  return (
    <>
      <ScreenHeader title="Adicionar itens" subtitle={tableTitle(tableLabel)} onBack={onBack} />
      <div className="mx-auto w-full max-w-3xl flex-1 space-y-3 px-4 pb-6">
        <label className="border-border-strong bg-surface focus-within:ring-brand-600 flex h-14 items-center gap-3 rounded-2xl border px-4 focus-within:ring-2">
          <Search className="text-text-secondary size-5 shrink-0" aria-hidden="true" />
          <span className="sr-only">Buscar produto</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar produto"
            className="text-text-primary placeholder:text-text-muted h-full min-w-0 flex-1 bg-transparent text-base outline-none"
          />
        </label>

        {menu.data ? (
          <Menu
            menu={menu.data}
            term={term}
            category={category}
            lines={draft.lines}
            onCategory={(id) => {
              setCategory(id);
              setSearch('');
            }}
            onAdd={(product) =>
              product.optionGroups.length ? setDialog({ product, line: null }) : addPlain(product)
            }
            onEdit={(product, line) => setDialog({ product, line })}
            onQuantity={setQuantity}
          />
        ) : menu.isError ? (
          <Notice
            action={
              <Button variant="outline" className="h-12" onClick={() => void menu.refetch()}>
                Tentar de novo
              </Button>
            }
          >
            {menu.error.message}
          </Notice>
        ) : (
          <div role="status" aria-label="Carregando o cardápio" className="space-y-2">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="bg-surface-tertiary h-20 animate-pulse rounded-2xl" />
            ))}
          </div>
        )}

        {editingNotes || draft.notes ? (
          <label className="text-text-primary block text-sm font-semibold">
            Observação para a cozinha
            <Textarea
              // Aberto por um toque no botão: o foco vai para onde a pessoa vai escrever.
              autoFocus={editingNotes}
              className="mt-1.5 text-base"
              maxLength={500}
              value={draft.notes}
              placeholder="Ex.: mandar tudo junto"
              onChange={(event) =>
                saveDraft(device, sessionId, (current) => ({
                  ...current,
                  notes: event.target.value,
                }))
              }
              onBlur={() => setEditingNotes(false)}
            />
          </label>
        ) : (
          <button
            type="button"
            onClick={() => setEditingNotes(true)}
            className="border-border bg-surface text-text-secondary focus-visible:ring-brand-600 flex h-14 w-full items-center gap-3 rounded-2xl border px-4 text-left font-semibold focus-visible:ring-2 focus-visible:outline-none"
          >
            <MessageSquarePlus className="size-5 shrink-0" aria-hidden="true" />
            Observação para a cozinha
          </button>
        )}
      </div>

      <BottomBar>
        {fixes.size ? (
          <div className="mb-2">
            <Notice
              tone="error"
              action={
                <span className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    className="h-12"
                    onClick={() =>
                      setLines((lines) => lines.map((line) => fixes.get(line.lineId)?.line ?? line))
                    }
                  >
                    Seguir sem {outNames.length === 1 ? outNames[0] : 'eles'}
                  </Button>
                  <Button
                    variant="outline"
                    className="h-12"
                    onClick={() =>
                      setLines((lines) => lines.filter((line) => !fixes.has(line.lineId)))
                    }
                  >
                    Tirar do pedido
                  </Button>
                </span>
              }
            >
              <strong>Acabou hoje:</strong> {outNames.join(', ')} (
              {[
                ...new Set(
                  unavailable.filter((line) => fixes.has(line.lineId)).map((line) => line.label),
                ),
              ].join(', ')}
              )
            </Notice>
          </div>
        ) : null}
        {blocked.length ? (
          <div className="mb-2">
            <Notice
              tone="error"
              action={
                <Button
                  variant="outline"
                  className="h-12"
                  onClick={() =>
                    setLines((lines) =>
                      lines.filter((line) => !blocked.some((item) => item.lineId === line.lineId)),
                    )
                  }
                >
                  Tirar do pedido
                </Button>
              }
            >
              <strong>Acabou:</strong> {[...new Set(blocked.map((line) => line.label))].join(', ')}
            </Notice>
          </div>
        ) : null}
        <Button
          className="h-14 w-full justify-between px-5 text-base"
          disabled={!count || sending || unavailable.length > 0}
          onClick={() => void send()}
        >
          <span className="flex items-center gap-2">
            <Send aria-hidden="true" />
            {sending ? 'Enviando…' : 'Enviar para a cozinha'}
          </span>
          <span>{formatCurrency(linesTotal(draft.lines))}</span>
        </Button>
        <p className="text-text-secondary mt-2 text-center text-sm" role="status">
          {!count
            ? 'Toque no + para começar'
            : `${count === 1 ? '1 item novo · ainda não enviado' : `${count} itens novos · ainda não enviados`}${online ? '' : ' · sem conexão'}`}
        </p>
      </BottomBar>

      {dialog ? (
        <ProductDialog
          key={dialog.line?.lineId ?? dialog.product.id}
          // O cardápio pode mudar com a janela aberta.
          product={products.find((item) => item.id === dialog.product.id) ?? dialog.product}
          initialLine={dialog.line ? toCartLine(dialog.line) : null}
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          onAdd={saveLine}
        />
      ) : null}
    </>
  );
}

function Menu({
  menu,
  term,
  category,
  lines,
  onCategory,
  onAdd,
  onEdit,
  onQuantity,
}: {
  menu: WaiterMenuDto;
  term: string;
  category: string | null;
  lines: DraftLine[];
  onCategory: (id: string) => void;
  onAdd: (product: WaiterProduct) => void;
  onEdit: (product: WaiterProduct, line: DraftLine) => void;
  onQuantity: (lineId: string, quantity: number) => void;
}) {
  // Produto escondido do cardápio só aparece se já estava no pedido.
  const products = menu.products.filter(
    (product) => product.isAvailable || lines.some((line) => line.productId === product.id),
  );
  const top = menu.topProductIds.flatMap(
    (id) => products.find((product) => product.id === id) ?? [],
  );
  const categories = [
    ...(top.length ? [{ id: TOP, name: 'Mais pedidos' }] : []),
    ...menu.categories.filter((item) => products.some((product) => product.categoryId === item.id)),
  ];
  const current = categories.find((item) => item.id === category)?.id ?? categories[0]?.id;
  const visible = term
    ? products.filter((product) => normalize(product.name).includes(term))
    : current === TOP
      ? top
      : products.filter((product) => product.categoryId === current);

  return (
    <>
      <div
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
        role="group"
        aria-label="Categorias"
      >
        {categories.map((item) => {
          const active = !term && item.id === current;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => onCategory(item.id)}
              className={cn(
                'border-border-strong bg-surface text-text-primary focus-visible:ring-brand-600 h-12 shrink-0 rounded-full border px-4 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none',
                active && 'bg-tinta border-tinta! text-white',
              )}
            >
              {item.name}
            </button>
          );
        })}
      </div>
      {visible.length ? (
        <ul className="bg-surface border-border divide-border divide-y rounded-2xl border">
          {visible.map((product) => (
            <ProductRow
              key={product.id}
              product={product}
              lines={lines.filter((line) => line.productId === product.id)}
              onAdd={() => onAdd(product)}
              onEdit={(line) => onEdit(product, line)}
              onQuantity={onQuantity}
            />
          ))}
        </ul>
      ) : (
        <p className="bg-surface text-text-secondary rounded-2xl p-6 text-center text-sm">
          {term ? 'Nenhum produto com esse nome.' : 'Nenhum produto disponível.'}
        </p>
      )}
    </>
  );
}

function ProductRow({
  product,
  lines,
  onAdd,
  onEdit,
  onQuantity,
}: {
  product: WaiterProduct;
  lines: DraftLine[];
  onAdd: () => void;
  onEdit: (line: DraftLine) => void;
  onQuantity: (lineId: string, quantity: number) => void;
}) {
  const soldOut = isSoldOut(product);
  // Sem opções e com uma linha só, o contador fica na própria linha do produto.
  const simple = product.optionGroups.length === 0 && lines.length === 1 ? lines[0]! : null;
  return (
    <li className="p-3">
      <div className="flex items-center gap-3">
        <span
          className={cn(
            'bg-surface-tertiary text-text-muted flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl',
            soldOut && 'opacity-50',
          )}
        >
          {product.imageUrl ? (
            <Image
              unoptimized
              src={product.imageUrl}
              alt=""
              width={48}
              height={48}
              className="size-full object-cover"
            />
          ) : (
            <Utensils className="size-5" aria-hidden="true" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              'block leading-tight font-semibold wrap-anywhere',
              soldOut ? 'text-text-muted' : 'text-text-primary',
            )}
          >
            {product.name}
          </span>
          <span className={cn('text-sm', soldOut ? 'text-text-muted' : 'text-text-secondary')}>
            {formatCurrency(product.basePrice)}
          </span>
        </span>
        {soldOut ? (
          <span className="bg-surface-tertiary text-text-secondary shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold">
            Esgotado
          </span>
        ) : simple ? (
          <Stepper
            value={simple.quantity}
            max={MAX_QUANTITY}
            label={product.name}
            onChange={(quantity) => onQuantity(simple.lineId, quantity)}
          />
        ) : (
          <button
            type="button"
            onClick={onAdd}
            aria-label={`Adicionar ${product.name}`}
            className="bg-brand-600 hover:bg-brand-700 focus-visible:ring-brand-600 flex size-12 shrink-0 items-center justify-center rounded-full text-white focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <Plus className="size-6" aria-hidden="true" />
          </button>
        )}
      </div>
      {simple ? (
        product.allowNotes ? (
          <NoteStrip note={simple.notes} name={product.name} onEdit={() => onEdit(simple)} />
        ) : null
      ) : (
        lines.map((line) => (
          <div
            key={line.lineId}
            className="bg-mostarda-light text-text-primary mt-2 flex min-h-12 items-center gap-2 rounded-xl pl-3"
          >
            <span className="min-w-0 flex-1 py-1.5 text-sm wrap-anywhere">
              <strong>{line.quantity}×</strong>{' '}
              {[...line.details, line.notes].filter(Boolean).join(', ') || product.name}
            </span>
            <button
              type="button"
              onClick={() => onEdit(line)}
              className="focus-visible:ring-brand-600 h-12 shrink-0 rounded-xl px-2 text-sm font-bold focus-visible:ring-2 focus-visible:outline-none"
            >
              Mudar
            </button>
            <button
              type="button"
              aria-label={`Tirar ${product.name}`}
              onClick={() => onQuantity(line.lineId, 0)}
              className="focus-visible:ring-brand-600 flex size-12 shrink-0 items-center justify-center rounded-xl focus-visible:ring-2 focus-visible:outline-none"
            >
              <Trash2 className="size-5" aria-hidden="true" />
            </button>
          </div>
        ))
      )}
    </li>
  );
}

function NoteStrip({ note, name, onEdit }: { note: string; name: string; onEdit: () => void }) {
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={note ? `Mudar a observação de ${name}: ${note}` : `Observação de ${name}`}
      className={cn(
        'focus-visible:ring-brand-600 mt-2 flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none',
        note ? 'bg-mostarda-light text-text-primary' : 'text-text-secondary',
      )}
    >
      <NotebookPen className="size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 wrap-anywhere">{note || 'Observação do item'}</span>
      {note ? 'Mudar' : null}
    </button>
  );
}
