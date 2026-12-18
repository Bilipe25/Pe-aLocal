'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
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
} from 'lucide-react';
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
}: {
  categoryId: string;
  categoryName: string;
  products: CategoryMenuProduct[];
  canManageCatalog: boolean;
  canManageAvailability?: boolean;
  canArchiveCatalog: boolean;
  onCategoryPage?: boolean;
}) {
  const router = useRouter();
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
      router.push(categoryHref(result.data.id));
      router.refresh();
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
    if (onCategoryPage) router.push('/dashboard/catalog/categories');
    router.refresh();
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

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={busy}
            aria-label={`Mais ações da categoria ${categoryName}`}
          >
            {busy ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <MoreHorizontal aria-hidden="true" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {canManageCatalog && !onCategoryPage ? (
            <>
              <DropdownMenuItem asChild>
                <Link href={categoryHref(categoryId)}>
                  <Pencil aria-hidden="true" /> Editar categoria
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={categoryHref(categoryId, 'disponibilidade')}>
                  <Clock aria-hidden="true" /> Dias e horários
                </Link>
              </DropdownMenuItem>
            </>
          ) : null}
          {hasBulkGroup ? (
            <>
              {canManageCatalog && !onCategoryPage ? <DropdownMenuSeparator /> : null}
              <DropdownMenuLabel className="text-text-muted text-xs font-medium">
                Todos os produtos da categoria
              </DropdownMenuLabel>
              {showPrice ? (
                <DropdownMenuItem onSelect={() => openDialog('price')}>
                  <Percent aria-hidden="true" /> Reajustar preços
                </DropdownMenuItem>
              ) : null}
              {showSoldOut ? (
                <DropdownMenuItem onSelect={() => openDialog('soldOut')}>
                  <PauseCircle aria-hidden="true" /> Marcar como esgotados
                </DropdownMenuItem>
              ) : null}
              {showResume ? (
                <DropdownMenuItem onSelect={() => void setAllSoldOut(false)}>
                  <PlayCircle aria-hidden="true" />
                  Voltar a vender
                  <span className="text-text-muted ml-auto font-mono text-xs">{soldOutCount}</span>
                </DropdownMenuItem>
              ) : null}
            </>
          ) : null}
          {canManageCatalog ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void handleDuplicate()}>
                <Copy aria-hidden="true" /> Duplicar com os produtos
              </DropdownMenuItem>
            </>
          ) : null}
          {canArchiveCatalog ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => openDialog('archive')}>
                <Archive aria-hidden="true" /> Arquivar categoria
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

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
