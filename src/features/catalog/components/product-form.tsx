'use client';

import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AiWritingAssist } from '@/features/ai/components/ai-writing-assist';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  createProductAction,
  updateProductAction,
  archiveProductAction,
  setProductAvailabilityAction,
} from '@/features/catalog/actions';
import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { PriceInput } from '@/components/shared/price-input';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useEffect, useRef, useState } from 'react';
import { Copy, ImagePlus, Loader2, X } from 'lucide-react';
import { duplicateProductAction } from '@/features/catalog/catalog-tools-actions';
import { IMAGE_ACCEPT, uploadTenantImage } from '@/features/assets/prepare-image';
import { PRODUCT_TAGS, PRODUCT_TAG_LABELS, type ProductTag } from '@/domain/catalog/product-tags';

interface Category {
  id: string;
  name: string;
}

interface ProductFormProps {
  categories: Category[];
  product?: {
    id: string;
    categoryId: string;
    name: string;
    description: string | null;
    basePrice: number;
    isAvailable: boolean;
    isFeatured: boolean;
    isSoldOut: boolean;
    allowNotes: boolean;
    tags?: ProductTag[];
    servesPeople?: number | null;
    sortOrder: number;
    version: number;
    archivedAt: Date | null;
  };
  /** Categoria já escolhida ao criar a partir de uma categoria. */
  defaultCategoryId?: string;
  /** Nome sugerido para um produto novo. */
  defaultName?: string;
}

