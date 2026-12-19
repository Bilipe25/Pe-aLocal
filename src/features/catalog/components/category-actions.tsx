'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import {
  Archive,
  Clock,
  Copy,
  Loader2,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  Percent,
  PlayCircle,
  Plus,
  X,
  type LucideIcon,
} from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { archiveCategoryAction, setCategoryActiveAction } from '@/features/catalog/actions';
import {
  duplicateCategoryAction,
  setCategoryProductsSoldOutAction,
} from '@/features/catalog/catalog-tools-actions';
import { BulkPriceTool } from '@/features/catalog/components/catalog-tools';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';

export function categoryHref(categoryId: string, tab?: 'disponibilidade' | 'produtos') {
  return `/dashboard/catalog/categories/${categoryId}${tab ? `?aba=${tab}` : ''}`;
}

export function newProductHref(categoryId: string) {
  return `/dashboard/catalog/products/new?categoryId=${encodeURIComponent(categoryId)}`;
}

/** Chave "Visível no cardápio": oculta ou mostra a categoria sem abrir a edição. */
export function CategoryVisibilitySwitch({
  categoryId,
  categoryName,
  isActive,
  showLabel = true,
}: {
  categoryId: string;
  categoryName: string;
  isActive: boolean;
  showLabel?: boolean;
}) {
  const router = useRouter();
  const [checked, setChecked] = useState(isActive);
  const [saving, setSaving] = useState(false);
  const [syncedFrom, setSyncedFrom] = useState(isActive);
  // Acompanha a lista quando ela é recarregada depois de outra mudança.
  if (syncedFrom !== isActive) {
    setSyncedFrom(isActive);
    setChecked(isActive);
  }

  async function handleChange(next: boolean) {
    setChecked(next);
    setSaving(true);
    try {
      const result = await setCategoryActiveAction(categoryId, next);
      if (!result.success) {
        setChecked(!next);
        toast.error(result.error.message);
        return;
      }
      toast.success(
        next ? `${categoryName} voltou ao cardápio.` : `${categoryName} saiu do cardápio.`,
      );
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  const id = `category-visible-${categoryId}`;
  return (
    <span className="flex items-center gap-1.5">
      <Switch
        id={id}
        checked={checked}
        disabled={saving}
        onCheckedChange={handleChange}
        aria-label={`Mostrar ${categoryName} no cardápio`}
      />
      {showLabel ? (
        <label
          htmlFor={id}
          className="text-text-secondary hidden cursor-pointer text-xs font-medium sm:inline"
        >
          {checked ? 'Visível' : 'Oculta'}
        </label>
      ) : null}
    </span>
  );
}

export interface CategoryMenuProduct {
  name: string;
  basePrice: number;
  isSoldOut: boolean;
}

type CategoryMenuDialog = 'archive' | 'price' | 'soldOut' | null;

interface MenuEntry {
  key: string;
  label: string;
  icon: LucideIcon;
  href?: string;
  onSelect?: () => void;
  badge?: string;
  destructive?: boolean;
  section?: 'bulk' | 'end';
}

function MenuEntryItem({ entry }: { entry: MenuEntry }) {
  const content = (
    <>
      <entry.icon aria-hidden="true" /> {entry.label}
      {entry.badge ? (
        <span className="text-warning ml-auto text-xs font-semibold">{entry.badge}</span>
      ) : null}
    </>
  );
  if (entry.href) {
    return (
      <DropdownMenuItem asChild>
        <Link href={entry.href}>{content}</Link>
      </DropdownMenuItem>
    );
  }
  return (
    <DropdownMenuItem destructive={entry.destructive} onSelect={entry.onSelect}>
      {content}
    </DropdownMenuItem>
  );
}

function SheetEntry({ entry, onDone }: { entry: MenuEntry; onDone: () => void }) {
  const className = cn(
    'hover:bg-surface-secondary focus-visible:bg-surface-secondary flex min-h-[3.25rem] w-full items-center gap-3.5 px-4 py-2 text-left focus-visible:outline-none',
    entry.destructive ? 'text-error' : 'text-text-primary',
  );
  const content = (
    <>
      <span
        className={cn('flex shrink-0', entry.destructive ? 'text-error' : 'text-text-secondary')}
      >
        <entry.icon className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold">{entry.label}</span>
      {entry.badge ? (
        <span className="bg-warning-light text-warning inline-flex h-6 shrink-0 items-center rounded-full px-2 text-xs font-semibold">
          {entry.badge}
        </span>
      ) : null}
    </>
  );
  if (entry.href) {
    return (
      <Link href={entry.href} onClick={onDone} className={className}>
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        onDone();
        entry.onSelect?.();
      }}
    >
      {content}
    </button>
  );
}

/**
 * Menu ⋯ da categoria: abrir, horário, reajustar preços, esgotar ou voltar a vender
 * tudo, duplicar e arquivar. Na própria página da categoria (`onCategoryPage`) os
 * atalhos de edição somem, porque as abas já estão na tela.
 */
export function CategoryMenu({
  categoryId,
  categoryName,
  products,
  canManageCatalog,
  canManageAvailability = false,
  canArchiveCatalog,
  onCategoryPage = false,
  triggerLabel,
  bordered = false,
}: {
  categoryId: string;
  categoryName: string;
  products: CategoryMenuProduct[];
  canManageCatalog: boolean;
  canManageAvailability?: boolean;
  canArchiveCatalog: boolean;
  onCategoryPage?: boolean;
  /** Nome acessível do botão ⋯ (padrão: "Ações da categoria X"). */
  triggerLabel?: string;
  /** Botão com borda, como no topo da página da categoria. */
  bordered?: boolean;
}) {
  const { navigate, isNavigating, router } = useNavigationTransition();
  const isMobile = useMediaQuery('(max-width: 79.98rem)');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialog, setDialog] = useState<CategoryMenuDialog>(null);
  const [busy, setBusy] = useState(false);

  const productCount = products.length;
  const soldOutCount = products.filter((product) => product.isSoldOut).length;
  const sellingCount = productCount - soldOutCount;
  const pricedCount = products.filter((product) => product.basePrice > 0).length;

  async function handleDuplicate() {
    setBusy(true);
    try {
      const result = await duplicateCategoryAction(categoryId);
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success('Categoria duplicada. A cópia está oculta até você revisar.');
      navigate(categoryHref(result.data.id), { refresh: true });
    } finally {
      setBusy(false);
    }
  }

  async function setAllSoldOut(isSoldOut: boolean) {
    setBusy(true);
    try {
      const result = await setCategoryProductsSoldOutAction(categoryId, isSoldOut);
      if (!result.success) {
        toast.error(result.error.message);
        return false;
      }
      const count = result.data.updated;
      toast.success(
        isSoldOut
          ? `${count === 1 ? '1 produto marcado' : `${count} produtos marcados`} como esgotado.`
          : `${count === 1 ? '1 produto voltou' : `${count} produtos voltaram`} a ser vendido.`,
      );
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function handleArchive() {
    const result = await archiveCategoryAction(categoryId);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success('Categoria arquivada.');
    if (onCategoryPage) navigate('/dashboard/catalog/categories', { refresh: true });
    else router.refresh();
    return true;
  }

  const showPrice = canManageCatalog && pricedCount > 0;
  const showSoldOut = canManageAvailability && sellingCount > 0;
  const showResume = canManageAvailability && soldOutCount > 0;
  const hasBulkGroup = showPrice || showSoldOut || showResume;

  function openDialog(next: CategoryMenuDialog) {
    // Deixa o menu fechar antes de abrir o diálogo, para o foco voltar certo.
    window.setTimeout(() => setDialog(next), 0);
  }

  const plural = (count: number, one: string, many: string) =>
    `${count} ${count === 1 ? one : many}`;
  const entries: MenuEntry[] = [];
  if (canManageCatalog && !onCategoryPage) {
    entries.push(
      { key: 'edit', label: 'Editar categoria', icon: Pencil, href: categoryHref(categoryId) },
      {
        key: 'schedule',
        label: 'Dias e horários',
        icon: Clock,
        href: categoryHref(categoryId, 'disponibilidade'),
      },
    );
  }
  if (hasBulkGroup) {
    if (showPrice) {
      entries.push({
        key: 'price',
        label: 'Reajustar preços',
        icon: Percent,
        section: 'bulk',
        onSelect: () => openDialog('price'),
      });
    }
    if (showSoldOut) {
      entries.push({
        key: 'sold-out',
        label: 'Marcar todos como esgotados',
        icon: PauseCircle,
        section: 'bulk',
        onSelect: () => openDialog('soldOut'),
      });
    }
    if (showResume) {
      entries.push({
        key: 'resume',
        label: 'Voltar a vender',
        icon: PlayCircle,
        section: 'bulk',
        badge: plural(soldOutCount, 'esgotado', 'esgotados'),
        onSelect: () => void setAllSoldOut(false),
      });
    }
  }
  if (canManageCatalog) {
    entries.push({
      key: 'duplicate',
      label: 'Duplicar com os produtos',
      icon: Copy,
      section: 'end',
      onSelect: () => void handleDuplicate(),
    });
  }
  if (canArchiveCatalog) {
    entries.push({
      key: 'archive',
      label: 'Arquivar categoria',
      icon: Archive,
      section: 'end',
      destructive: true,
      onSelect: () => openDialog('archive'),
    });
  }

  const label = triggerLabel ?? `Ações da categoria ${categoryName}`;
  const triggerClass = cn(
    'text-text-secondary hover:bg-surface-secondary focus-visible:ring-brand-500 flex size-11 shrink-0 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50',
    bordered && 'xl:border-border xl:bg-surface xl:border',
  );
  const triggerIcon = busy ? (
    <Loader2 className="size-5 animate-spin" aria-hidden="true" />
  ) : (
    <MoreHorizontal className="size-5" aria-hidden="true" />
  );
  const mainEntries = entries.filter((entry) => !entry.section);
  const bulkEntries = entries.filter((entry) => entry.section === 'bulk');
  const endEntries = entries.filter((entry) => entry.section === 'end');

  return (
    <>
      {isMobile ? (
        // Celular: folha de baixo, com o nome e a contagem no topo.
        <Dialog.Root open={sheetOpen} onOpenChange={setSheetOpen}>
          <Dialog.Trigger
            aria-label={label}
            disabled={busy || isNavigating}
            className={triggerClass}
          >
            {triggerIcon}
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="data-[state=open]:animate-fade fixed inset-0 z-40 bg-[rgb(28_25_21/0.5)] dark:bg-black/60" />
            <Dialog.Content
              aria-describedby={undefined}
              className="bg-surface fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-[0.875rem] pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgb(0_0_0/0.2)] focus:outline-none data-[state=open]:animate-[order-details-sheet-in_260ms_var(--ease-out)_both]"
            >
              <div
                className="bg-border mx-auto mb-1 h-[5px] w-10 rounded-full"
                aria-hidden="true"
              />
              <div className="flex items-center gap-2 py-1 pr-2 pl-4">
                <Dialog.Title className="text-text-primary min-w-0 flex-1 text-[1.0625rem] font-bold break-words">
                  {categoryName} · {plural(productCount, 'produto', 'produtos')}
                </Dialog.Title>
                <Dialog.Close
                  aria-label="Fechar"
                  className="bg-surface-tertiary text-text-secondary focus-visible:ring-brand-500 flex size-11 shrink-0 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none"
                >
                  <X className="size-5" aria-hidden="true" />
                </Dialog.Close>
              </div>
              <nav aria-label={`Ações da categoria ${categoryName}`}>
                {mainEntries.map((entry) => (
                  <SheetEntry key={entry.key} entry={entry} onDone={() => setSheetOpen(false)} />
                ))}
                {bulkEntries.length > 0 ? (
                  <>
                    <h3 className="text-text-muted px-4 pt-3.5 pb-1 text-xs font-bold">
                      Todos os produtos da categoria
                    </h3>
                    {bulkEntries.map((entry) => (
                      <SheetEntry
                        key={entry.key}
                        entry={entry}
                        onDone={() => setSheetOpen(false)}
                      />
                    ))}
                  </>
                ) : null}
                {endEntries.length > 0 ? (
                  <>
                    <div className="my-1 h-px bg-[rgb(28_25_21/0.07)] dark:bg-white/[0.07]" />
                    {endEntries.map((entry) => (
                      <SheetEntry
                        key={entry.key}
                        entry={entry}
                        onDone={() => setSheetOpen(false)}
                      />
                    ))}
                  </>
                ) : null}
              </nav>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={label}
            disabled={busy || isNavigating}
            className={triggerClass}
          >
            {triggerIcon}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            {mainEntries.map((entry) => (
              <MenuEntryItem key={entry.key} entry={entry} />
            ))}
            {bulkEntries.length > 0 ? (
              <>
                {mainEntries.length > 0 ? <DropdownMenuSeparator /> : null}
                <DropdownMenuLabel className="text-text-muted text-xs font-medium">
                  Todos os produtos da categoria
                </DropdownMenuLabel>
                {bulkEntries.map((entry) => (
                  <MenuEntryItem key={entry.key} entry={entry} />
                ))}
              </>
            ) : null}
            {endEntries.map((entry) => (
              <Fragment key={entry.key}>
                <DropdownMenuSeparator />
                <MenuEntryItem entry={entry} />
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {showPrice ? (
        <BulkPriceTool
          open={dialog === 'price'}
          onOpenChange={(open) => setDialog(open ? 'price' : null)}
          categories={[{ id: categoryId, name: categoryName }]}
          lockedCategory={{ id: categoryId, name: categoryName }}
          products={products.map((product) => ({
            name: product.name,
            basePrice: product.basePrice,
            category: { id: categoryId },
          }))}
        />
      ) : null}
      {showSoldOut ? (
        <ConfirmDialog
          open={dialog === 'soldOut'}
          onOpenChange={(open) => setDialog(open ? 'soldOut' : null)}
          title={`Esgotar tudo em "${categoryName}"?`}
          description={`${sellingCount === 1 ? 'O produto continua' : `Os ${sellingCount} produtos continuam`} no cardápio com o aviso "Esgotado" e ninguém consegue pedir. Para voltar, use "Voltar a vender" neste mesmo menu.`}
          confirmLabel="Marcar como esgotados"
          pendingLabel="Marcando…"
          onConfirm={() => setAllSoldOut(true)}
        />
      ) : null}
      {canArchiveCatalog ? (
        <ConfirmDialog
          open={dialog === 'archive'}
          onOpenChange={(open) => setDialog(open ? 'archive' : null)}
          title={`Arquivar "${categoryName}"?`}
          description={
            productCount === 0
              ? 'A categoria sai do cardápio. Você pode restaurar em Arquivados.'
              : `A categoria e ${productCount === 1 ? 'o produto dela saem' : `os ${productCount} produtos dela saem`} do cardápio. Nada é excluído: você restaura em Arquivados.`
          }
          confirmLabel="Arquivar categoria"
          pendingLabel="Arquivando…"
          destructive
          onConfirm={handleArchive}
        />
      ) : null}
    </>
  );
}

/** "+ Produto" já dentro da categoria. */
export function AddProductToCategoryButton({
  categoryId,
  categoryName,
  label = 'Produto',
}: {
  categoryId: string;
  categoryName: string;
  label?: string;
}) {
  return (
    <Button asChild variant="outline" size="sm">
      <Link href={newProductHref(categoryId)} aria-label={`Adicionar produto em ${categoryName}`}>
        <Plus aria-hidden="true" />
        {label}
      </Link>
    </Button>
  );
}
