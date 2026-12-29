'use client';

import Link from 'next/link';
import { toast } from 'sonner';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  ChevronDown,
  Copy,
  ImagePlus,
  Info,
  Loader2,
  Lock,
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
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';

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
  /** Para onde "Voltar" leva ao criar (a categoria de origem ou o catálogo). */
  backHref?: string;
  /** Aba aberta no celular ao chegar (ex.: Adicionais, logo depois de criar). */
  initialTab?: Tab;
}

export type Tab = 'dados' | 'adicionais';
type FieldErrors = { name?: string; price?: string };

const NETWORK_ERROR = 'Não foi possível salvar. Confira a conexão e tente de novo.';

/** Aceita "12,50", "12.50", "1.234,50" ou "R$ 9": devolve "12.50" para o servidor. */
export function normalizePrice(raw: string): string | null {
  const value = raw.replace(/R\$|\s/g, '');
  if (!value || /[^\d.,]/.test(value)) return null;
  const lastSeparator = Math.max(value.lastIndexOf(','), value.lastIndexOf('.'));
  const decimals = lastSeparator >= 0 ? value.slice(lastSeparator + 1) : '';
  const isDecimal = lastSeparator >= 0 && decimals.length > 0 && decimals.length <= 2;
  const integer = (isDecimal ? value.slice(0, lastSeparator) : value).replace(/[.,]/g, '');
  if (!integer && !isDecimal) return null;
  const amount = Number(`${integer || '0'}.${isDecimal ? decimals : '0'}`);
  return Number.isFinite(amount) ? amount.toFixed(2) : null;
}

function formatPriceInput(value: string): string {
  const normalized = normalizePrice(value);
  return normalized ? normalized.replace('.', ',') : value;
}

const fieldBox =
  'border-border bg-surface text-text-primary focus-within:border-brand-500! flex h-12 items-center gap-2 rounded-[0.625rem] border px-3.5';
const fieldInput =
  'placeholder:text-text-muted min-w-0 flex-1 bg-transparent text-[0.9375rem] outline-none!';