export function ProductForm({
  categories,
  product,
  defaultCategoryId,
  defaultName,
}: ProductFormProps) {
  const router = useRouter();
  const isEditing = !!product;
  const [error, setError] = useState<string | null>(null);
  const [isSoldOut, setIsSoldOut] = useState(product?.isSoldOut ?? false);
  const [isAvailableOptimistic, setIsAvailableOptimistic] = useState(product?.isAvailable ?? true);
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? defaultCategoryId ?? '');
  const isConcurrencyError = error?.includes('foi alterado por outro usuário');
  const [tags, setTags] = useState<ProductTag[]>(product?.tags ?? []);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [pendingPreview, setPendingPreview] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);

  useEffect(
    () => () => {
      if (pendingPreview) URL.revokeObjectURL(pendingPreview);
    },
    [pendingPreview],
  );

  function handlePickImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPendingImage(file);
    setPendingPreview(URL.createObjectURL(file));
  }

  function clearPendingImage() {
    setPendingImage(null);
    setPendingPreview(null);
  }

  function toggleTag(tag: ProductTag) {
    setTags((current) =>
      current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag],
    );
  }

  async function handleDuplicate() {
    if (!product) return;
    setDuplicating(true);
    const result = await duplicateProductAction(product.id);
    setDuplicating(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    toast.success('Cópia criada. Ela fica oculta até você revisar e mostrar no cardápio.');
    router.push(`/dashboard/catalog/products/${result.data.id}/edit`);
    router.refresh();
  }

  async function handleSubmit(formData: FormData) {
    setError(null);
    const result = isEditing
      ? await updateProductAction(product.id, formData)
      : await createProductAction(formData);

    if (result.success) {
      toast.success(isEditing ? 'Produto atualizado!' : 'Produto criado!');
      const createdProduct =
        typeof result.data === 'object' && result.data !== null && 'id' in result.data
          ? result.data
          : null;
      if (createdProduct && pendingImage) {
        try {
          await uploadTenantImage(
            pendingImage,
            { productId: createdProduct.id },
            `Imagem de ${String(formData.get('name') ?? '')}`,
          );
        } catch (uploadError) {
          toast.error(
            uploadError instanceof Error
              ? `Produto criado, mas a foto não subiu: ${uploadError.message}`
              : 'Produto criado, mas a foto não subiu. Tente de novo na edição.',
          );
        }
      }
      router.push(
        createdProduct
          ? `/dashboard/catalog/products/${createdProduct.id}/edit`
          : '/dashboard/catalog',
      );
      router.refresh();
    } else {
      setError(result.error.message);
      if (result.error.code === 'CONCURRENCY_CONFLICT') {
        toast.error('Conflito de edição simultânea. Recarregue a página.');
      } else {
        toast.error(result.error.message);
      }
    }
  }

  async function handleArchive() {
    if (!product) return false;
    const result = await archiveProductAction(product.id);
    if (result.success) {
      toast.success('Produto arquivado!');
      router.push('/dashboard/catalog');
      router.refresh();
      return true;
    } else {
      toast.error(result.error.message);
      return false;
    }
  }

  async function handleToggleSoldOut() {
    if (!product) return;
    const newSoldOut = !isSoldOut;
    setIsSoldOut(newSoldOut);
    const result = await setProductAvailabilityAction(product.id, { isSoldOut: newSoldOut });
    if (!result.success) {
      setIsSoldOut(!newSoldOut); // reverter
      toast.error(result.error.message);
    } else {
      toast.success(
        newSoldOut ? 'Produto marcado como esgotado.' : 'Produto disponível novamente.',
      );
      router.refresh();
    }
  }

  async function handleToggleAvailable() {
    if (!product) return;
    const newAvailable = !isAvailableOptimistic;
    setIsAvailableOptimistic(newAvailable);
    const result = await setProductAvailabilityAction(product.id, { isAvailable: newAvailable });
    if (!result.success) {
      setIsAvailableOptimistic(!newAvailable); // reverter
      toast.error(result.error.message);
    } else {
      toast.success(
        newAvailable ? 'Produto marcado como disponível.' : 'Produto marcado como indisponível.',
      );
      router.refresh();
    }
  }

  return (
    <PreservingForm action={handleSubmit} className="space-y-4">
      <FormMessage
        message={error}
        action={
          isConcurrencyError ? (
            <Button type="button" variant="outline" size="sm" onClick={() => router.refresh()}>
              Recarregar
            </Button>
          ) : undefined
        }
      />

      {/* Versão para controle de concorrência otimista */}
      {isEditing && <input type="hidden" name="version" value={product.version} />}

      {/* Status rápido — disponível fora do form para ATTENDANT */}
      {isEditing && (
        <div className="border-border bg-surface-secondary flex flex-wrap gap-2 rounded-lg border p-3">
          <button
            type="button"
            onClick={handleToggleAvailable}
            className={`flex min-h-11 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              isAvailableOptimistic
                ? 'bg-success text-white'
                : 'bg-surface text-text-secondary border-border hover:bg-surface-secondary border'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${isAvailableOptimistic ? 'bg-white' : 'bg-text-tertiary'}`}
            />
            {isAvailableOptimistic ? 'Disponível' : 'Indisponível'}
          </button>
          <button
            type="button"
            onClick={handleToggleSoldOut}
            className={`flex min-h-11 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              isSoldOut
                ? 'bg-warning text-white'
                : 'bg-surface text-text-secondary border-border hover:bg-surface-secondary border'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${isSoldOut ? 'bg-white' : 'bg-text-tertiary'}`}
            />
            {isSoldOut ? 'Esgotado' : 'Em estoque'}
          </button>
        </div>
      )}

      {!isEditing && (
        <div className="space-y-2">
          <p className="text-text-primary text-sm font-medium">Foto do produto (opcional)</p>
          {pendingPreview ? (
            <div className="border-border relative h-40 w-full overflow-hidden rounded-xl border">
              {/* Prévia local do arquivo escolhido. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={pendingPreview}
                alt="Prévia da foto"
                className="h-full w-full object-cover"
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="absolute top-2 right-2"
                onClick={clearPendingImage}
              >
                <X className="h-4 w-4" /> Tirar foto
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="border-border text-text-secondary hover:border-brand-400 hover:text-brand-600 flex h-28 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed text-sm transition-colors"
            >
              <ImagePlus className="h-6 w-6" aria-hidden="true" />
              <span className="font-medium">Adicionar foto</span>
              <span className="text-xs">Fotos do celular são reduzidas sozinhas.</span>
            </button>
          )}
          <input
            ref={imageInputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            className="hidden"
            aria-label="Selecionar foto do produto"
            onChange={handlePickImage}
          />
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="categoryId">Categoria</Label>
        <select
          id="categoryId"
          name="categoryId"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          required
          className="border-border bg-surface text-text-primary focus-visible:ring-brand-500 flex h-11 w-full rounded-lg border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <option value="">Selecione...</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="name">Nome</Label>
        <Input
          id="name"
          name="name"
          defaultValue={product?.name ?? defaultName ?? ''}
          required
          placeholder="Ex: X-Burguer Clássico"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Descrição</Label>
        <Textarea
          id="description"
          name="description"
          defaultValue={product?.description ?? ''}
          rows={2}
          placeholder="Ingredientes, detalhes..."
        />
        <AiWritingAssist
          kind="PRODUCT_DESCRIPTION"
          targetId="description"
          nameId="name"
          extraIds={['categoryId']}
        />
      </div>

      <input type="hidden" name="sortOrder" value={product?.sortOrder ?? 0} />
      <div className="max-w-xs space-y-2">
        <Label htmlFor="basePrice">Preço</Label>
        <PriceInput
          id="basePrice"
          name="basePrice"
          defaultPrice={(product?.basePrice ?? 0) / 100}
          required
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-text-primary text-sm font-medium">Etiquetas (opcional)</legend>
        <input type="hidden" name="tags" value={tags.join(',')} />
        <div className="flex flex-wrap gap-2">
          {PRODUCT_TAGS.map((tag) => {
            const active = tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                onClick={() => toggleTag(tag)}
                className={`min-h-11 rounded-full border px-3 text-sm font-medium transition-colors ${
                  active
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-border text-text-secondary hover:bg-surface-secondary'
                }`}
              >
                {PRODUCT_TAG_LABELS[tag]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="max-w-xs space-y-2">
        <Label htmlFor="servesPeople">Serve quantas pessoas? (opcional)</Label>
        <Input
          id="servesPeople"
          name="servesPeople"
          type="number"
          inputMode="numeric"
          min={1}
          max={50}
          defaultValue={product?.servesPeople ?? ''}
          placeholder="Ex: 2"
        />
      </div>

      <div className="space-y-3">
        <div className="border-border flex items-center justify-between rounded-lg border p-3">
          <div className="space-y-0.5">
            <Label htmlFor="isAvailable">Visível no cardápio</Label>
            <p className="text-text-secondary text-xs">
              Quando desativado, o produto fica oculto para clientes
            </p>
          </div>
          <input type="hidden" name="isAvailable" value="false" />
          <Switch
            id="isAvailable"
            name="isAvailable"
            checked={isAvailableOptimistic}
            onCheckedChange={setIsAvailableOptimistic}
            value="true"
          />
        </div>
        <div className="border-border flex items-center justify-between rounded-lg border p-3">
          <div className="space-y-0.5">
            <Label htmlFor="isFeatured">Destaque</Label>
            <p className="text-text-secondary text-xs">
              Produtos em destaque aparecem no topo do cardápio
            </p>
          </div>
          <input type="hidden" name="isFeatured" value="false" />
          <Switch
            id="isFeatured"
            name="isFeatured"
            defaultChecked={product?.isFeatured ?? false}
            value="true"
          />
        </div>
        <div className="border-border flex items-center justify-between rounded-lg border p-3">
          <div className="space-y-0.5">
            <Label htmlFor="allowNotes">Aceita observações</Label>
            <p className="text-text-secondary text-xs">
              O cliente pode escrever uma observação para este item
            </p>
          </div>
          <input type="hidden" name="allowNotes" value="false" />
          <Switch
            id="allowNotes"
            name="allowNotes"
            defaultChecked={product?.allowNotes ?? true}
            value="true"
          />
        </div>
      </div>

      <div className="flex items-center justify-between pt-4">
        {isEditing ? (
          <div className="flex items-center gap-1">
            <ConfirmDialog
              title={`Arquivar "${product.name}"?`}
              description="O produto ficará oculto do cardápio. Os adicionais não serão excluídos e você poderá restaurar depois."
              confirmLabel="Arquivar produto"
              destructive
              onConfirm={handleArchive}
              trigger={
                <Button
                  type="button"
                  variant="ghost"
                  className="text-error hover:bg-error-light hover:text-error"
                >
                  Arquivar
                </Button>
              }
            />
            <Button type="button" variant="ghost" onClick={handleDuplicate} disabled={duplicating}>
              {duplicating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              Duplicar
            </Button>
          </div>
        ) : (
          <div />
        )}
        <FormSubmitButton>{isEditing ? 'Salvar produto' : 'Criar produto'}</FormSubmitButton>
      </div>
    </PreservingForm>
  );
}
