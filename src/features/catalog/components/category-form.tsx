'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ImagePlus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AiWritingAssist } from '@/features/ai/components/ai-writing-assist';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  createCategoryAction,
  updateCategoryAction,
  archiveCategoryAction,
} from '@/features/catalog/actions';
import { IMAGE_ACCEPT, uploadTenantImage } from '@/features/assets/prepare-image';
import { categoryHref } from '@/features/catalog/components/category-actions';
import { createCategoryFromPresetAction } from '@/features/catalog/catalog-tools-actions';
import { formatCurrency } from '@/lib/utils';
import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  CATEGORY_WEEKDAYS,
  minuteToTime,
  type CategoryWeekday,
} from '@/domain/catalog/category-schedule';

export type CategoryTab = 'informacoes' | 'disponibilidade' | 'produtos';

interface CategoryFormProps {
  category?: {
    id: string;
    name: string;
    description: string | null;
    sortOrder: number;
    isActive: boolean;
    availableWeekdays?: CategoryWeekday[];
    availableStartMinute?: number | null;
    availableEndMinuteExclusive?: number | null;
    version: number;
    archivedAt: Date | null;
  };
  /** Foto da categoria já salva (só na edição). */
  imageSlot?: ReactNode;
  /** Conteúdo da aba Produtos (só na edição). */
  productsPanel?: ReactNode;
  productCount?: number;
  initialTab?: CategoryTab;
  /** Modelo escolhido na criação: preenche os campos e oferece produtos de exemplo. */
  preset?: CategoryFormPreset;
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

export function CategoryForm({
  category,
  imageSlot,
  productsPanel,
  productCount = 0,
  initialTab = 'informacoes',
  preset,
}: CategoryFormProps) {
  const router = useRouter();
  const isEditing = !!category;
  const [tab, setTab] = useState<CategoryTab>(initialTab);
  const [error, setError] = useState<string | null>(null);
  const isConcurrencyError = error?.includes('foi alterado por outro usuário');
  const initial = category
    ? {
        name: category.name,
        description: category.description ?? '',
        weekdays: category.availableWeekdays ?? [],
        startMinute: category.availableStartMinute ?? null,
        endMinute: category.availableEndMinuteExclusive ?? null,
      }
    : {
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

  function toggleWeekday(day: CategoryWeekday) {
    setWeekdays((current) =>
      current.includes(day) ? current.filter((item) => item !== day) : [...current, day],
    );
  }

  async function handleSubmit(formData: FormData) {
    setError(null);
    if (isEditing) {
      const result = await updateCategoryAction(category.id, formData);
      if (result.success) {
        toast.success('Categoria salva.');
        router.refresh();
        return;
      }
      setError(result.error.message);
      if (result.error.code === 'CONCURRENCY_CONFLICT') {
        toast.error('Conflito de edição simultânea. Recarregue a página.');
      } else {
        toast.error(result.error.message);
      }
      return;
    }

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
        ? `Categoria criada com ${samples === 1 ? '1 produto de exemplo' : `${samples} produtos de exemplo`}. Eles estão ocultos: ajuste os preços e mostre no cardápio.`
        : 'Categoria criada! Agora cadastre os produtos dela.',
    );
    router.push(categoryHref(result.data.id, 'produtos'));
    router.refresh();
  }

  async function handleArchive() {
    if (!category) return false;
    const result = await archiveCategoryAction(category.id);
    if (result.success) {
      toast.success('Categoria arquivada!');
      router.push('/dashboard/catalog/categories');
      router.refresh();
      return true;
    } else {
      toast.error(result.error.message);
      return false;
    }
  }

  const infoFields = (
    <div className="space-y-4">
      {isEditing ? (
        imageSlot
      ) : (
        <PendingCategoryImage file={pendingImage} onChange={setPendingImage} />
      )}

      <div className="space-y-2">
        <Label htmlFor="name">Nome</Label>
        <Input
          id="name"
          name="name"
          defaultValue={initial.name}
          required
          placeholder="Ex: Hambúrgueres"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Descrição (opcional)</Label>
        <Textarea
          id="description"
          name="description"
          defaultValue={initial.description}
          rows={2}
          placeholder="Breve descrição desta categoria"
        />
        <AiWritingAssist kind="CATEGORY_DESCRIPTION" targetId="description" nameId="name" />
      </div>

      <input type="hidden" name="sortOrder" value={category?.sortOrder ?? 0} />
      <div className="border-border flex items-center justify-between rounded-lg border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="isActive">Visível no cardápio</Label>
          <p className="text-text-secondary text-xs">
            Desligada, a categoria e os produtos dela somem do cardápio público.
          </p>
        </div>
        <input type="hidden" name="isActive" value="false" />
        <Switch
          id="isActive"
          name="isActive"
          defaultChecked={category?.isActive ?? true}
          value="true"
        />
      </div>
    </div>
  );

  const scheduleFields = (
    <fieldset className="border-border space-y-3 rounded-lg border p-3">
      <legend className="text-text-primary px-1 text-sm font-medium">
        Quando a categoria aparece
      </legend>
      <p className="text-text-secondary text-xs">
        Útil para café da manhã, almoço ou happy hour. Sem dias e sem horário, ela aparece sempre
        que a loja está aberta.
      </p>
      <input type="hidden" name="availableWeekdays" value={weekdays.join(',')} />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dias da semana">
        {CATEGORY_WEEKDAYS.map((day) => {
          const active = weekdays.includes(day.value);
          return (
            <button
              key={day.value}
              type="button"
              aria-pressed={active}
              onClick={() => toggleWeekday(day.value)}
              className={`min-h-11 min-w-11 rounded-full border px-3 text-sm font-medium transition-colors ${
                active
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-border text-text-secondary hover:bg-surface-secondary'
              }`}
            >
              {day.short}
            </button>
          );
        })}
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={hasHours}
          onChange={(event) => setHasHours(event.target.checked)}
          className="h-4 w-4"
        />
        Só em um horário
      </label>
      {hasHours ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="availableStart">Das</Label>
            <Input
              id="availableStart"
              name="availableStart"
              type="time"
              required
              defaultValue={minuteToTime(initial.startMinute) || '06:00'}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="availableEnd">Até</Label>
            <Input
              id="availableEnd"
              name="availableEnd"
              type="time"
              required
              defaultValue={minuteToTime(initial.endMinute) || '11:00'}
            />
          </div>
        </div>
      ) : null}
    </fieldset>
  );