const labelText = 'text-text-primary text-sm font-semibold';
const fieldBoxError = 'border-2 border-error! focus-within:border-error! px-[0.8125rem]';

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="text-error flex items-center gap-1.5 text-[0.8125rem] font-semibold"
    >
      <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
      {message}
    </p>
  );
}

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
  backHref = '/dashboard/catalog',
  initialTab = 'dados',
}: ProductFormProps) {
  const { navigate, isNavigating, router } = useNavigationTransition();
  const formId = useId();
  const isEditing = !!product;
  const initialAvailability: ProductAvailabilityState = product
    ? getProductAvailabilityState(product)
    : 'on-sale';

  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(addons ? initialTab : 'dados');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  // Trocar a chave remonta os campos: "Descartar" volta tudo ao salvo.
  const [resetKey, setResetKey] = useState(0);
  const [availability, setAvailability] = useState(initialAvailability);
  // Sem categoria de origem, o produto novo cai na primeira categoria.
  const startCategoryId = product?.categoryId ?? defaultCategoryId ?? categories[0]?.id ?? '';
  const [categoryId, setCategoryId] = useState(startCategoryId);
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
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  function change<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setDirty(true);
    };
  }

  function discard() {
    setAvailability(initialAvailability);
    setCategoryId(startCategoryId);
    setFieldErrors({});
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
    navigate(`/dashboard/catalog/products/${result.data.id}/edit`, { refresh: true });
  }

  async function handleArchive() {
    if (!product) return false;
    const result = await archiveProductAction(product.id);
    if (!result.success) {
      toast.error(result.error.message);
      return false;
    }
    toast.success('Produto arquivado!');
    navigate('/dashboard/catalog', { refresh: true });
    return true;
  }

  function clearFieldError(field: keyof FieldErrors) {
    if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(formData: FormData) {
    setError(null);
    // Nome e preço são obrigatórios: valida ao tocar e leva ao primeiro campo com erro.
    const price = normalizePrice(String(formData.get('basePrice') ?? ''));
    const errors: FieldErrors = {};
    if (!String(formData.get('name') ?? '').trim()) errors.name = 'Dê um nome ao produto.';
    if (price === null) errors.price = 'Informe o preço.';
    setFieldErrors(errors);
    if (errors.name || errors.price) {
      const first = document.getElementById(`${formId}-${errors.name ? 'name' : 'price'}`);
      first?.focus();
      first?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      return;
    }
    formData.set('basePrice', price!);

    setSaving(true);
    try {
      let result: Awaited<
        ReturnType<typeof createProductAction> | ReturnType<typeof updateProductAction>
      >;
      try {
        result = isEditing
          ? await updateProductAction(product.id, formData)
          : await createProductAction(formData);
      } catch {
        setError(NETWORK_ERROR);
        toast.error(NETWORK_ERROR);
        return;
      }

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

      toast.success(isEditing ? 'Produto salvo.' : 'Produto criado');
      setDirty(false);
      // Produto novo: segue para os adicionais, que só existem depois de criar.
      if (createdProduct) {
        navigate(`/dashboard/catalog/products/${createdProduct.id}/edit?aba=adicionais`, {
          refresh: true,
        });
      } else {
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  const errorCount = (fieldErrors.name ? 1 : 0) + (fieldErrors.price ? 1 : 0);
  const saveLabel = isEditing ? 'Salvar produto' : 'Criar produto';
  // Continua "Criando…" até a próxima tela aparecer, sem voltar ao normal no meio.
  const busy = saving || isNavigating;
  const saveButton = (className?: string) => (
    <Button type="submit" form={formId} disabled={busy} className={className}>
      {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      {busy && !isEditing ? 'Criando…' : saveLabel}
    </Button>
  );

  const availabilityInput = (
    <input type="hidden" name="isAvailable" value={availability === 'paused' ? 'false' : 'true'} />
  );

  const nameField = (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${formId}-name`} className={labelText}>
        Nome
      </label>
      <span className={cn(fieldBox, fieldErrors.name && fieldBoxError)}>
        <input
          id={`${formId}-name`}
          name="name"
          defaultValue={product?.name ?? defaultName ?? ''}
          placeholder="Ex.: X-Burguer Clássico"
          aria-invalid={fieldErrors.name ? true : undefined}
          aria-describedby={fieldErrors.name ? `${formId}-name-error` : undefined}
          onInput={() => clearFieldError('name')}
          className={fieldInput}
        />
      </span>
      <FieldError id={`${formId}-name-error`} message={fieldErrors.name} />
    </div>
  );
  const priceField = (
    <div className={cn('flex w-[60%] flex-col gap-1.5', isEditing && 'xl:w-[40%]')}>
      <label htmlFor={`${formId}-price`} className={labelText}>
        Preço
      </label>
      <span className={cn(fieldBox, fieldErrors.price && fieldBoxError)}>
        <span className="text-text-secondary font-medium" aria-hidden="true">
          R$
        </span>
        <input
          id={`${formId}-price`}
          name="basePrice"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          defaultValue={product ? (product.basePrice / 100).toFixed(2).replace('.', ',') : ''}
          aria-invalid={fieldErrors.price ? true : undefined}
          aria-describedby={fieldErrors.price ? `${formId}-price-error` : undefined}
          onInput={(event) => {
            // Só números, vírgula e ponto.
            const input = event.currentTarget;
            input.value = input.value.replace(/[^\d.,]/g, '');
            clearFieldError('price');
          }}
          onBlur={(event) => {
            event.currentTarget.value = formatPriceInput(event.currentTarget.value);
          }}
          className={fieldInput}
        />
      </span>
      <FieldError id={`${formId}-price-error`} message={fieldErrors.price} />
    </div>
  );
  const categoryField = (
    <div className={cn('flex flex-col gap-1.5', isEditing && 'xl:w-[60%]')}>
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
  );
  const descriptionField = (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${formId}-description`} className={labelText}>
        Descrição
      </label>
      <textarea
        id={`${formId}-description`}
        name="description"
        defaultValue={product?.description ?? ''}
        placeholder="Ingredientes, tamanho, detalhes…"
        className="border-border bg-surface text-text-primary placeholder:text-text-muted focus:border-brand-500! min-h-[5.5rem] w-full rounded-[0.625rem] border px-3.5 py-3 text-[0.9375rem] outline-none!"
      />
      <AiWritingAssist
        kind="PRODUCT_DESCRIPTION"
        targetId={`${formId}-description`}
        nameId={`${formId}-name`}
        extraIds={[`${formId}-category`]}
      />
    </div>
  );

  const dataCard = (
    <Card title="Dados">
      <div className="flex flex-col gap-4">
        {nameField}
        {isEditing ? (
          <div className="flex flex-col gap-4 xl:flex-row xl:gap-3">
            {categoryField}
            {priceField}
          </div>
        ) : (
          <>
            {priceField}
            {categoryField}
          </>
        )}
        {descriptionField}
      </div>
    </Card>
  );

  const photoInput = (
    <input
      ref={imageInputRef}
      type="file"
      accept={IMAGE_ACCEPT}
      className="hidden"
      aria-label="Selecionar foto do produto"
      onChange={handlePickImage}
    />
  );

  // Produto novo sem foto: bloco compacto e opcional, depois dos dados.
  const photoSection =
    imageSlot ??
    (pendingPreview || isEditing ? (
      <section
        aria-label="Foto do produto"
        className="border-border bg-surface relative overflow-hidden rounded-[0.875rem] border"
      >
        {pendingPreview ? (
          <div className="relative h-[11.875rem] w-full xl:h-60">
            {/* Prévia local do arquivo escolhido. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pendingPreview} alt="Prévia da foto" className="h-full w-full object-cover" />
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
        {photoInput}
      </section>
    ) : (
      <section aria-label="Foto do produto">
        <button
          type="button"
          onClick={() => imageInputRef.current?.click()}
          className="border-text-muted! bg-surface hover:bg-surface-secondary focus-visible:ring-brand-500 flex min-h-[5.5rem] w-full items-center gap-3.5 rounded-[0.875rem] border-[1.5px] border-dashed p-3.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          <span className="bg-brand-50 text-brand-700 flex size-14 shrink-0 items-center justify-center rounded-[0.625rem]">
            <ImagePlus className="size-6" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="text-text-primary block text-[0.9375rem] font-semibold">
              Adicionar foto <span className="text-text-secondary font-normal">(opcional)</span>
            </span>
            <span className="text-text-secondary block text-[0.8125rem]">
              Tire na hora ou escolha da galeria. Fotos do celular são reduzidas sozinhas.
            </span>
          </span>
        </button>
        {photoInput}
      </section>
    ));

  const mobileAvailability = (
    <div className="xl:hidden">
      <AvailabilityCard value={availability} onChange={change(setAvailability)} />
    </div>
  );

  const tagsCard = (
    <Card
      title="Etiquetas e detalhes"
      action={
        isEditing ? undefined : (
          <span className="text-text-secondary text-[0.8125rem]">Opcional</span>
        )
      }
    >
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
  );

  return (
    <div className="pb-24 xl:pb-0">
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
              {duplicating || isNavigating ? (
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
      ) : (
        <div className="-mx-2 flex items-start gap-0.5 pb-1.5 xl:mx-0 xl:items-center xl:gap-2 xl:pb-5">
          <Link
            href={backHref}
            aria-label="Voltar"
            onClick={(event) => {
              // Já preencheu algo: pergunta antes de perder.
              if (!dirty) return;
              event.preventDefault();
              setLeaveOpen(true);
            }}
            className="text-text-secondary hover:bg-surface-secondary focus-visible:ring-brand-500 flex size-11 shrink-0 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none"
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </Link>
          <div className="min-w-0 flex-1">
            {categoryName ? (
              <p className="text-text-secondary text-[0.8125rem] xl:text-sm">{categoryName}</p>
            ) : null}
            <h1 className="font-display text-text-primary text-[1.75rem] leading-tight font-semibold xl:text-4xl">
              Novo produto
            </h1>
          </div>
          <div className="hidden xl:block">{saveButton('h-11 px-4 text-[0.9375rem]')}</div>
          <ConfirmDialog
            open={leaveOpen}
            onOpenChange={setLeaveOpen}
            title="Descartar este produto?"
            description="O que você preencheu será perdido."
            confirmLabel="Descartar"
            cancelLabel="Continuar editando"
            destructive
            onConfirm={() => {
              setDirty(false);
              navigate(backHref);
              return true;
            }}
          />
        </div>
      )}

      {/* Celular: abas Dados e Adicionais. No computador ficam lado a lado. */}
      {addons || !isEditing ? (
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
            // Produto novo: os adicionais só liberam depois de criar.
            if (value === 'adicionais' && !addons) {
              return (
                <span
                  key={value}
                  role="tab"
                  aria-selected={false}
                  aria-disabled="true"
                  className="text-text-muted -mb-px flex h-12 flex-1 cursor-not-allowed items-center justify-center gap-1.5 border-b-2 border-transparent! text-[0.9375rem] font-semibold"
                >
                  <Lock className="size-4" aria-hidden="true" />
                  {label}
                </span>
              );
            }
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
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => router.refresh()}
                  >
                    Recarregar
                  </Button>
                ) : undefined
              }
            />
            {isEditing ? <input type="hidden" name="version" value={product.version} /> : null}
            <input type="hidden" name="sortOrder" value={product?.sortOrder ?? 0} />
            {availabilityInput}

            {isEditing ? (
              <>
                {photoSection}
                {mobileAvailability}
                {dataCard}
              </>
            ) : (
              <>
                {dataCard}
                {photoSection}
                {mobileAvailability}
              </>
            )}
            {tagsCard}
            {!isEditing ? (
              <p
                role="note"
                className="bg-info-light text-info flex items-start gap-2.5 rounded-[0.625rem] px-3.5 py-3 text-[0.9375rem]"
              >
                <Info className="mt-0.5 size-[1.125rem] shrink-0" aria-hidden="true" />
                Os adicionais (ex.: bacon extra +R$ 4) ficam liberados logo depois de criar o
                produto.
              </p>
            ) : null}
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
          className="border-border bg-surface fixed right-0 bottom-[var(--dashboard-bottom-nav-offset)] left-[var(--dashboard-rail-width,0px)] z-20 flex items-center gap-2 border-t px-4 py-2.5 xl:hidden"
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

      {/* Produto novo: "Criar produto" sempre à mão, com o que falta preencher. */}
      {!isEditing ? (
        <div
          data-catalog-bottom-bar
          className="border-border bg-surface fixed right-0 bottom-[var(--dashboard-bottom-nav-offset)] left-[var(--dashboard-rail-width,0px)] z-20 flex items-center gap-3 border-t px-4 py-2.5 xl:hidden"
        >
          <span className="min-w-0 flex-1 text-[0.8125rem]" aria-live="polite">
            {errorCount > 0 ? (
              <span className="text-error font-semibold">
                {errorCount === 1 ? '1 campo para corrigir' : `${errorCount} campos para corrigir`}
              </span>
            ) : (
              <span className="text-text-secondary">
                <strong className="text-text-primary font-semibold">Nome e preço</strong> são
                obrigatórios
              </span>
            )}
          </span>
          {saveButton('h-12 shrink-0 px-[1.125rem] text-[0.9375rem]')}
        </div>
      ) : null}
    </div>
  );
}
