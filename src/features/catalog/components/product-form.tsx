'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  Archive,
  ArrowLeft,
  ChevronDown,
  Copy,
  ImagePlus,
  Loader2,
  MoreHorizontal,
  X,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FormMessage } from '@/components/shared/form-message';
import { PreservingForm } from '@/components/shared/preserving-form';
import { AiWritingAssist } from '@/features/ai/components/ai-writing-assist';
import {
  archiveProductAction,
  createProductAction,
  setProductAvailabilityAction,
  updateProductAction,
} from '@/features/catalog/actions';
import { duplicateProductAction } from '@/features/catalog/catalog-tools-actions';
import { IMAGE_ACCEPT, uploadTenantImage } from '@/features/assets/prepare-image';
import {
  getProductAvailabilityState,
  PRODUCT_AVAILABILITY_OPTIONS,
  type ProductAvailabilityState,
} from '@/domain/catalog/product-availability';
import { PRODUCT_TAGS, PRODUCT_TAG_LABELS, type ProductTag } from '@/domain/catalog/product-tags';
import { cn } from '@/lib/utils';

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
  /** Foto do produto já salvo (envio na hora). */
  imageSlot?: ReactNode;
  /** Grupos de adicionais do produto já salvo. */
  addons?: ReactNode;
  addonsCount?: number;
}

type Tab = 'dados' | 'adicionais';

const fieldBox =
  'border-border bg-surface text-text-primary focus-within:border-brand-500! flex h-12 items-center gap-2 rounded-[0.625rem] border px-3.5';
const fieldInput =
  'placeholder:text-text-muted min-w-0 flex-1 bg-transparent text-[0.9375rem] outline-none!';
const labelText = 'text-text-primary text-sm font-semibold';

function Card({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-border bg-surface rounded-[0.875rem] border p-4 xl:p-5">
      <div className="mb-3 flex min-h-6 items-center gap-2">
        <h3 className="text-text-primary flex-1 text-base font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function SwitchRow({
  name,
  label,
  description,
  checked,
  onChange,
}: {
  name: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex min-h-16 items-center gap-3 border-t border-[rgb(28_25_21/0.07)]! py-2.5 dark:border-white/[0.07]!">
      <div className="min-w-0 flex-1">
        <p className="text-text-primary text-[0.9375rem] font-semibold">{label}</p>
        <p className="text-text-secondary text-[0.8125rem]">{description}</p>
      </div>
      <input type="hidden" name={name} value={checked ? 'true' : 'false'} />
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className="focus-visible:ring-brand-500 flex h-11 w-14 shrink-0 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
      >
        <span
          className={cn(
            'flex h-[1.625rem] w-11 items-center rounded-full p-[3px] transition-colors duration-150',
            checked ? 'bg-[#276B43] dark:bg-[#3E9B66]' : 'bg-[#8A8176] dark:bg-[#746B60]',
          )}
          aria-hidden="true"
        >
          <span
            className={cn(
              'size-5 rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.3)] transition-transform duration-150',
              checked && 'translate-x-[1.125rem]',
            )}
          />
        </span>
      </button>
    </div>
  );
}

