'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useNavigationTransition } from '@/lib/navigation/use-navigation-transition';
import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { createCategoryAction } from '@/features/catalog/actions';
import { IMAGE_ACCEPT, uploadTenantImage } from '@/features/assets/prepare-image';
import { categoryHref } from '@/features/catalog/components/category-actions';
import {
  CategoryCard,
  CategoryInfoFields,
  CategoryScheduleFields,
  CheckRow,
  categoryDivider,
} from '@/features/catalog/components/category-fields';
import { createCategoryFromPresetAction } from '@/features/catalog/catalog-tools-actions';
import { cn, formatCurrency } from '@/lib/utils';
import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import type { CategoryWeekday } from '@/domain/catalog/category-schedule';

interface CategoryFormProps {
  /** Modelo escolhido na criação: preenche os campos e oferece produtos de exemplo. */
  preset?: CategoryFormPreset;
  /** Para onde "Cancelar" volta. */
  cancelHref?: string;
}

export interface CategoryFormPreset {
  key: string;
  name: string;
  description: string;
  weekdays: CategoryWeekday[];
  startMinute: number | null;
  endMinuteExclusive: number | null;
  sampleProducts: { name: string; price: number }[];
}

/** Criação de categoria. A edição fica em `CategoryEditor`, na página da categoria. */
export function CategoryForm({
  preset,
  cancelHref = '/dashboard/catalog/categories/new',
}: CategoryFormProps) {
  const { navigate, isNavigating } = useNavigationTransition();
  const [error, setError] = useState<string | null>(null);
  const initial = {
    name: preset?.name ?? '',
    description: preset?.description ?? '',
    weekdays: preset?.weekdays ?? [],
    startMinute: preset?.startMinute ?? null,
    endMinute: preset?.endMinuteExclusive ?? null,
  };
  const [weekdays, setWeekdays] = useState<CategoryWeekday[]>(initial.weekdays);
  const [hasHours, setHasHours] = useState(
    initial.startMinute != null && initial.endMinute != null,
  );
  const sampleProducts = preset?.sampleProducts ?? [];
  const [includeSamples, setIncludeSamples] = useState(sampleProducts.length > 0);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [isActive, setIsActive] = useState(true);

  function toggleWeekday(day: CategoryWeekday) {
    setWeekdays((current) =>
      current.includes(day) ? current.filter((item) => item !== day) : [...current, day],
    );
  }

  async function handleSubmit(formData: FormData) {
    setError(null);
    const result = preset
      ? await createCategoryFromPresetAction(formData)
      : await createCategoryAction(formData);
    if (!result.success) {
      setError(result.error.message);
      toast.error(result.error.message);
      return;
    }
    if (pendingImage) {
      try {
        await uploadTenantImage(
          pendingImage,
          { categoryId: result.data.id },
          `Imagem da categoria ${String(formData.get('name') ?? '')}`,
        );
      } catch (uploadError) {
        toast.error(
          uploadError instanceof Error
            ? `Categoria criada, mas a foto não foi enviada: ${uploadError.message}`
            : 'Categoria criada, mas a foto não foi enviada.',
        );
      }
    }
    const samples: number =
      'products' in result.data && typeof result.data.products === 'number'
        ? result.data.products
        : 0;
    toast.success(
      samples > 0
        ? `Categoria criada com ${samples === 1 ? '1 produto de exemplo' : `${samples} produtos de exemplo`}. Eles estão pausados: ajuste os preços e mostre no cardápio.`
        : 'Categoria criada! Agora cadastre os produtos dela.',
    );
    navigate(categoryHref(result.data.id, 'produtos'), { refresh: true });
  }

  return (
    <PreservingForm action={handleSubmit} className="pb-24 xl:pb-0">
      {preset ? <input type="hidden" name="presetKey" value={preset.key} /> : null}
      <input type="hidden" name="sortOrder" value={0} />
      <FormMessage message={error} />

      <div className="flex max-w-[68.75rem] flex-col gap-3 xl:flex-row xl:flex-wrap xl:items-start xl:gap-6">
        <div className="flex min-w-0 flex-col gap-3 xl:flex-[1.3_1_27.5rem] xl:gap-4">
          <CategoryCard title="Dados da categoria">
            <CategoryInfoFields
              imageSlot={<PendingCategoryImage file={pendingImage} onChange={setPendingImage} />}
              defaultName={initial.name}
              defaultDescription={initial.description}
            />
          </CategoryCard>
          <CategoryCard title="Quando aparece">
            <CategoryScheduleFields
              isActive={isActive}
              onActiveChange={setIsActive}
              weekdays={weekdays}
              onToggleWeekday={toggleWeekday}
              hasHours={hasHours}
              onHasHoursChange={setHasHours}
              startMinute={initial.startMinute}
              endMinute={initial.endMinute}
            />
          </CategoryCard>
        </div>

        {sampleProducts.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-3 xl:flex-[1_1_20rem] xl:gap-4">
            <CategoryCard title="Produtos de exemplo">
              <input
                type="hidden"
                name="includeSamples"
                value={includeSamples ? 'true' : 'false'}
              />
              <CheckRow
                checked={includeSamples}
                onChange={setIncludeSamples}
                label={
                  sampleProducts.length === 1
                    ? 'Já criar este produto'
                    : `Já criar estes ${sampleProducts.length} produtos`
                }
                description="Entram pausados, com preço de referência. Você ajusta e mostra quando quiser."
              />
              <ul
                aria-label="Produtos de exemplo do modelo"
                className={cn('transition-opacity', !includeSamples && 'opacity-50')}
              >
                {sampleProducts.map((product) => (
                  <li
                    key={product.name}
                    className={cn(
                      categoryDivider,
                      'flex min-h-11 items-center justify-between gap-3 text-[0.9375rem]',
                    )}
                  >
                    <span className="text-text-primary truncate">{product.name}</span>
                    <span className="text-text-secondary shrink-0">
                      {formatCurrency(product.price)}
                    </span>
                  </li>
                ))}
              </ul>
            </CategoryCard>
          </div>
        ) : null}
      </div>

      {/* Celular: barra fixa embaixo. Computador: Cancelar e Criar no fim do formulário. */}
      <div
        data-catalog-bottom-bar
        className="bg-surface-secondary fixed right-0 bottom-[var(--dashboard-bottom-nav-offset)] left-[var(--dashboard-rail-width,0px)] z-20 border-t border-[rgb(28_25_21/0.07)]! px-4 py-2.5 xl:static xl:z-auto xl:flex xl:max-w-[68.75rem] xl:justify-end xl:gap-2 xl:border-0! xl:bg-transparent xl:px-0 xl:pt-5 xl:pb-0 dark:border-white/[0.07]!"
      >
        <Button
          asChild
          variant="ghost"
          className="hidden h-11 px-3 text-[0.9375rem] xl:inline-flex"
        >
          <Link href={cancelHref}>Cancelar</Link>
        </Button>
        <FormSubmitButton
          pending={isNavigating}
          pendingLabel="Criando…"
          className="h-12 w-full text-[0.9375rem] xl:h-11 xl:w-auto xl:px-4"
        >
          <Plus aria-hidden="true" /> Criar categoria
        </FormSubmitButton>
      </div>
    </PreservingForm>
  );
}

