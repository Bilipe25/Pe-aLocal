'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Info,
  ListTree,
  Loader2,
  MoreHorizontal,
  PlayCircle,
  Plus,
  Search,
  Star,
  Wrench,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AiMark } from '@/features/ai/components/ai-mark';
import { setCategoryActiveAction } from '@/features/catalog/actions';
import { setCategoryProductsSoldOutAction } from '@/features/catalog/catalog-tools-actions';
import { CatalogActionsSheet } from '@/features/catalog/components/catalog-actions-sheet';
import { CatalogOrderControls } from '@/features/catalog/components/catalog-order-controls';
import { CatalogProductThumbnail } from '@/features/catalog/components/catalog-product-thumbnail';
import { useCatalogTools } from '@/features/catalog/components/catalog-tools';
import {
  categoryHref,
  CategoryMenu,
  newProductHref,
} from '@/features/catalog/components/category-actions';
import { ProductAvailabilitySwitch } from '@/features/catalog/components/product-availability-switch';
import {
  ProductQuickEditPanel,
  ProductQuickEditSheet,
  type QuickEditProduct,
} from '@/features/catalog/components/product-quick-edit';
import { ToolMenu } from '@/features/catalog/components/tool-menu';
import { describeCategorySchedule, type CategoryWeekday } from '@/domain/catalog/category-schedule';
import { getProductAvailabilityState } from '@/domain/catalog/product-availability';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn, formatCurrency } from '@/lib/utils';

interface ReadinessIssue {
  type: string;
  entityId: string;
  entityName: string;
  message: string;
}

interface Category {
  id: string;
  name: string;
  isActive: boolean;
  availableWeekdays?: CategoryWeekday[];
  availableStartMinute?: number | null;
  availableEndMinuteExclusive?: number | null;
  _count: { products: number };
}

interface Product {
  id: string;
  name: string;
  imageUrl: string | null;
  imageAssetId: string | null;
  basePrice: number;
  isAvailable: boolean;
  isFeatured: boolean;
  isSoldOut: boolean;
  allowNotes: boolean;
  sortOrder: number;
  _count: { optionGroups: number };
  category: { id: string; name: string };
}

interface CatalogClientViewProps {
  storeId: string;
  categories: Category[];
  products: Product[];
  readinessIssues: ReadinessIssue[];
  canManageCatalog: boolean;
  canReorderCatalog: boolean;
  canManageAvailability: boolean;
  canArchiveCatalog?: boolean;
  aiAvailable?: boolean;
  initialFilter?: 'all' | 'sold-out';
}

/** `all`, `sold-out` ou o id de uma categoria. */
type CatalogFilter = string;

const DESKTOP_QUERY = '(min-width: 80rem)';
const COLLAPSED_KEY = 'pedidolocal:catalogo:categorias-recolhidas';
const COLLAPSED_EVENT = 'pedidolocal:categorias-recolhidas';
let memoryCollapsed = '[]';

function subscribeCollapsed(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(COLLAPSED_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(COLLAPSED_EVENT, onChange);
  };
}

function readCollapsed(): string {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) ?? memoryCollapsed;
  } catch {
    return memoryCollapsed;
  }
}

function writeCollapsed(next: Set<string>) {
  const value = JSON.stringify([...next]);
  try {
    window.localStorage.setItem(COLLAPSED_KEY, value);
  } catch {
    // Sem armazenamento: não guarda, mas segue funcionando nesta visita.
    memoryCollapsed = value;
  }
  window.dispatchEvent(new Event(COLLAPSED_EVENT));
}

function parseCollapsed(raw: string): Set<string> {
  try {
    const saved: unknown = JSON.parse(raw);
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function normalize(value: string) {
  return value
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function plural(value: number, singular: string, pluralLabel: string) {
  return `${value} ${value === 1 ? singular : pluralLabel}`;
}

function optionGroupsLabel(count: number) {
  if (count === 0) return 'Sem adicionais';
  return plural(count, 'grupo de adicionais', 'grupos de adicionais');
}

/** Destaca o trecho buscado sem mudar o nome (acentos e maiúsculas ficam). */
function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const index = normalize(text).indexOf(query);
  if (index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <mark className="bg-brand-100 rounded-[3px] px-px text-inherit">
        {text.slice(index, index + query.length)}
      </mark>
      {text.slice(index + query.length)}
    </>
  );
}

// Ao voltar (botão Voltar do aparelho ou do navegador) de um produto, a lista
// reabre com a mesma busca, o mesmo filtro e no mesmo ponto da rolagem.
const LIST_VIEW_KEY = 'catalog-list-view';
const LIST_VIEW_MAX_AGE_MS = 10 * 60_000;
let lastHistoryNavigationAt = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    lastHistoryNavigationAt = Date.now();
  });
}

interface SavedListView {
  query: string;
  filter: CatalogFilter;
  scrollY: number;
  savedAt: number;
}