function AvailabilityCard({
  value,
  onChange,
}: {
  value: ProductAvailabilityState;
  onChange: (value: ProductAvailabilityState) => void;
}) {
  const current = PRODUCT_AVAILABILITY_OPTIONS.find((option) => option.value === value);
  return (
    <Card title="Disponibilidade">
      <div
        role="radiogroup"
        aria-label="Disponibilidade"
        className="bg-surface-tertiary flex gap-0.5 rounded-[0.625rem] p-[3px]"
      >
        {PRODUCT_AVAILABILITY_OPTIONS.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(option.value)}
              className={cn(
                'focus-visible:ring-brand-500 flex h-11 flex-1 items-center justify-center rounded-lg border text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none',
                selected
                  ? 'bg-surface text-text-primary border-border! shadow-[0_1px_2px_rgb(0_0_0/0.12)]'
                  : 'text-text-secondary hover:text-text-primary border-transparent!',
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      <p className="text-text-secondary mt-2.5 text-[0.8125rem]">{current?.description}</p>
    </Card>
  );
}

export function ProductForm({
  categories,
  product,
  defaultCategoryId,
  defaultName,
  imageSlot,
  addons,
  addonsCount = 0,
}: ProductFormProps) {
  const router = useRouter();
  const formId = useId();
  const isEditing = !!product;
  const initialAvailability: ProductAvailabilityState = product
    ? getProductAvailabilityState(product)
    : 'on-sale';

  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('dados');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  // Trocar a chave remonta os campos: "Descartar" volta tudo ao salvo.
  const [resetKey, setResetKey] = useState(0);
  const [availability, setAvailability] = useState(initialAvailability);
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? defaultCategoryId ?? '');
  const [tags, setTags] = useState<ProductTag[]>(product?.tags ?? []);
  const [isFeatured, setIsFeatured] = useState(product?.isFeatured ?? false);
  const [allowNotes, setAllowNotes] = useState(product?.allowNotes ?? true);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [pendingPreview, setPendingPreview] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const isConcurrencyError = error?.includes('foi alterado por outro usuário');
  const categoryName = categories.find((category) => category.id === categoryId)?.name;

  useEffect(
    () => () => {
      if (pendingPreview) URL.revokeObjectURL(pendingPreview);
    },
    [pendingPreview],
  );

  // Avisa antes de sair da página com alterações não salvas.
  useEffect(() => {
    if (!dirty || !isEditing) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty, isEditing]);

  function change<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setDirty(true);
    };
  }

  function discard() {
    setAvailability(initialAvailability);
    setCategoryId(product?.categoryId ?? defaultCategoryId ?? '');
    setTags(product?.tags ?? []);
    setIsFeatured(product?.isFeatured ?? false);
    setAllowNotes(product?.allowNotes ?? true);
    setError(null);
    setResetKey((key) => key + 1);
    setDirty(false);
  }

  function handlePickImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPendingImage(file);
    setPendingPreview(URL.createObjectURL(file));
  }

  function toggleTag(tag: ProductTag) {
    setTags((current) =>
      current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag],
    );
    setDirty(true);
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

  async function handleArchive() {
    if (!product) return false;
    const result = await archiveProductAction(product.id);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success('Produto arquivado!');
    router.push('/dashboard/catalog');
    router.refresh();
    return true;
  }

  async function handleSubmit(formData: FormData) {
    setError(null);
    setSaving(true);
    try {
      const result = isEditing
        ? await updateProductAction(product.id, formData)
        : await createProductAction(formData);

      if (!result.success) {
        setError(result.error.message);
        toast.error(
          result.error.code === 'CONCURRENCY_CONFLICT'
            ? 'Conflito de edição simultânea. Recarregue a página.'
            : result.error.message,
        );
        return;
      }

      const createdProduct =
        typeof result.data === 'object' && result.data !== null && 'id' in result.data
          ? (result.data as { id: string })
          : null;
      const productId = product?.id ?? createdProduct?.id;

      // "Esgotado" não vai no formulário: grava depois, com a ação própria.
      const wantsSoldOut = availability === 'sold-out';
      const wasSoldOut = product?.isSoldOut ?? false;
      if (productId && wantsSoldOut !== wasSoldOut && availability !== 'paused') {
        const availabilityResult = await setProductAvailabilityAction(productId, {
          isSoldOut: wantsSoldOut,
        });
        if (!availabilityResult.success) toast.error(availabilityResult.error.message);
      }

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

      toast.success(isEditing ? 'Produto salvo.' : 'Produto criado!');
      setDirty(false);
      if (createdProduct) router.push(`/dashboard/catalog/products/${createdProduct.id}/edit`);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  const saveLabel = isEditing ? 'Salvar produto' : 'Criar produto';
  const saveButton = (className?: string) => (
    <Button type="submit" form={formId} disabled={saving} className={className}>
      {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      {saveLabel}
    </Button>
  );

  const availabilityInput = (
    <input
      type="hidden"
      name="isAvailable"
      value={availability === 'paused' ? 'false' : 'true'}
    />
  );

  return (
    <div className={cn(isEditing && 'pb-24 xl:pb-0')}>
      {isEditing ? (
        <div className="-mx-2 flex items-start gap-0.5 pb-1.5 xl:mx-0 xl:items-center xl:gap-2 xl:pb-5">
          <Link
            href="/dashboard/catalog"
            aria-label="Voltar"
            className="text-text-secondary hover:bg-surface-secondary focus-visible:ring-brand-500 flex size-11 shrink-0 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none"
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="text-text-secondary text-[0.8125rem] xl:text-sm">
              <span className="hidden xl:inline">Produtos › </span>
              {categoryName}
            </p>
            <h1 className="font-display text-text-primary text-[1.75rem] leading-tight font-semibold break-words xl:text-4xl">
              {product.name}
            </h1>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Mais ações do produto: duplicar, arquivar"
              className="text-text-secondary hover:bg-surface-secondary focus-visible:ring-brand-500 xl:border-border xl:bg-surface flex size-11 shrink-0 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none xl:border"
            >
              {duplicating ? (
                <Loader2 className="size-5 animate-spin" aria-hidden="true" />
              ) : (
                <MoreHorizontal className="size-5" aria-hidden="true" />
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={() => void handleDuplicate()}>
                <Copy aria-hidden="true" /> Duplicar
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-error focus:text-error"
                onSelect={() => setArchiveOpen(true)}
              >
                <Archive aria-hidden="true" /> Arquivar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="hidden xl:block">{saveButton('h-11 px-4 text-[0.9375rem]')}</div>
          <ConfirmDialog
            open={archiveOpen}
            onOpenChange={setArchiveOpen}
            title={`Arquivar "${product.name}"?`}
            description="O produto sai do cardápio. Os adicionais continuam guardados e você pode restaurar depois em Arquivados."
            confirmLabel="Arquivar produto"
            destructive
            onConfirm={handleArchive}
          />
        </div>
      ) : null}

      {/* Celular: abas Dados e Adicionais. No computador ficam lado a lado. */}
      {addons ? (
        <div
          role="tablist"
          aria-label="Partes do produto"
          className="border-border -mx-4 mb-3 flex border-b px-4 sm:-mx-6 sm:px-6 xl:hidden"
        >
          {(
            [
              ['dados', 'Dados'],
              ['adicionais', 'Adicionais'],
            ] as const
          ).map(([value, label]) => {
            const selected = tab === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setTab(value)}
                className={cn(
                  'focus-visible:ring-brand-500 -mb-px flex h-12 flex-1 items-center justify-center gap-1 border-b-2 text-[0.9375rem] font-semibold focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
                  selected
                    ? 'border-brand-500! text-text-primary'
                    : 'text-text-secondary border-transparent!',
                )}
              >
                {label}
                {value === 'adicionais' ? (
                  <span className="bg-surface-tertiary text-text-secondary rounded-full px-[7px] py-px text-xs font-semibold">
                    {addonsCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] xl:items-start xl:gap-6">
        <div className={cn(tab !== 'dados' && 'max-xl:hidden')}>
          <PreservingForm
            key={resetKey}
            id={formId}
            action={handleSubmit}
            onChange={() => setDirty(true)}
            className="flex flex-col gap-3 xl:gap-4"
          >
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
            {isEditing ? <input type="hidden" name="version" value={product.version} /> : null}
            <input type="hidden" name="sortOrder" value={product?.sortOrder ?? 0} />
            {availabilityInput}

            {imageSlot ?? (
              <section
                aria-label="Foto do produto"
                className="border-border bg-surface relative overflow-hidden rounded-[0.875rem] border"
              >
                {pendingPreview ? (
                  <div className="relative h-[11.875rem] w-full xl:h-60">
                    {/* Prévia local do arquivo escolhido. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={pendingPreview}
                      alt="Prévia da foto"
                      className="h-full w-full object-cover"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="bg-surface absolute bottom-2.5 left-2.5 h-11"
                      onClick={() => {
                        setPendingImage(null);
                        setPendingPreview(null);
                      }}
                    >
                      <X aria-hidden="true" /> Tirar foto
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="text-text-secondary hover:bg-surface-secondary hover:text-brand-700 flex h-36 w-full flex-col items-center justify-center gap-2 transition-colors"
                  >
                    <ImagePlus className="h-7 w-7" aria-hidden="true" />
                    <span className="text-text-primary text-[0.9375rem] font-semibold">
                      Adicionar foto (opcional)
                    </span>
                    <span className="text-[0.8125rem]">Fotos do celular são reduzidas sozinhas.</span>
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
              </section>
            )}

            {/* No celular a disponibilidade fica aqui; no computador, na coluna da direita. */}
            <div className="xl:hidden">
              <AvailabilityCard value={availability} onChange={change(setAvailability)} />
            </div>

            <Card title="Dados">
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${formId}-name`} className={labelText}>
                    Nome
                  </label>
                  <span className={fieldBox}>
                    <input
                      id={`${formId}-name`}
                      name="name"
                      defaultValue={product?.name ?? defaultName ?? ''}
                      required
                      placeholder="Ex.: X-Burguer Clássico"
                      className={fieldInput}
                    />
                  </span>
                </div>
                <div className="flex flex-col gap-4 xl:flex-row xl:gap-3">
                  <div className="flex flex-col gap-1.5 xl:w-[60%]">
                    <label htmlFor={`${formId}-category`} className={labelText}>
                      Categoria
                    </label>
                    <span className={cn(fieldBox, 'relative pr-3')}>
                      <select
                        id={`${formId}-category`}
                        name="categoryId"
                        value={categoryId}
                        onChange={(event) => setCategoryId(event.target.value)}
                        required
                        className={cn(fieldInput, 'h-full cursor-pointer appearance-none pr-6')}
                      >
                        <option value="">Selecione…</option>
                        {categories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="text-text-secondary pointer-events-none absolute right-3 size-[1.125rem]"
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                  <div className="flex w-[60%] flex-col gap-1.5 xl:w-[40%]">
                    <label htmlFor={`${formId}-price`} className={labelText}>
                      Preço
                    </label>
                    <span className={fieldBox}>
                      <span className="text-text-secondary font-medium" aria-hidden="true">
                        R$
                      </span>
                      <input
                        id={`${formId}-price`}
                        name="basePrice"
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        required
                        defaultValue={((product?.basePrice ?? 0) / 100).toFixed(2)}
                        className={cn(fieldInput, '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none')}
                      />
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${formId}-description`} className={labelText}>
                    Descrição
                  </label>
                  <textarea
                    id={`${formId}-description`}
                    name="description"
                    defaultValue={product?.description ?? ''}
                    placeholder="Ingredientes e detalhes que ajudam o cliente a escolher."
                    className="border-border bg-surface text-text-primary placeholder:text-text-muted focus:border-brand-500! min-h-[5.5rem] w-full rounded-[0.625rem] border px-3.5 py-3 text-[0.9375rem] outline-none!"
                  />
                  <AiWritingAssist
                    kind="PRODUCT_DESCRIPTION"
                    targetId={`${formId}-description`}
                    nameId={`${formId}-name`}
                    extraIds={[`${formId}-category`]}
                  />
                </div>
              </div>
            </Card>

            <Card title="Etiquetas e detalhes">
              <div className="flex flex-col gap-4">
                <input type="hidden" name="tags" value={tags.join(',')} />
                <div role="group" aria-label="Etiquetas" className="flex flex-wrap gap-2">
                  {PRODUCT_TAGS.map((tag) => {
                    const active = tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleTag(tag)}
                        className={cn(
                          'focus-visible:ring-brand-500 h-11 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                          active
                            ? 'border-surface-inverse! bg-surface-inverse dark:bg-success-light dark:text-success dark:border-success-light! text-white'
                            : 'bg-surface text-text-primary hover:bg-surface-secondary',
                        )}
                      >
                        {PRODUCT_TAG_LABELS[tag]}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${formId}-serves`} className={labelText}>
                    Serve quantas pessoas?
                  </label>
                  <span className={cn(fieldBox, 'w-1/2 xl:w-[13.75rem]')}>
                    <input
                      id={`${formId}-serves`}
                      name="servesPeople"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={50}
                      defaultValue={product?.servesPeople ?? ''}
                      placeholder="Ex.: 2"
                      className={fieldInput}
                    />
                  </span>
                </div>
              </div>
              <div className="mt-3">
                <SwitchRow
                  name="isFeatured"
                  label="Destaque"
                  description="Aparece no topo do cardápio."
                  checked={isFeatured}
                  onChange={change(setIsFeatured)}
                />
                <SwitchRow
                  name="allowNotes"
                  label="Aceita observações"
                  description="O cliente pode escrever uma observação para este item."
                  checked={allowNotes}
                  onChange={change(setAllowNotes)}
                />
              </div>
            </Card>

            {/* Produto novo: o botão fica no fim do formulário. */}
            {!isEditing ? <div className="flex justify-end">{saveButton('h-12 px-5')}</div> : null}
          </PreservingForm>
        </div>

        <div
          className={cn(
            'flex flex-col gap-3 xl:sticky xl:top-[5.5rem] xl:gap-4',
            tab !== 'adicionais' && 'max-xl:hidden',
          )}
        >
          <div className="hidden xl:block">
            <AvailabilityCard value={availability} onChange={change(setAvailability)} />
          </div>
          {addons}
        </div>
      </div>

      {/* Celular: salvar fica à mão, acima da barra de navegação. */}
      {isEditing && dirty ? (
        <div
          data-catalog-bottom-bar
          className="border-border bg-surface fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 flex items-center gap-2 border-t px-4 py-2.5 xl:hidden"
        >
          <span className="text-text-secondary min-w-0 flex-1 text-[0.8125rem]">
            Alterações não salvas
          </span>
          <Button type="button" variant="ghost" className="h-12 px-3" onClick={discard}>
            Descartar
          </Button>
          {saveButton('h-12 px-[1.125rem] text-[0.9375rem]')}
        </div>
      ) : null}
    </div>
  );
}
