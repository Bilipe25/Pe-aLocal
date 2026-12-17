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
  createCategoryAction,
  updateCategoryAction,
  archiveCategoryAction,
} from '@/features/catalog/actions';
import { FormMessage } from '@/components/shared/form-message';
import { FormSubmitButton } from '@/components/shared/form-submit-button';
import { PreservingForm } from '@/components/shared/preserving-form';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useState } from 'react';
import {
  CATEGORY_WEEKDAYS,
  minuteToTime,
  type CategoryWeekday,
} from '@/domain/catalog/category-schedule';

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
}

export function CategoryForm({ category }: CategoryFormProps) {
  const router = useRouter();
  const isEditing = !!category;
  const [error, setError] = useState<string | null>(null);
  const isConcurrencyError = error?.includes('foi alterado por outro usuário');
  const [weekdays, setWeekdays] = useState<CategoryWeekday[]>(category?.availableWeekdays ?? []);
  const [hasHours, setHasHours] = useState(
    category?.availableStartMinute != null && category?.availableEndMinuteExclusive != null,
  );

  function toggleWeekday(day: CategoryWeekday) {
    setWeekdays((current) =>
      current.includes(day) ? current.filter((item) => item !== day) : [...current, day],
    );
  }

  async function handleSubmit(formData: FormData) {
    setError(null);
    const result = isEditing
      ? await updateCategoryAction(category.id, formData)
      : await createCategoryAction(formData);

    if (result.success) {
      toast.success(isEditing ? 'Categoria atualizada!' : 'Categoria criada!');
      router.push('/dashboard/catalog');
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
    if (!category) return false;
    const result = await archiveCategoryAction(category.id);
    if (result.success) {
      toast.success('Categoria arquivada!');
      router.push('/dashboard/catalog');
      router.refresh();
      return true;
    } else {
      toast.error(result.error.message);
      return false;
    }
  }

  return (
    <PreservingForm action={handleSubmit} className="space-y-4">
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

      {/* Versão para controle de concorrência otimista */}
      {isEditing && <input type="hidden" name="version" value={category.version} />}

      <div className="space-y-2">
        <Label htmlFor="name">Nome</Label>
        <Input
          id="name"
          name="name"
          defaultValue={category?.name ?? ''}
          required
          placeholder="Ex: Hambúrgueres"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Descrição (opcional)</Label>
        <Textarea
          id="description"
          name="description"
          defaultValue={category?.description ?? ''}
          rows={2}
          placeholder="Breve descrição desta categoria"
        />
        <AiWritingAssist kind="CATEGORY_DESCRIPTION" targetId="description" nameId="name" />
      </div>

      <input type="hidden" name="sortOrder" value={category?.sortOrder ?? 0} />
      <div className="border-border flex items-center justify-between rounded-lg border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="isActive">Categoria ativa</Label>
          <p className="text-text-secondary text-xs">
            Categorias inativas não aparecem no cardápio público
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
                defaultValue={minuteToTime(category?.availableStartMinute) || '06:00'}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="availableEnd">Até</Label>
              <Input
                id="availableEnd"
                name="availableEnd"
                type="time"
                required
                defaultValue={minuteToTime(category?.availableEndMinuteExclusive) || '11:00'}
              />
            </div>
          </div>
        ) : null}
      </fieldset>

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
    </PreservingForm>
  );
}
