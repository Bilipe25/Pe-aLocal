'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { ArrowLeft, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { FormMessage } from '@/components/shared/form-message';
import { PreservingForm } from '@/components/shared/preserving-form';
import { updateCategoryAction } from '@/features/catalog/actions';
import { newProductHref } from '@/features/catalog/components/category-actions';
import {
  CategoryCard,
  CategoryInfoFields,
  CategoryScheduleFields,
} from '@/features/catalog/components/category-fields';
import { describeCategorySchedule, type CategoryWeekday } from '@/domain/catalog/category-schedule';
import { cn } from '@/lib/utils';

export type CategoryTab = 'produtos' | 'informacoes' | 'disponibilidade';

interface EditableCategory {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  availableWeekdays?: CategoryWeekday[];
  availableStartMinute?: number | null;
  availableEndMinuteExclusive?: number | null;
  version: number;
}

const ALWAYS = 'Sempre que a loja está aberta';

/**
 * Página da categoria: produtos (ordem e venda na hora), informações e horário.
 * No celular cada parte é uma aba; no computador ficam lado a lado.
 */
export function CategoryEditor({
  category,
  productCount,
  initialTab = 'produtos',
  imageSlot,
  productsPanel,
  menu,
  canManageCatalog = true,
}: {
  category: EditableCategory;
  productCount: number;
  initialTab?: CategoryTab;
  imageSlot?: ReactNode;
  productsPanel: ReactNode;
  /** Botão ⋯ com as ações da categoria. */
  menu?: ReactNode;
  canManageCatalog?: boolean;
}) {
  const router = useRouter();
  const formId = useId();
  const [tab, setTab] = useState<CategoryTab>(initialTab);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);

  const initialWeekdays = category.availableWeekdays ?? [];
  const initialHasHours =
    category.availableStartMinute != null && category.availableEndMinuteExclusive != null;
  const [isActive, setIsActive] = useState(category.isActive);
  const [weekdays, setWeekdays] = useState<CategoryWeekday[]>(initialWeekdays);
  const [hasHours, setHasHours] = useState(initialHasHours);
  const isConcurrencyError = error?.includes('foi alterado por outro usuário');
  const schedule = describeCategorySchedule(category);

  // Avisa antes de sair com alterações não salvas.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  function toggleWeekday(day: CategoryWeekday) {
    setWeekdays((current) =>
      current.includes(day) ? current.filter((item) => item !== day) : [...current, day],
    );
    setDirty(true);
  }

  function discard() {
    setIsActive(category.isActive);
    setWeekdays(initialWeekdays);
    setHasHours(initialHasHours);
    setError(null);
    setResetKey((key) => key + 1);
    setDirty(false);
  }

  async function handleSubmit(formData: FormData) {
    setError(null);
    setSaving(true);
    try {
      const result = await updateCategoryAction(category.id, formData);
      if (!result.success) {
        setError(result.error.message);
        toast.error(
          result.error.code === 'CONCURRENCY_CONFLICT'
            ? 'Conflito de edição simultânea. Recarregue a página.'
            : result.error.message,
        );
        return;
      }
      toast.success('Categoria salva.');
      setDirty(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  const saveButton = (className?: string) => (
    <Button type="submit" form={formId} disabled={saving} className={className}>
      {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      Salvar alterações
    </Button>
  );

  const tabs: Array<[CategoryTab, string]> = [
    ['produtos', 'Produtos'],
    ['informacoes', 'Informações'],
    ['disponibilidade', 'Horário'],
  ];

  return (
    <div className="pb-24 xl:pb-0">
      {/* Topo: voltar, nome, como está no cardápio e ações. */}
      <div className="-mx-2 flex items-start gap-0.5 pb-1.5 xl:mx-0 xl:items-center xl:gap-2 xl:pb-5">
        <Link
          href="/dashboard/catalog/categories"
          aria-label="Voltar"
          className="text-text-secondary hover:bg-surface-secondary focus-visible:ring-brand-500 flex size-11 shrink-0 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none"
        >
          <ArrowLeft className="size-5" aria-hidden="true" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-text-secondary text-[0.8125rem] xl:text-sm">Categoria</p>
          <h1 className="font-display text-text-primary text-[1.75rem] leading-tight font-semibold break-words xl:text-4xl">
            {category.name}
          </h1>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <span
              className={cn(
                'inline-flex h-6 items-center rounded-full px-2 text-xs font-semibold',
                category.isActive
                  ? 'bg-success-light text-success'
                  : 'bg-surface-tertiary text-text-secondary',
              )}
            >
              {category.isActive ? 'Visível' : 'Oculta'}
            </span>
            <span className="bg-surface-tertiary text-text-secondary inline-flex h-6 items-center rounded-full px-2 text-xs font-semibold">
              {schedule ?? ALWAYS}
            </span>
          </div>
        </div>
        {menu}
        <div className="hidden xl:block">{saveButton('h-11 px-4 text-[0.9375rem]')}</div>
      </div>

      {/* Celular: abas. */}
      <div
        role="tablist"
        aria-label="Partes da categoria"
        className="border-border -mx-4 mb-3 flex border-b px-4 sm:-mx-6 sm:px-6 xl:hidden"
      >
        {tabs.map(([value, label]) => {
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
              {value === 'produtos' ? (
                <span className="bg-surface-tertiary text-text-secondary rounded-full px-[7px] py-px text-xs font-semibold">
                  {productCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,26.5rem)] xl:items-start xl:gap-6">
        <div className={cn(tab !== 'produtos' && 'max-xl:hidden')}>{productsPanel}</div>

        <PreservingForm
          key={resetKey}
          id={formId}
          action={handleSubmit}
          onChange={() => setDirty(true)}
          className={cn(
            'flex flex-col gap-3 xl:sticky xl:top-[5.5rem] xl:gap-4',
            tab === 'produtos' && 'max-xl:hidden',
          )}
        >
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
          <input type="hidden" name="version" value={category.version} />
          <input type="hidden" name="sortOrder" value={category.sortOrder} />

          <div className={cn(tab !== 'informacoes' && 'max-xl:hidden')}>
            <CategoryCard title="Informações">
              <CategoryInfoFields
                imageSlot={imageSlot}
                defaultName={category.name}
                defaultDescription={category.description ?? ''}
              />
            </CategoryCard>
          </div>

          <div className={cn(tab !== 'disponibilidade' && 'max-xl:hidden')}>
            <CategoryCard title="Quando aparece">
              <CategoryScheduleFields
                isActive={isActive}
                onActiveChange={(next) => {
                  setIsActive(next);
                  setDirty(true);
                }}
                weekdays={weekdays}
                onToggleWeekday={toggleWeekday}
                hasHours={hasHours}
                onHasHoursChange={(next) => {
                  setHasHours(next);
                  setDirty(true);
                }}
                startMinute={category.availableStartMinute ?? null}
                endMinute={category.availableEndMinuteExclusive ?? null}
              />
            </CategoryCard>
          </div>
        </PreservingForm>
      </div>

      {/* Celular: salvar quando algo mudou; senão, adicionar produto na aba Produtos. */}
      {dirty ? (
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
      ) : tab === 'produtos' && canManageCatalog ? (
        <div
          data-catalog-bottom-bar
          className="bg-surface-secondary fixed right-0 bottom-[var(--dashboard-bottom-nav-offset)] left-[var(--dashboard-rail-width,0px)] z-20 border-t border-[rgb(28_25_21/0.07)]! px-4 py-2.5 xl:hidden dark:border-white/[0.07]!"
        >
          <Link
            href={newProductHref(category.id)}
            className="bg-brand-500 hover:bg-brand-600 focus-visible:ring-brand-500 inline-flex h-12 w-full items-center justify-center gap-2 rounded-[0.625rem] text-[0.9375rem] font-semibold text-white focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <Plus className="size-[1.125rem]" aria-hidden="true" /> Adicionar produto
          </Link>
        </div>
      ) : null}
    </div>
  );
}