/** Foto escolhida antes de a categoria existir; é enviada logo depois de criar. */
function PendingCategoryImage({
  file,
  onChange,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const previewRef = useRef<string | null>(null);

  function choose(next: File | null) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = next ? URL.createObjectURL(next) : null;
    setPreview(previewRef.current);
    onChange(next);
  }

  // Libera a prévia local ao sair da página.
  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-text-primary text-sm font-semibold">
        Foto <span className="text-text-secondary font-normal">(opcional)</span>
      </p>
      <div className="flex items-center gap-3">
        <div className="bg-surface-tertiary text-text-muted flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-[0.625rem]">
          {preview ? (
            // Prévia local (blob:), antes do envio.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="h-full w-full object-cover" />
          ) : (
            <ImagePlus className="size-5" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlus aria-hidden="true" /> {file ? 'Trocar foto' : 'Adicionar foto'}
          </Button>
          {file ? (
            <Button
              type="button"
              variant="ghost"
              className="text-error hover:bg-error-light hover:text-error h-11"
              onClick={() => choose(null)}
            >
              <Trash2 aria-hidden="true" /> Remover
            </Button>
          ) : null}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        aria-label="Selecionar foto da categoria"
        onChange={(event) => {
          const next = event.target.files?.[0] ?? null;
          event.target.value = '';
          if (next) choose(next);
        }}
      />
    </div>
  );
}
