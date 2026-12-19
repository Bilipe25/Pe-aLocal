'use client';

import { useId, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { setProductAvailabilityAction } from '@/features/catalog/actions';
import { updateProductPriceAction } from '@/features/catalog/catalog-tools-actions';
import { CatalogProductThumbnail } from '@/features/catalog/components/catalog-product-thumbnail';
import { parsePriceToCents } from '@/domain/catalog/csv-import';
import {
  availabilityPatch,
  getProductAvailabilityState,
  PRODUCT_AVAILABILITY_OPTIONS,
  type ProductAvailabilityState,
} from '@/domain/catalog/product-availability';
import { cn } from '@/lib/utils';

export interface QuickEditProduct {
  id: string;
  name: string;
  imageUrl: string | null;
  imageAssetId: string | null;
  basePrice: number;
  isAvailable: boolean;
  isSoldOut: boolean;
  categoryName: string;
  optionGroupCount: number;
}

function centsToInput(cents: number) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function optionGroupsLabel(count: number) {
  if (count === 0) return 'Sem adicionais';
  return `${count} ${count === 1 ? 'grupo de adicionais' : 'grupos de adicionais'}`;
}

/**
 * Preço e disponibilidade, as duas tarefas do meio do expediente. Quem só
 * cuida da disponibilidade (`canEditPrice` falso) vê o preço sem editar.
 */
function QuickEditForm({
  product,
  canEditPrice,
  canManageAvailability,
  canOpenProductPage,
  onDone,
  titleAs: Title,
  titleId,
  closeButton,
}: {
  product: QuickEditProduct;
  canEditPrice: boolean;
  canManageAvailability: boolean;
  canOpenProductPage: boolean;
  onDone: () => void;
  titleAs: 'h2' | typeof Dialog.Title;
  titleId: string;
  closeButton?: ReactNode;
}) {
  const router = useRouter();
  const priceId = useId();
  const initialState = getProductAvailabilityState(product);
  const [price, setPrice] = useState(centsToInput(product.basePrice));
  const [state, setState] = useState<ProductAvailabilityState>(initialState);
  const [saving, setSaving] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);

  async function save() {
    const cents = canEditPrice ? parsePriceToCents(price) : product.basePrice;
    if (cents === null || cents <= 0) {
      setPriceError('Preço inválido. Use o formato 29,90.');
      return;
    }
    setPriceError(null);
    const priceChanged = canEditPrice && cents !== product.basePrice;
    const stateChanged = canManageAvailability && state !== initialState;
    if (!priceChanged && !stateChanged) {
      onDone();
      return;
    }

    setSaving(true);
    try {
      if (priceChanged) {
        const result = await updateProductPriceAction(product.id, cents / 100);
        if (!result.success) {
          toast.error(result.error.message);
          return;
        }
      }
      if (stateChanged) {
        const result = await setProductAvailabilityAction(product.id, availabilityPatch(state));
        if (!result.success) {
          toast.error(result.error.message);
          return;
        }
      }
      toast.success(`${product.name} atualizado.`);
      router.refresh();
      onDone();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-[1.125rem]"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="flex items-center gap-3">
        <CatalogProductThumbnail
          name={product.name}
          imageUrl={product.imageUrl}
          imageAssetId={product.imageAssetId}
        />
        <div className="min-w-0 flex-1">
          <Title
            // O título do Radix liga o próprio id à janela (passar `id`, mesmo
            // vazio, apagaria o dele); o painel usa o nosso.
            {...(Title === 'h2' ? { id: titleId } : {})}
            className="font-display text-text-primary truncate text-2xl leading-tight font-semibold"
          >
            {product.name}
          </Title>
          <p className="text-text-secondary truncate text-[0.8125rem]">
            {product.categoryName} · {optionGroupsLabel(product.optionGroupCount)}
          </p>
        </div>
        {closeButton}
      </div>

      {canEditPrice ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={priceId} className="text-text-primary text-sm font-semibold">
            Preço
          </label>
          <span
            className={cn(
              'bg-surface flex h-14 items-center gap-2 rounded-[0.625rem] border-2 px-4',
              priceError ? 'border-error!' : 'border-surface-inverse! dark:border-text-secondary!',
            )}
          >
            <span className="text-text-secondary text-lg font-semibold">R$</span>
            <input
              id={priceId}
              inputMode="decimal"
              autoComplete="off"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              aria-invalid={priceError ? true : undefined}
              aria-describedby={priceError ? `${priceId}-error` : undefined}
              className="text-text-primary min-w-0 flex-1 bg-transparent text-2xl font-bold outline-none!"
            />
          </span>
          {priceError ? (
            <p id={`${priceId}-error`} className="text-error text-sm">
              {priceError}
            </p>
          ) : null}
        </div>
      ) : null}

      {canManageAvailability ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-text-primary mb-2 text-sm font-semibold">Disponibilidade</legend>
          <div role="radiogroup" aria-label="Disponibilidade" className="flex flex-col gap-2">
            {PRODUCT_AVAILABILITY_OPTIONS.map((option) => {
              const selected = state === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setState(option.value)}
                  className={cn(
                    'bg-surface text-text-primary focus-visible:ring-brand-500 flex min-h-[3.75rem] items-center gap-3 rounded-[0.625rem] px-3.5 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none',
                    selected
                      ? 'border-surface-inverse! dark:border-text-secondary! border-2'
                      : 'hover:bg-surface-secondary border',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded-full border-2',
                      selected
                        ? 'border-surface-inverse! dark:border-text-secondary!'
                        : 'border-text-muted!',
                    )}
                    aria-hidden="true"
                  >
                    {selected ? (
                      <span className="bg-surface-inverse dark:bg-text-secondary size-2.5 rounded-full" />
                    ) : null}
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-[0.9375rem] font-semibold">{option.label}</span>
                    <span className="text-text-secondary text-[0.8125rem]">
                      {option.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      <div className="flex gap-2.5">
        {canOpenProductPage ? (
          <Button asChild variant="outline" className="h-12 flex-1">
            <Link href={`/dashboard/catalog/products/${product.id}/edit`}>Página do produto</Link>
          </Button>
        ) : null}
        <Button type="submit" className="h-12 flex-1" disabled={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          Salvar
        </Button>
      </div>
    </form>
  );
}

interface QuickEditProps {
  product: QuickEditProduct | null;
  canEditPrice: boolean;
  canManageAvailability: boolean;
  canOpenProductPage: boolean;
  onClose: () => void;
}

/** Celular: folha de baixo, com o polegar alcançando tudo. */
export function ProductQuickEditSheet({ product, onClose, ...rest }: QuickEditProps) {
  const titleId = useId();
  return (
    <Dialog.Root open={product !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <Dialog.Portal>
        <Dialog.Overlay className="data-[state=open]:animate-fade fixed inset-0 z-40 bg-[rgb(28_25_21/0.5)] dark:bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="bg-surface fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-[0.875rem] px-4 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgb(0_0_0/0.2)] focus:outline-none data-[state=open]:animate-[order-details-sheet-in_260ms_var(--ease-out)_both]"
        >
          <div className="bg-border mx-auto mb-2 h-[5px] w-10 rounded-full" aria-hidden="true" />
          {product ? (
            <QuickEditForm
              key={product.id}
              product={product}
              onDone={onClose}
              titleAs={Dialog.Title}
              titleId={titleId}
              closeButton={
                <Dialog.Close
                  aria-label="Fechar"
                  className="bg-surface-tertiary text-text-secondary focus-visible:ring-brand-500 flex size-11 shrink-0 items-center justify-center self-start rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none"
                >
                  <X className="size-5" aria-hidden="true" />
                </Dialog.Close>
              }
              {...rest}
            />
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Computador: painel ao lado da lista, sem sair da tela. */
export function ProductQuickEditPanel({ product, onClose, ...rest }: QuickEditProps) {
  const titleId = useId();
  if (!product) return null;
  return (
    <section
      aria-labelledby={titleId}
      className="border-border bg-surface sticky top-[5.5rem] rounded-[0.875rem] border"
    >
      <div className="border-border flex items-center gap-2 border-b py-2 pr-2 pl-5">
        <p className="text-text-primary flex-1 text-base font-bold">Edição rápida</p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar edição rápida"
          className="text-text-secondary hover:bg-surface-secondary focus-visible:ring-brand-500 flex size-11 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="p-5">
        <QuickEditForm
          key={product.id}
          product={product}
          onDone={onClose}
          titleAs="h2"
          titleId={titleId}
          {...rest}
        />
      </div>
    </section>
  );
}
