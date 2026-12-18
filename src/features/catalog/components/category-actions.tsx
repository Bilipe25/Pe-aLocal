'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Clock, Copy, MoreHorizontal, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { archiveCategoryAction, setCategoryActiveAction } from '@/features/catalog/actions';
import { duplicateCategoryAction } from '@/features/catalog/catalog-tools-actions';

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

/** Menu ⋯ da categoria: abrir, horário, duplicar e arquivar. */
export function CategoryMenu({
  categoryId,
  categoryName,
  productCount,
  canManageCatalog,
  canArchiveCatalog,
}: {
  categoryId: string;
  categoryName: string;
  productCount: number;
  canManageCatalog: boolean;
  canArchiveCatalog: boolean;
}) {
  const router = useRouter();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [duplicating, setDuplicating] = useState(false);

  async function handleDuplicate() {
    setDuplicating(true);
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
      setDuplicating(false);
    }
  }

  async function handleArchive() {
    const result = await archiveCategoryAction(categoryId);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success('Categoria arquivada.');
    router.refresh();
    return true;
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={duplicating}
            aria-label={`Mais ações da categoria ${categoryName}`}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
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
          {canManageCatalog ? (
            <DropdownMenuItem onSelect={() => void handleDuplicate()}>
              <Copy aria-hidden="true" /> Duplicar com os produtos
            </DropdownMenuItem>
          ) : null}
          {canArchiveCatalog ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setArchiveOpen(true)}>
                <Archive aria-hidden="true" /> Arquivar
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {canArchiveCatalog ? (
        <ConfirmDialog
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          title={`Arquivar "${categoryName}"?`}
          description={
            productCount > 0
              ? `A categoria e os ${productCount === 1 ? 'seu produto' : `${productCount} produtos`} dela saem do cardápio. Nada é excluído: você restaura em Arquivados.`
              : 'A categoria sai do cardápio. Você pode restaurar em Arquivados.'
          }
          confirmLabel="Arquivar categoria"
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
