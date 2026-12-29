'use client';

import { Search, Star, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';

import { Button } from '@/components/ui/button';
import { cn, formatCurrency } from '@/lib/utils';

import type { PosCartLine } from '../pos-cart';
import type { Offer, Product, Workspace } from '../pos-types';

const TOP = 'mais-pedidos';
const COMBOS = 'combos';
const ALL = 'todos';

type Combo = Extract<Offer, { kind: 'COMBO' | 'FLEXIBLE_COMBO' }>;
type Card =
  { kind: 'product'; product: Product } | { kind: 'combo'; combo: Combo; unavailable: boolean };

const isCombo = (offer: Offer): offer is Combo =>
  offer.kind === 'COMBO' || offer.kind === 'FLEXIBLE_COMBO';

function normalizeSearch(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim();
}

/** Busca, categorias e produtos do PDV, nesta ordem. */
export function PosProductPicker({
  data,
  shortcuts,
  cart,
  searchRef,
  notice,
  onAddProduct,
  onOpenOffer,
}: {
  data: Pick<Workspace, 'products' | 'categories' | 'offers'>;
  shortcuts: Workspace['operations']['shortcuts'];
  cart: PosCartLine[];
  searchRef: RefObject<HTMLInputElement | null>;
  /** Aviso que precisa ficar à vista mesmo com a lista rolada. */
  notice?: ReactNode;
  onAddProduct: (product: Product) => void;
  onOpenOffer: (offer: Offer) => void;
}) {
  const [search, setSearch] = useState('');
  const [chosenTab, setChosenTab] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const term = normalizeSearch(search);

  const combos = useMemo(() => data.offers.filter(isCombo), [data.offers]);
  // "Mais pedidos" são os produtos rápidos que a loja escolheu, na ordem dela.
  const top = useMemo(
    () =>
      shortcuts.flatMap<Card>((shortcut) => {
        const product = data.products.find((item) => item.id === shortcut.product?.id);
        if (product) return [{ kind: 'product', product }];
        const combo = combos.find((item) => item.id === shortcut.offer?.id);
        return combo ? [{ kind: 'combo', combo, unavailable: !shortcut.offer?.available }] : [];
      }),
    [combos, data.products, shortcuts],
  );

  const all = { id: ALL, name: 'Todos' };
  const tabs = [
    ...(top.length > 0 ? [{ id: TOP, name: 'Mais pedidos' }] : [all]),
    ...data.categories.filter((category) =>
      data.products.some((product) => product.categoryId === category.id),
    ),
    ...(combos.length > 0 ? [{ id: COMBOS, name: 'Combos' }] : []),
    ...(top.length > 0 ? [all] : []),
  ];
  const tab = tabs.some((item) => item.id === chosenTab) ? chosenTab : tabs[0]!.id;

  const asProduct = (product: Product): Card => ({ kind: 'product', product });
  const asCombo = (combo: Combo): Card => ({ kind: 'combo', combo, unavailable: false });
  const cards: Card[] = term
    ? [
        ...data.products
          .filter((product) => normalizeSearch(product.name).includes(term))
          .map(asProduct),
        ...combos.filter((combo) => normalizeSearch(combo.name).includes(term)).map(asCombo),
      ]
    : tab === TOP
      ? top
      : tab === COMBOS
        ? combos.map(asCombo)
        : data.products
            .filter((product) => tab === ALL || product.categoryId === tab)
            .map(asProduct);

  const inCart = useMemo(() => {
    const units = new Map<string, number>();
    for (const line of cart) {
      const id = line.kind === 'COMBO' ? line.comboId : line.productId;
      units.set(id, (units.get(id) ?? 0) + line.quantity);
    }
    return units;
  }, [cart]);

  // Outra lista começa do início, mesmo com a anterior rolada.
  useEffect(() => {
    if (window.scrollY > 0) window.scrollTo(0, 0);
  }, [tab, term]);

  function clearSearch() {
    setSearch('');
    searchRef.current?.focus();
  }

  return (
    <>
      <div className="bg-papel sticky top-14 z-20 -mx-4 px-4 pt-4 pb-2 xl:top-16 xl:-mx-6 xl:px-6">
        {notice}
        <div className="flex items-center gap-5">
          <h1 className="font-display text-text-primary hidden shrink-0 text-[1.75rem] leading-none font-semibold tracking-[-0.01em] xl:block">
            Novo pedido
          </h1>
          <div className="relative min-w-0 flex-1">
            <Search
              className="text-text-secondary pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              ref={searchRef}
              type="text"
              role="searchbox"
              enterKeyHint="search"
              autoComplete="off"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  // Enter lança o primeiro produto disponível da busca.
                  event.preventDefault();
                  if (event.ctrlKey || event.metaKey || !term) return;
                  const first = cards.find(
                    (card) =>
                      card.kind === 'product' &&
                      card.product.isAvailable &&
                      !card.product.isSoldOut,
                  );
                  if (first?.kind === 'product') {
                    onAddProduct(first.product);
                    setSearch('');
                  }
                } else if (event.key === 'Escape' && search) {
                  event.preventDefault();
                  setSearch('');
                } else if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  gridRef.current
                    ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
                    ?.focus();
                }
              }}
              placeholder="Buscar produto"
              aria-label="Buscar produto"
              className="border-border-strong bg-surface text-text-primary placeholder:text-text-secondary h-12 w-full rounded-xl border pr-12 pl-12 text-base"
            />
            {search ? (
              <button
                type="button"
                aria-label="Limpar a busca"
                onClick={clearSearch}
                className="text-text-secondary hover:text-text-primary focus-visible:ring-brand-600 absolute top-1/2 right-0.5 grid size-11 -translate-y-1/2 place-items-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            ) : (
              <kbd
                className="bg-surface-tertiary text-text-secondary pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-md px-2 py-0.5 font-sans text-sm font-semibold xl:block"
                aria-hidden="true"
              >
                /
              </kbd>
            )}
          </div>
        </div>
        <div
          role="group"
          aria-label="Categorias"
          className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 xl:-mx-6 xl:px-6"
        >
          {tabs.map((item) => {
            const active = !term && item.id === tab;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setChosenTab(item.id);
                  setSearch('');
                }}
                className={cn(
                  'border-border-strong bg-surface text-text-primary focus-visible:ring-brand-600 flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none',
                  active && 'border-garrafa-900! bg-garrafa-900 text-white',
                )}
              >
                {item.id === TOP ? <Star className="size-4" aria-hidden="true" /> : null}
                {item.name}
              </button>
            );
          })}
        </div>
      </div>

      <h2 className="sr-only">
        {term ? 'Resultado da busca' : tabs.find((item) => item.id === tab)?.name}
      </h2>
      <div
        ref={gridRef}
        onKeyDown={(event) => {
          // Setas andam entre os produtos; Esc volta para a busca.
          const buttons = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
          );
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          if (index < 0) return;
          if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
            event.preventDefault();
            buttons[Math.min(buttons.length - 1, index + 1)]?.focus();
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (index === 0) searchRef.current?.focus();
            else buttons[index - 1]?.focus();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            searchRef.current?.focus();
          }
        }}
        className="mt-1 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3 2xl:grid-cols-4"
      >
        {cards.map((card) =>
          card.kind === 'product' ? (
            <ProductCard
              key={card.product.id}
              name={card.product.name}
              price={card.product.basePrice}
              units={inCart.get(card.product.id) ?? 0}
              unavailable={
                card.product.isSoldOut
                  ? 'Acabou hoje'
                  : card.product.isAvailable
                    ? null
                    : 'Indisponível'
              }
              onClick={() => onAddProduct(card.product)}
            />
          ) : (
            <ProductCard
              key={card.combo.id}
              name={card.combo.name}
              price={card.combo.offerPrice}
              units={inCart.get(card.combo.id) ?? 0}
              unavailable={card.unavailable ? 'Indisponível' : null}
              onClick={() => onOpenOffer(card.combo)}
            />
          ),
        )}
      </div>
      {cards.length === 0 ? (
        <div className="border-border bg-surface text-text-secondary mt-1 rounded-xl border border-dashed p-6 text-center text-sm">
          <p role="status">
            {term ? 'Nenhum produto com esse nome.' : 'Nenhum produto no cardápio.'}
          </p>
          {term ? (
            <Button variant="outline" className="mt-3 min-h-11" onClick={clearSearch}>
              Limpar a busca
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** O cartão inteiro é o botão. */
function ProductCard({
  name,
  price,
  units,
  unavailable,
  onClick,
}: {
  name: string;
  price: number;
  /** Quantos já estão no pedido. */
  units: number;
  unavailable: string | null;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={Boolean(unavailable)}
      onClick={onClick}
      className={cn(
        'border-border bg-surface hover:border-border-hover focus-visible:ring-brand-600 flex min-h-24 flex-col justify-between gap-2 rounded-xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none sm:p-4',
        units > 0 && 'border-garrafa-900! ring-garrafa-900 ring-1',
        unavailable && 'bg-surface-tertiary cursor-not-allowed',
      )}
    >
      <span className="flex w-full items-start justify-between gap-2">
        <span
          className={cn(
            'text-text-primary min-w-0 leading-snug font-semibold wrap-anywhere',
            unavailable && 'text-text-secondary',
          )}
        >
          {name}
        </span>
        {units > 0 ? (
          <span className="bg-garrafa-900 grid h-6 min-w-6 shrink-0 place-items-center rounded-full px-1.5 text-xs font-bold text-white tabular-nums">
            {units}
            <span className="sr-only"> no pedido</span>
          </span>
        ) : null}
      </span>
      {unavailable ? (
        <span className="text-text-secondary text-sm font-semibold">{unavailable}</span>
      ) : (
        <span className="text-brand-700 font-bold whitespace-nowrap">{formatCurrency(price)}</span>
      )}
    </button>
  );
}