  const footer = (
    <div className="flex items-center justify-between pt-4">
      {isEditing ? (
        <ConfirmDialog
          title={`Arquivar "${category.name}"?`}
          description="A categoria ficará oculta do cardápio. Os produtos não serão excluídos e você poderá restaurar depois."
          confirmLabel="Arquivar categoria"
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
      ) : (
        <div />
      )}
      <FormSubmitButton>{isEditing ? 'Salvar categoria' : 'Criar categoria'}</FormSubmitButton>
    </div>
  );

  const message = (
    <FormMessage
      message={error}
      action={
        isConcurrencyError ? (
          <Button type="button" variant="outline" size="sm" onClick={() => router.refresh()}>
            Recarregar página
          </Button>
        ) : undefined
      }
    />
  );

  if (!isEditing) {
    return (
      <PreservingForm action={handleSubmit} className="space-y-4">
        {message}
        {preset ? <input type="hidden" name="presetKey" value={preset.key} /> : null}
        {infoFields}
        {scheduleFields}
        {sampleProducts.length > 0 ? (
          <fieldset className="border-border space-y-3 rounded-lg border p-3">
            <legend className="text-text-primary px-1 text-sm font-medium">
              Produtos de exemplo
            </legend>
            <input type="hidden" name="includeSamples" value={includeSamples ? 'true' : 'false'} />
            <label className="flex min-h-11 items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={includeSamples}
                onChange={(event) => setIncludeSamples(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span>
                <span className="text-text-primary font-medium">
                  Já criar{' '}
                  {sampleProducts.length === 1
                    ? 'este produto'
                    : `estes ${sampleProducts.length} produtos`}
                </span>
                <span className="text-text-secondary block text-xs">
                  Entram ocultos, com preço de referência. Você ajusta e mostra quando quiser.
                </span>
              </span>
            </label>
            <ul
              className={`divide-border divide-y rounded-md text-sm transition-opacity ${includeSamples ? '' : 'opacity-50'}`}
              aria-label="Produtos de exemplo do modelo"
            >
              {sampleProducts.map((product) => (
                <li key={product.name} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="text-text-primary truncate">{product.name}</span>
                  <span className="text-text-secondary font-mono text-xs">
                    {formatCurrency(product.price)}
                  </span>
                </li>
              ))}
            </ul>
          </fieldset>
        ) : null}
        {footer}
      </PreservingForm>
    );
  }

  // As abas de dados ficam montadas (só escondidas) para irem juntas no "Salvar".
  const keptPanel = 'mt-5 data-[state=inactive]:hidden';
  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as CategoryTab)}>
      <TabsList className="w-full justify-start overflow-x-auto">
        <TabsTrigger value="informacoes">Informações</TabsTrigger>
        <TabsTrigger value="disponibilidade">Disponibilidade</TabsTrigger>
        {productsPanel ? (
          <TabsTrigger value="produtos">
            Produtos
            <span className="bg-surface-secondary text-text-secondary rounded-full px-1.5 font-mono text-xs">
              {productCount}
            </span>
          </TabsTrigger>
        ) : null}
      </TabsList>
      <PreservingForm action={handleSubmit} className={tab === 'produtos' ? 'hidden' : 'space-y-4'}>
        {message}
        <input type="hidden" name="version" value={category.version} />
        <TabsContent value="informacoes" forceMount className={keptPanel}>
          {infoFields}
        </TabsContent>
        <TabsContent value="disponibilidade" forceMount className={keptPanel}>
          {scheduleFields}
        </TabsContent>
        {footer}
      </PreservingForm>
      {productsPanel ? (
        <TabsContent value="produtos" className="mt-5">
          {productsPanel}
        </TabsContent>
      ) : null}
    </Tabs>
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
    <div className="space-y-2">
      <p className="text-text-primary text-sm font-medium">Foto da categoria (opcional)</p>
      <div className="flex items-center gap-3">
        <div className="border-border bg-surface-secondary flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border">
          {preview ? (
            // Prévia local (blob:), antes do envio.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="h-full w-full object-cover" />
          ) : (
            <ImagePlus className="text-text-muted h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlus aria-hidden="true" /> {file ? 'Trocar foto' : 'Adicionar foto'}
          </Button>
          {file ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => choose(null)}>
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