function readSavedListView(): SavedListView | null {
  try {
    const raw = window.sessionStorage.getItem(LIST_VIEW_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as SavedListView;
    return Date.now() - saved.savedAt < LIST_VIEW_MAX_AGE_MS ? saved : null;
  } catch {
    return null;
  }
}

function writeSavedListView(view: Omit<SavedListView, 'savedAt'>) {
  try {
    window.sessionStorage.setItem(LIST_VIEW_KEY, JSON.stringify({ ...view, savedAt: Date.now() }));
  } catch {
    // Sem armazenamento (modo privado cheio): só não guarda a posição.
  }
}

export function CatalogClientView({
  storeId,
  categories,
  products,
  readinessIssues,
  canManageCatalog,
  canReorderCatalog,
  canManageAvailability,
  canArchiveCatalog = false,
  aiAvailable = false,
  initialFilter = 'all',
}: CatalogClientViewProps) {
  const router = useRouter();
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  // Só ao voltar pelo histórico (montagem no cliente, sem hidratação).
  const [restoredView] = useState(() =>
    typeof window !== 'undefined' && Date.now() - lastHistoryNavigationAt < 3000
      ? readSavedListView()
      : null,
  );
  const [query, setQuery] = useState(restoredView?.query ?? '');
  const [filter, setFilter] = useState<CatalogFilter>(
    restoredView && initialFilter === 'all' ? restoredView.filter : initialFilter,
  );
  const [reorderMode, setReorderMode] = useState(false);
  const [quickEditId, setQuickEditId] = useState<string | null>(null);
  const [issuesOpen, setIssuesOpen] = useState(false);
  // Categorias recolhidas ficam guardadas neste aparelho.
  const collapsedRaw = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => '[]');
  const collapsedIds = useMemo(() => parseCollapsed(collapsedRaw), [collapsedRaw]);
  const desktopSearchRef = useRef<HTMLInputElement>(null);
  const listViewRef = useRef({ query, filter });

  // Volta pelo histórico: rola até onde a pessoa estava, depois da lista aparecer.
  useEffect(() => {
    if (!restoredView) return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => window.scrollTo({ top: restoredView.scrollY })),
    );
  }, [restoredView]);

  // Guarda busca, filtro e rolagem enquanto a pessoa usa a lista.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const save = () => writeSavedListView({ ...listViewRef.current, scrollY: window.scrollY });
    const onScroll = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(save, 150);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (timer) clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    listViewRef.current = { query, filter };
    writeSavedListView({ query, filter, scrollY: window.scrollY });
  }, [query, filter]);

  const saveCollapsed = writeCollapsed;

  function toggleCategory(id: string) {
    const next = new Set(collapsedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    saveCollapsed(next);
  }

  const tools = useCatalogTools({
    storeId,
    categories,
    products,
    canManageCatalog,
    canManageAvailability,
    aiAvailable,
  });

  // "/" leva à busca no computador, como em outras listas grandes.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (!desktopSearchRef.current?.offsetParent) return;
      event.preventDefault();
      desktopSearchRef.current.focus();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const normalizedQuery = normalize(query.trim());
  const searching = normalizedQuery.length > 0;

  const productsByCategory = useMemo(() => {
    const grouped = new Map<string, Product[]>();
    for (const category of categories) grouped.set(category.id, []);
    for (const product of products) {
      const list = grouped.get(product.category.id) ?? [];
      list.push(product);
      grouped.set(product.category.id, list);
    }
    return grouped;
  }, [categories, products]);

  const issuesByEntity = useMemo(() => {
    const grouped = new Map<string, ReadinessIssue[]>();
    for (const issue of readinessIssues) {
      const current = grouped.get(issue.entityId) ?? [];
      current.push(issue);
      grouped.set(issue.entityId, current);
    }
    return grouped;
  }, [readinessIssues]);

  const soldOutProducts = products.filter(
    (product) => getProductAvailabilityState(product) === 'sold-out',
  );
  const pausedCount = products.filter(
    (product) => getProductAvailabilityState(product) === 'paused',
  ).length;

  const searchResults = useMemo(() => {
    if (!searching) return [];
    return products.filter(
      (product) =>
        normalize(product.name).includes(normalizedQuery) ||
        normalize(product.category.name).includes(normalizedQuery),
    );
  }, [normalizedQuery, products, searching]);

  const selectedCategory = categories.find((category) => category.id === filter);
  const visibleCategories = selectedCategory ? [selectedCategory] : categories;
  const allCollapsed =
    visibleCategories.length > 0 &&
    visibleCategories.every((category) => collapsedIds.has(category.id));
  const quickEditProduct = products.find((product) => product.id === quickEditId) ?? null;
  const quickEditData: QuickEditProduct | null = quickEditProduct
    ? {
        id: quickEditProduct.id,
        name: quickEditProduct.name,
        imageUrl: quickEditProduct.imageUrl,
        imageAssetId: quickEditProduct.imageAssetId,
        basePrice: quickEditProduct.basePrice,
        isAvailable: quickEditProduct.isAvailable,
        isSoldOut: quickEditProduct.isSoldOut,
        categoryName: quickEditProduct.category.name,
        optionGroupCount: quickEditProduct._count.optionGroups,
      }
    : null;
  const panelOpen = isDesktop && quickEditData !== null;
  const canReorderNow = canReorderCatalog && !searching && filter !== 'sold-out';

  function chooseFilter(next: CatalogFilter) {
    setFilter(next);
    setReorderMode(false);
    window.scrollTo({ top: 0 });
  }

  function startReorder() {
    setQuery('');
    setFilter('all');
    setQuickEditId(null);
    setReorderMode(true);
  }

  // Quem só cuida da disponibilidade abre a edição apenas do pausado.
  function openQuickEdit(product: Product) {
    const paused = getProductAvailabilityState(product) === 'paused';
    if (!canManageCatalog && !(canManageAvailability && paused)) return;
    setQuickEditId(product.id);
  }

  const rowContext: RowContext = {
    isDesktop,
    query: normalizedQuery,
    reorderMode: reorderMode && canReorderNow,
    canManageCatalog,
    canManageAvailability,
    selectedId: panelOpen ? quickEditId : null,
    issuesByEntity,
    onOpen: openQuickEdit,
  };

  const filterChips = [
    { id: 'all', label: 'Todos', count: products.length },
    { id: 'sold-out', label: 'Esgotados', count: soldOutProducts.length, dot: true },
    ...categories.map((category) => ({
      id: category.id,
      label: category.name,
      count: category._count.products,
      dot: false,
    })),
  ];

  const summary = searching ? (
    <>Buscando em todas as categorias</>
  ) : (
    <>
      {plural(products.length, 'produto', 'produtos')}
      {soldOutProducts.length > 0 ? (
        <>
          {' · '}
          <span className="text-warning font-semibold">
            {plural(soldOutProducts.length, 'esgotado', 'esgotados')}
          </span>
        </>
      ) : null}
      {pausedCount > 0 ? <> · {plural(pausedCount, 'pausado', 'pausados')}</> : null}
      {' · '}
      {readinessIssues.length > 0 ? (
        <span className="text-error font-semibold">
          {plural(readinessIssues.length, 'ajuste', 'ajustes')}
        </span>
      ) : (
        <span className="text-success font-semibold">Pronto para vender</span>
      )}
    </>
  );

  return (
    <div className="pb-20 xl:pb-0">
      {/* Topo: título, resumo e poucas ações. */}
      <div className="flex items-start gap-1 pt-1 pb-1 xl:items-center xl:gap-4 xl:pb-5">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-text-primary text-[1.875rem] leading-tight font-semibold xl:text-4xl">
            Produtos
          </h1>
          <p className="text-text-secondary mt-0.5 text-[0.8125rem] xl:text-[0.9375rem]">
            {summary}
          </p>
        </div>

        {/* Celular */}
        <div className="flex shrink-0 items-center gap-1 xl:hidden">
          {canManageCatalog ? (
            <Link
              href="/dashboard/catalog/categories"
              className="border-border bg-surface text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex h-11 items-center gap-2 rounded-[0.625rem] border pr-3.5 pl-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
            >
              <ListTree className="text-text-secondary size-[1.125rem]" aria-hidden="true" />
              Categorias
            </Link>
          ) : null}
          <CatalogActionsSheet
            canManageCatalog={canManageCatalog}
            canReorderCatalog={canReorderCatalog}
            canArchiveCatalog={canArchiveCatalog}
            onReorder={startReorder}
            tools={tools.tools}
            aiTools={tools.aiTools}
          />
        </div>

        {/* Computador */}
        <div className="hidden shrink-0 items-center gap-2 xl:flex">
          <ToolMenu
            label="Ferramentas"
            icon={<Wrench aria-hidden="true" />}
            items={tools.tools}
            align="right"
            triggerClassName="border-border bg-surface text-text-primary hover:bg-surface-secondary h-11 rounded-[0.625rem] border px-3.5 font-semibold"
          />
          <ToolMenu
            label="IA"
            icon={<AiMark aria-hidden="true" />}
            items={tools.aiTools}
            align="right"
            triggerClassName="border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 h-11 rounded-[0.625rem] border px-3.5 font-semibold"
          />
          {canReorderCatalog || canArchiveCatalog ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Mais ações: organizar ordem, arquivados"
                className="border-border bg-surface text-text-secondary hover:bg-surface-secondary focus-visible:ring-brand-500 flex size-11 items-center justify-center rounded-[0.625rem] border focus-visible:ring-2 focus-visible:outline-none"
              >
                <MoreHorizontal className="size-5" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {canReorderCatalog ? (
                  <DropdownMenuItem onSelect={startReorder}>
                    <ArrowUpDown aria-hidden="true" /> Organizar ordem
                  </DropdownMenuItem>
                ) : null}
                {canArchiveCatalog ? (
                  <DropdownMenuItem asChild>
                    <Link href="/dashboard/catalog/archived">
                      <Archive aria-hidden="true" /> Arquivados
                    </Link>
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {canManageCatalog ? (
            <Button asChild className="h-11 px-4 text-[0.9375rem]">
              <Link href="/dashboard/catalog/products/new">
                <Plus aria-hidden="true" /> Novo produto
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <div
        className={cn(
          'xl:grid xl:items-start xl:gap-6',
          panelOpen ? 'xl:grid-cols-[minmax(0,1fr)_23rem]' : 'xl:grid-cols-[15rem_minmax(0,1fr)]',
        )}
      >
        {/* Coluna de filtros e categorias (computador). Dá lugar ao painel. */}
        {!panelOpen ? (
          <nav
            aria-label="Filtrar produtos"
            className="border-border bg-surface sticky top-[5.5rem] hidden rounded-[0.875rem] border xl:block"
          >
            <div className="p-2">
              <RailItem
                label="Todos"
                count={products.length}
                selected={filter === 'all' && !searching}
                onClick={() => chooseFilter('all')}
              />
              <RailItem
                label="Esgotados"
                count={soldOutProducts.length}
                dot
                selected={filter === 'sold-out' && !searching}
                onClick={() => chooseFilter('sold-out')}
              />
              <div className="flex items-center justify-between px-3 pt-3.5 pb-1.5">
                <span className="text-text-secondary text-[0.8125rem] font-semibold">
                  Categorias
                </span>
                <Link
                  href="/dashboard/catalog/categories"
                  className="text-brand-700 focus-visible:ring-brand-500 rounded text-[0.8125rem] font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
                >
                  Gerenciar
                </Link>
              </div>
              {categories.map((category) => (
                <RailItem
                  key={category.id}
                  label={category.name}
                  count={category._count.products}
                  muted={!category.isActive}
                  selected={filter === category.id && !searching}
                  onClick={() => chooseFilter(category.id)}
                />
              ))}
            </div>
            {canManageCatalog ? (
              <Link
                href="/dashboard/catalog/categories/new"
                className="text-brand-700 hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-12 items-center gap-2 rounded-b-[0.875rem] border-t px-4 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
              >
                <Plus className="size-[1.125rem]" aria-hidden="true" /> Nova categoria
              </Link>
            ) : null}
          </nav>
        ) : null}

        <div className="min-w-0">
          {/* Chips (celular): sem barra de rolagem, com área de toque de 44px. */}
          {!searching ? (
            <div
              role="group"
              aria-label="Filtrar produtos"
              className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pt-2 pb-3 sm:-mx-6 sm:px-6 xl:hidden [&::-webkit-scrollbar]:hidden"
            >
              {filterChips.map((chip) => {
                const selected = filter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => chooseFilter(chip.id)}
                    className={cn(
                      'focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none',
                      selected
                        ? 'border-surface-inverse! bg-surface-inverse dark:bg-success-light dark:text-success dark:border-success-light! text-white'
                        : 'border-border bg-surface text-text-primary hover:bg-surface-secondary',
                    )}
                  >
                    {chip.dot ? (
                      <span className="bg-warning size-2 rounded-full" aria-hidden="true" />
                    ) : null}
                    {chip.label}
                    <span
                      className={cn('font-medium', selected ? 'opacity-80' : 'text-text-secondary')}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Busca (computador): ocupa a largura da lista. */}
          <label className="border-border bg-surface text-text-secondary focus-within:border-brand-500! mb-4 hidden h-12 items-center gap-2.5 rounded-[0.625rem] border pr-3 pl-4 xl:flex">
            <Search className="size-[1.125rem] shrink-0" aria-hidden="true" />
            <span className="sr-only">Buscar produto</span>
            <input
              ref={desktopSearchRef}
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setReorderMode(false);
              }}
              placeholder="Buscar produto pelo nome"
              className="text-text-primary placeholder:text-text-muted min-w-0 flex-1 bg-transparent text-[0.9375rem] outline-none! [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpar busca"
                className="hover:bg-surface-secondary flex size-9 items-center justify-center rounded-lg"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : (
              <kbd className="bg-surface-tertiary text-text-secondary rounded-md px-2 py-0.5 text-xs font-semibold">
                /
              </kbd>
            )}
          </label>

          <div className="flex flex-col gap-3 xl:gap-4">
            {!canManageCatalog ? (
              <Notice tone="info">
                {canManageAvailability
                  ? 'Seu acesso: mudar a disponibilidade. Preço e cadastro ficam com o dono.'
                  : 'Seu acesso: consultar o cardápio. Mudanças ficam com o dono.'}
              </Notice>
            ) : null}

            {reorderMode && canReorderNow ? (
              <Notice
                tone="info"
                action={
                  <Button size="sm" variant="outline" onClick={() => setReorderMode(false)}>
                    Concluir
                  </Button>
                }
              >
                Organizando a ordem do cardápio. Use as setas para mover categorias e produtos.
              </Notice>
            ) : null}

            {readinessIssues.length > 0 && !searching && filter === 'all' && !reorderMode ? (
              <div className="bg-warning-light text-warning rounded-[0.625rem]">
                <div className="flex min-h-12 items-center gap-2.5 py-2 pr-2 pl-3.5">
                  <AlertTriangle className="size-[1.125rem] shrink-0" aria-hidden="true" />
                  <p className="min-w-0 flex-1 text-sm font-medium">
                    <b>
                      {plural(readinessIssues.length, 'ajuste necessário', 'ajustes necessários')}:
                    </b>{' '}
                    {readinessIssues[0]?.message}
                  </p>
                  <button
                    type="button"
                    aria-expanded={issuesOpen}
                    onClick={() => setIssuesOpen((open) => !open)}
                    className="text-brand-700 hover:bg-warning/10 focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center rounded-[0.625rem] px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
                  >
                    {issuesOpen ? 'Fechar' : 'Ver'}
                  </button>
                </div>
                {issuesOpen ? (
                  <ul className="border-warning/20 border-t px-3.5 py-1.5">
                    {readinessIssues.map((issue) => (
                      <li key={`${issue.type}-${issue.entityId}-${issue.message}`}>
                        {canManageCatalog ? (
                          <Link
                            href={
                              issue.type === 'empty_category'
                                ? categoryHref(issue.entityId)
                                : `/dashboard/catalog/products/${issue.entityId}/edit`
                            }
                            className="text-text-primary flex min-h-11 items-center gap-2 text-sm underline-offset-4 hover:underline"
                          >
                            {issue.message}
                            <ChevronRight className="text-text-muted size-4" aria-hidden="true" />
                          </Link>
                        ) : (
                          <span className="text-text-primary flex min-h-11 items-center text-sm">
                            {issue.message}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {searching ? (
              <SearchResults
                query={query.trim()}
                results={searchResults}
                context={rowContext}
                canManageCatalog={canManageCatalog}
                canArchiveCatalog={canArchiveCatalog}
              />
            ) : filter === 'sold-out' ? (
              <SoldOutView
                categories={categories}
                productsByCategory={productsByCategory}
                soldOutCount={soldOutProducts.length}
                totalCount={products.length}
                context={rowContext}
                canManageAvailability={canManageAvailability}
                onRefresh={() => router.refresh()}
              />
            ) : (
              <>
                {/* Com todas as categorias na tela, dá para recolher ou abrir todas de uma vez. */}
                {filter === 'all' && visibleCategories.length > 1 ? (
                  <div className="-mb-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        saveCollapsed(
                          allCollapsed
                            ? new Set()
                            : new Set(visibleCategories.map((category) => category.id)),
                        )
                      }
                      className="text-text-secondary hover:bg-surface-tertiary hover:text-text-primary focus-visible:ring-brand-500 inline-flex h-11 items-center gap-1.5 rounded-[0.625rem] px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <ChevronDown
                        className={cn('size-4 transition-transform', allCollapsed && '-rotate-90')}
                        aria-hidden="true"
                      />
                      {allCollapsed ? 'Abrir todas' : 'Recolher todas'}
                    </button>
                  </div>
                ) : null}
                {visibleCategories.map((category, categoryIndex) => (
                  <CategorySection
                    key={category.id}
                    collapsed={filter === 'all' && collapsedIds.has(category.id)}
                    onToggle={() => toggleCategory(category.id)}
                    category={category}
                    products={productsByCategory.get(category.id) ?? []}
                    context={rowContext}
                    canArchiveCatalog={canArchiveCatalog}
                    canMoveUp={categoryIndex > 0}
                    canMoveDown={categoryIndex < visibleCategories.length - 1}
                    hasIssues={(issuesByEntity.get(category.id) ?? []).length > 0}
                  />
                ))}
              </>
            )}
          </div>
        </div>

        {panelOpen ? (
          <ProductQuickEditPanel
            product={quickEditData}
            canEditPrice={canManageCatalog}
            canManageAvailability={canManageAvailability}
            canOpenProductPage={canManageCatalog}
            onClose={() => setQuickEditId(null)}
          />
        ) : null}
      </div>

      {/* Barra de baixo (celular): busca e "+ Produto" onde o polegar alcança. */}
      <div
        data-catalog-bottom-bar
        className="border-border bg-surface-secondary/95 fixed right-0 bottom-[var(--dashboard-bottom-nav-offset)] left-[var(--dashboard-rail-width,0px)] z-20 flex gap-2.5 border-t px-4 py-2.5 backdrop-blur-md xl:hidden"
      >
        <label className="border-border bg-surface text-text-muted focus-within:border-brand-500! flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-full border pr-2 pl-4">
          <Search className="size-[1.125rem] shrink-0" aria-hidden="true" />
          <span className="sr-only">Buscar produto</span>
          <input
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setReorderMode(false);
            }}
            placeholder="Buscar produto"
            className="text-text-primary placeholder:text-text-muted min-w-0 flex-1 bg-transparent text-[0.9375rem] outline-none! [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Limpar busca"
              className="text-text-secondary flex size-9 shrink-0 items-center justify-center rounded-full"
            >
              <X className="size-[1.125rem]" aria-hidden="true" />
            </button>
          ) : null}
        </label>
        {canManageCatalog ? (
          <Link
            href={
              selectedCategory
                ? newProductHref(selectedCategory.id)
                : '/dashboard/catalog/products/new'
            }
            className="bg-brand-500 hover:bg-brand-600 focus-visible:ring-brand-500 inline-flex h-12 shrink-0 items-center gap-2 rounded-full pr-[1.125rem] pl-3.5 text-[0.9375rem] font-semibold text-white focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <Plus className="size-5" aria-hidden="true" /> Produto
          </Link>
        ) : null}
      </div>

      <ProductQuickEditSheet
        product={isDesktop ? null : quickEditData}
        canEditPrice={canManageCatalog}
        canManageAvailability={canManageAvailability}
        canOpenProductPage={canManageCatalog}
        onClose={() => setQuickEditId(null)}
      />
      {tools.dialogs}
    </div>
  );
}

// =============================================================================
// Peças da lista
// =============================================================================

interface RowContext {
  isDesktop: boolean;
  query: string;
  reorderMode: boolean;
  canManageCatalog: boolean;
  canManageAvailability: boolean;
  selectedId: string | null;
  issuesByEntity: Map<string, ReadinessIssue[]>;
  onOpen: (product: Product) => void;
}

function Notice({
  tone,
  children,
  action,
}: {
  tone: 'info' | 'warning';
  children: ReactNode;
  action?: ReactNode;
}) {
  const Icon = tone === 'info' ? Info : AlertTriangle;
  return (
    <div
      className={cn(
        'flex min-h-12 items-center gap-2.5 rounded-[0.625rem] py-2 pr-2 pl-3.5',
        tone === 'info' ? 'bg-info-light text-info' : 'bg-warning-light text-warning',
      )}
    >
      <Icon className="size-[1.125rem] shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm font-medium">{children}</p>
      {action}
    </div>
  );
}

function RailItem({
  label,
  count,
  selected,
  onClick,
  dot = false,
  muted = false,
}: {
  label: string;
  count: number;
  selected: boolean;
  onClick: () => void;
  dot?: boolean;
  muted?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'focus-visible:ring-brand-500 flex h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-[0.9375rem] transition-colors focus-visible:ring-2 focus-visible:outline-none',
        selected
          ? 'bg-brand-50 text-brand-700 font-bold'
          : 'text-text-primary hover:bg-surface-secondary font-medium',
      )}
    >
      {dot ? <span className="bg-warning size-2 shrink-0 rounded-full" aria-hidden="true" /> : null}
      <span className={cn('min-w-0 flex-1 truncate', muted && !selected && 'text-text-muted')}>
        {label}
      </span>
      {muted ? <span className="sr-only">(oculta)</span> : null}
      <span className="text-text-secondary shrink-0 text-[0.8125rem] font-medium">{count}</span>
    </button>
  );
}

function CategoryCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={cn(
        'border-border bg-surface overflow-hidden rounded-[0.875rem] border',
        className,
      )}
    >
      {children}
    </section>
  );
}

function AddToCategoryLink({ category }: { category: { id: string; name: string } }) {
  return (
    <Link
      href={newProductHref(category.id)}
      className="text-brand-700 hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-12 items-center gap-2 border-t border-[rgb(28_25_21/0.07)]! px-4 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset dark:border-white/[0.07]!"
    >
      <Plus className="size-[1.125rem]" aria-hidden="true" /> Adicionar em {category.name}
    </Link>
  );
}

function CategorySection({
  collapsed,
  onToggle,
  category,
  products,
  context,
  canArchiveCatalog,
  canMoveUp,
  canMoveDown,
  hasIssues,
}: {
  collapsed: boolean;
  onToggle: () => void;
  category: Category;
  products: Product[];
  context: RowContext;
  canArchiveCatalog: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  hasIssues: boolean;
}) {
  const router = useRouter();
  const [showing, setShowing] = useState(false);
  const schedule = describeCategorySchedule(category);
  const headingId = `catalog-category-${category.id}`;
  const bodyId = `catalog-category-body-${category.id}`;
  const menuProducts = products.map((product) => ({
    name: product.name,
    basePrice: product.basePrice,
    isSoldOut: product.isSoldOut,
  }));

  async function showCategory() {
    setShowing(true);
    const result = await setCategoryActiveAction(category.id, true);
    setShowing(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    toast.success(`${category.name} voltou ao cardápio.`);
    router.refresh();
  }

  return (
    <CategoryCard>
      <div aria-labelledby={headingId} role="group">
        <div className="flex min-h-14 items-center gap-1 py-2 pr-1 pl-1 xl:gap-2 xl:py-1.5 xl:pr-2">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            aria-label={`${collapsed ? 'Abrir' : 'Recolher'} ${category.name}`}
            className="text-text-secondary hover:bg-surface-secondary hover:text-text-primary focus-visible:ring-brand-500 flex size-11 shrink-0 items-center justify-center self-start rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none xl:self-center"
          >
            <ChevronDown
              className={cn('size-5 transition-transform duration-150', collapsed && '-rotate-90')}
              aria-hidden="true"
            />
          </button>
          <div className="min-w-0 flex-1">
            <h2
              id={headingId}
              className="text-text-primary text-base font-semibold break-words xl:text-[1.0625rem]"
            >
              {context.canManageCatalog ? (
                <Link
                  href={categoryHref(category.id)}
                  title="Abrir a categoria"
                  className="hover:text-brand-700 focus-visible:ring-brand-500 rounded-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
                >
                  {category.name}
                </Link>
              ) : (
                category.name
              )}{' '}
              <span className="text-text-muted text-[0.8125rem] font-medium xl:text-sm">
                · {plural(category._count.products, 'produto', 'produtos')}
              </span>
            </h2>
            {!category.isActive || schedule || hasIssues ? (
              <div className="mt-1 flex flex-wrap gap-1.5">
                {!category.isActive ? (
                  <Tag className="bg-surface-tertiary text-text-secondary">Oculta</Tag>
                ) : null}
                {schedule ? <Tag className="bg-info-light text-info">{schedule}</Tag> : null}
                {hasIssues ? (
                  <Tag className="bg-warning-light text-warning">
                    <AlertTriangle className="size-3" aria-hidden="true" /> Atenção
                  </Tag>
                ) : null}
              </div>
            ) : null}
          </div>
          {context.reorderMode ? (
            <CatalogOrderControls
              id={category.id}
              kind="category"
              label={`categoria ${category.name}`}
              canMoveUp={canMoveUp}
              canMoveDown={canMoveDown}
            />
          ) : context.canManageCatalog || context.canManageAvailability || canArchiveCatalog ? (
            <CategoryMenu
              categoryId={category.id}
              categoryName={category.name}
              products={menuProducts}
              canManageCatalog={context.canManageCatalog}
              canManageAvailability={context.canManageAvailability}
              canArchiveCatalog={canArchiveCatalog}
            />
          ) : null}
        </div>

        <div id={bodyId} hidden={collapsed}>
          {!category.isActive ? (
            <div className="bg-surface-tertiary text-text-secondary flex items-center gap-2 border-t border-[rgb(28_25_21/0.07)]! py-1 pr-2 pl-4 text-[0.8125rem] dark:border-white/[0.07]!">
              <span className="flex-1">Os clientes não veem esta categoria.</span>
              {context.canManageCatalog ? (
                <button
                  type="button"
                  onClick={showCategory}
                  disabled={showing}
                  className="text-brand-700 hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex h-11 items-center gap-1.5 rounded-[0.625rem] px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
                >
                  {showing ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                  Mostrar
                </button>
              ) : null}
            </div>
          ) : null}

          {products.length > 0 ? (
            <div>
              {products.map((product, index) => (
                <ProductRow
                  key={product.id}
                  product={product}
                  context={context}
                  canMoveUp={index > 0}
                  canMoveDown={index < products.length - 1}
                />
              ))}
            </div>
          ) : (
            <p className="text-text-secondary border-t border-[rgb(28_25_21/0.07)]! px-4 py-4 text-sm dark:border-white/[0.07]!">
              Nenhum produto nesta categoria.
            </p>
          )}
          {context.canManageCatalog && !context.reorderMode ? (
            <AddToCategoryLink category={category} />
          ) : null}
        </div>
      </div>
    </CategoryCard>
  );
}

function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1 rounded-full px-2 text-xs font-semibold',
        className,
      )}
    >
      {children}
    </span>
  );
}

function ProductRow({
  product,
  context,
  canMoveUp = false,
  canMoveDown = false,
  showCategory = false,
}: {
  product: Product;
  context: RowContext;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  /** Na busca, a categoria aparece no lugar dos adicionais. */
  showCategory?: boolean;
}) {
  const state = getProductAvailabilityState(product);
  const issues = context.issuesByEntity.get(product.id) ?? [];
  const canOpen = context.canManageCatalog || (context.canManageAvailability && state === 'paused');
  const selected = context.selectedId === product.id;
  const editHref = `/dashboard/catalog/products/${product.id}/edit`;

  const detail =
    issues.length > 0 ? (
      <span className="text-warning">{issues[0]?.message}</span>
    ) : state === 'paused' ? (
      'fora do cardápio'
    ) : showCategory ? (
      product.category.name
    ) : (
      optionGroupsLabel(product._count.optionGroups)
    );

  const thumbnail = (
    <span
      className={cn(
        'shrink-0',
        state === 'sold-out' && 'opacity-50',
        state === 'paused' && 'opacity-40',
      )}
    >
      <CatalogProductThumbnail
        name={product.name}
        imageUrl={product.imageUrl}
        imageAssetId={product.imageAssetId}
      />
    </span>
  );

  const name = (
    <span className="text-text-primary flex min-w-0 items-center gap-1.5 text-[0.9375rem] font-semibold">
      <span className="min-w-0 break-words">
        <Highlight text={product.name} query={context.query} />
      </span>
      {product.isFeatured ? (
        <Star
          className="size-3.5 shrink-0 fill-[#D97706] text-[#D97706]"
          role="img"
          aria-label="Destaque"
        />
      ) : null}
    </span>
  );

  // Celular: preço na segunda linha. Computador: preço em coluna própria.
  const info = (
    <span className="flex min-w-0 flex-col gap-[3px] xl:gap-0.5">
      {name}
      <span className="text-text-secondary text-[0.8125rem]">
        <span className="xl:hidden">
          <b className="text-text-primary font-semibold">{formatCurrency(product.basePrice)}</b>
          {' · '}
        </span>
        {detail}
      </span>
    </span>
  );

  const mainClass =
    'flex min-h-[4.5rem] min-w-0 flex-1 items-center gap-3 py-2.5 pr-1 pl-3 text-left xl:min-h-0 xl:gap-3.5 xl:rounded-lg xl:px-0';

  // Celular: a linha abre a edição rápida. Computador: o nome abre a página do
  // produto e o preço abre o painel.
  let main: ReactNode;
  if (context.reorderMode || (!canOpen && !(context.isDesktop && context.canManageCatalog))) {
    main = (
      <div className={mainClass}>
        {thumbnail}
        {info}
      </div>
    );
  } else if (context.isDesktop && context.canManageCatalog) {
    main = (
      <Link
        href={editHref}
        className={cn(
          mainClass,
          'focus-visible:ring-brand-500 focus-visible:ring-2 focus-visible:outline-none',
        )}
      >
        {thumbnail}
        {info}
      </Link>
    );
  } else {
    main = (
      <button
        type="button"
        onClick={() => context.onOpen(product)}
        aria-label={`Editar ${product.name}: preço e disponibilidade`}
        className={cn(
          mainClass,
          'hover:bg-surface-secondary focus-visible:ring-brand-500 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
        )}
      >
        {thumbnail}
        {info}
      </button>
    );
  }

  return (
    <article
      aria-label={product.name}
      className={cn(
        'flex items-center border-t border-[rgb(28_25_21/0.07)]! xl:grid xl:min-h-[4.25rem] xl:grid-cols-[minmax(0,1fr)_7rem_9.5rem_3rem] xl:gap-2 xl:pr-2 xl:pl-4 dark:border-white/[0.07]!',
        selected && 'bg-brand-50',
      )}
    >
      {main}
      {context.canManageCatalog && !context.reorderMode ? (
        <button
          type="button"
          onClick={() => context.onOpen(product)}
          aria-label={`Mudar preço de ${product.name}`}
          className="border-border text-text-primary hover:bg-surface-secondary focus-visible:ring-brand-500 hidden h-11 items-center justify-self-start rounded-lg border border-dashed px-2.5 text-[0.9375rem] font-bold focus-visible:ring-2 focus-visible:outline-none xl:inline-flex"
        >
          {formatCurrency(product.basePrice)}
        </button>
      ) : (
        <span className="text-text-primary hidden px-2.5 text-[0.9375rem] font-bold xl:inline">
          {formatCurrency(product.basePrice)}
        </span>
      )}

      {context.reorderMode ? (
        <div className="flex shrink-0 justify-end pr-2 xl:col-span-2 xl:pr-0">
          <CatalogOrderControls
            id={product.id}
            kind="product"
            label={`produto ${product.name}`}
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
          />
        </div>
      ) : context.canManageAvailability ? (
        <ProductAvailabilitySwitch
          productId={product.id}
          productName={product.name}
          isAvailable={product.isAvailable}
          isSoldOut={product.isSoldOut}
          onOpenPaused={() => context.onOpen(product)}
        />
      ) : (
        <span
          className={cn(
            'w-[4.75rem] shrink-0 pr-2.5 text-center text-xs font-semibold xl:w-auto xl:px-2 xl:text-left',
            state === 'on-sale' && 'text-success',
            state === 'sold-out' && 'text-warning',
            state === 'paused' && 'text-text-secondary',
          )}
        >
          {state === 'on-sale' ? 'À venda' : state === 'sold-out' ? 'Esgotado' : 'Pausado'}
        </span>
      )}

      {!context.reorderMode ? (
        context.canManageCatalog && context.isDesktop ? (
          <Link
            href={editHref}
            aria-label={`Abrir ${product.name}`}
            className="text-text-muted hover:bg-surface-secondary focus-visible:ring-brand-500 hidden size-11 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none xl:flex"
          >
            <ChevronRight className="size-5" aria-hidden="true" />
          </Link>
        ) : (
          <span className="hidden xl:block" />
        )
      ) : null}
    </article>
  );
}

function SearchResults({
  query,
  results,
  context,
  canManageCatalog,
  canArchiveCatalog,
}: {
  query: string;
  results: Product[];
  context: RowContext;
  canManageCatalog: boolean;
  canArchiveCatalog: boolean;
}) {
  if (results.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 pt-10 pb-6 text-center">
        <span className="bg-surface-tertiary text-text-secondary flex size-16 items-center justify-center rounded-[0.875rem]">
          <Search className="size-7" aria-hidden="true" />
        </span>
        <h2 className="text-text-primary text-xl font-bold" aria-live="polite">
          Nenhum produto com “{query}”
        </h2>
        <p className="text-text-secondary max-w-sm text-[0.9375rem]">
          Confira se o nome está escrito como no cardápio. Itens arquivados não aparecem aqui.
        </p>
        <div className="mt-2 flex w-full max-w-sm flex-col gap-2.5">
          {canManageCatalog ? (
            <Button asChild className="h-12 text-[0.9375rem]">
              <Link href={`/dashboard/catalog/products/new?nome=${encodeURIComponent(query)}`}>
                <Plus aria-hidden="true" /> Criar produto “{query}”
              </Link>
            </Button>
          ) : null}
          {canArchiveCatalog ? (
            <Button asChild variant="outline" className="h-12 text-[0.9375rem]">
              <Link href="/dashboard/catalog/archived">
                <Archive aria-hidden="true" /> Ver arquivados
              </Link>
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <>
      <p className="text-text-secondary text-sm font-semibold" aria-live="polite">
        {plural(results.length, 'resultado', 'resultados')} para “{query}”
      </p>
      <CategoryCard className="[&>article:first-child]:border-t-0">
        {results.map((product) => (
          <ProductRow key={product.id} product={product} context={context} showCategory />
        ))}
      </CategoryCard>
    </>
  );
}

function SoldOutView({
  categories,
  productsByCategory,
  soldOutCount,
  totalCount,
  context,
  canManageAvailability,
  onRefresh,
}: {
  categories: Category[];
  productsByCategory: Map<string, Product[]>;
  soldOutCount: number;
  totalCount: number;
  context: RowContext;
  canManageAvailability: boolean;
  onRefresh: () => void;
}) {
  const [restoring, setRestoring] = useState<string | null>(null);

  if (soldOutCount === 0) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 pt-10 pb-6 text-center">
        <h2 className="text-text-primary text-lg font-bold">Nada esgotado agora</h2>
        <p className="text-text-secondary max-w-sm text-[0.9375rem]">
          Quando um produto acabar, toque no interruptor dele. Ele aparece aqui para você voltar a
          vender depois.
        </p>
      </div>
    );
  }

  async function restore(category: Category) {
    setRestoring(category.id);
    const result = await setCategoryProductsSoldOutAction(category.id, false);
    setRestoring(null);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    toast.success(`${category.name} à venda de novo.`);
    onRefresh();
  }

  return (
    <>
      <Notice tone="warning">
        Esgotado continua no cardápio com o aviso, mas o cliente não consegue pedir.
      </Notice>
      {categories.map((category) => {
        const all = productsByCategory.get(category.id) ?? [];
        const soldOut = all.filter(
          (product) => getProductAvailabilityState(product) === 'sold-out',
        );
        if (soldOut.length === 0) return null;
        return (
          <CategoryCard key={category.id}>
            <div className="flex min-h-14 items-center gap-1 py-2 pr-1 pl-4">
              <h2 className="text-text-primary min-w-0 flex-1 text-base font-semibold">
                {category.name}{' '}
                <span className="text-text-muted text-[0.8125rem] font-medium">
                  · {soldOut.length} de {all.length}{' '}
                  {soldOut.length === 1 ? 'esgotado' : 'esgotados'}
                </span>
              </h2>
              {canManageAvailability ? (
                <button
                  type="button"
                  onClick={() => restore(category)}
                  disabled={restoring !== null}
                  className="bg-brand-50 text-brand-700 border-brand-100! hover:bg-brand-100 focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center gap-2 rounded-[0.625rem] border px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
                >
                  {restoring === category.id ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <PlayCircle className="size-4" aria-hidden="true" />
                  )}
                  Voltar a vender
                </button>
              ) : null}
            </div>
            {soldOut.map((product) => (
              <ProductRow key={product.id} product={product} context={context} />
            ))}
          </CategoryCard>
        );
      })}
      {totalCount > soldOutCount ? (
        <p className="text-text-secondary text-sm">
          {totalCount - soldOutCount === 1
            ? 'O outro produto está à venda.'
            : `Os outros ${totalCount - soldOutCount} produtos estão à venda.`}{' '}
          Toque no interruptor para voltar a vender.
        </p>
      ) : null}
    </>
  );
}
