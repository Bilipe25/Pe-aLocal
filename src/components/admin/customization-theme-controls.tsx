'use client';

import { ArrowDown, ArrowUp, Check } from 'lucide-react';

import {
  CART_PRESENTATION_LABELS,
  CATEGORY_NAVIGATION_LABELS,
  LAYOUT_LABELS,
  ORDERABLE_SECTION_LABELS,
  PRESET_DESCRIPTIONS,
  PRESET_LABELS,
  PRODUCT_PRESENTATION_LABELS,
} from '@/components/admin/customization-labels';
import { CUSTOMIZATION_PRESETS } from '@/features/customization/domain/presets';
import { cn } from '@/lib/utils';
import type { StoreCustomizationConfig, VisualPreset } from '@/schemas/customization';

type Layout = StoreCustomizationConfig['layout'];
type OrderableSection = keyof typeof ORDERABLE_SECTION_LABELS;

const ORDERABLE_SECTIONS = Object.keys(ORDERABLE_SECTION_LABELS) as OrderableSection[];

export function PresetGallery({
  presets,
  selected,
  current,
  onSelect,
  onApply,
}: {
  presets: readonly VisualPreset[];
  selected: VisualPreset;
  current: VisualPreset;
  onSelect: (preset: VisualPreset) => void;
  onApply: (replacePalette: boolean) => void;
}) {
  return (
    <div>
      <div
        role="radiogroup"
        aria-label="Estilos prontos"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      >
        {presets.map((preset) => {
          const proposal = CUSTOMIZATION_PRESETS[preset];
          const isSelected = preset === selected;
          return (
            <button
              key={preset}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onSelect(preset)}
              className={cn(
                'border-border hover:border-border-hover relative grid min-h-11 gap-2 rounded-lg border p-3 text-left transition-colors',
                isSelected && 'border-brand-600 ring-brand-600 ring-1',
              )}
            >
              <span
                aria-hidden="true"
                className="flex h-10 overflow-hidden rounded-md border"
                style={{ borderColor: proposal.palette.border }}
              >
                <span className="flex-[3]" style={{ background: proposal.palette.background }}>
                  <span
                    className="m-1.5 block h-2 w-10 rounded-sm"
                    style={{ background: proposal.palette.text }}
                  />
                  <span
                    className="mx-1.5 block h-1.5 w-14 rounded-sm opacity-70"
                    style={{ background: proposal.palette.mutedText }}
                  />
                </span>
                <span className="flex-1" style={{ background: proposal.palette.secondary }} />
                <span className="flex-1" style={{ background: proposal.palette.primary }} />
                <span className="flex-1" style={{ background: proposal.palette.accent }} />
              </span>
              <span className="flex items-center justify-between gap-2">
                <span className="text-text-primary text-sm font-semibold">
                  {PRESET_LABELS[preset]}
                </span>
                {preset === current && (
                  <span className="bg-success-light text-success inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium">
                    <Check className="h-3 w-3" aria-hidden="true" /> Em uso
                  </span>
                )}
              </span>
              <span className="text-text-secondary text-xs leading-snug">
                {PRESET_DESCRIPTIONS[preset]}
              </span>
              <span className="text-text-tertiary text-xs">
                {LAYOUT_LABELS[proposal.theme.layoutTemplate]} ·{' '}
                {proposal.productPresentation === 'GRID' ? 'grade' : 'lista'}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onApply(true)}
          className="bg-brand-600 hover:bg-brand-700 min-h-11 rounded-md px-4 text-sm font-medium text-white"
        >
          Aplicar estilo e cores
        </button>
        <button
          type="button"
          onClick={() => onApply(false)}
          className="border-border hover:bg-surface-secondary min-h-11 rounded-md border px-4 text-sm"
        >
          Aplicar estilo e manter minhas cores
        </button>
      </div>
      <p className="text-text-secondary mt-2 text-xs">
        O estilo troca estrutura, fontes e apresentação dos produtos. Nada é publicado até você
        salvar e publicar.
      </p>
    </div>
  );
}

const selectClassName =
  'border-border bg-surface text-text-primary min-h-11 rounded-md border px-3 py-2';

export function LayoutOptions({
  layout,
  onChange,
}: {
  layout: Layout;
  onChange: (layout: Layout) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label className="text-text-secondary grid gap-1.5 text-sm">
        Produtos
        <select
          value={layout.productPresentation}
          onChange={(event) =>
            onChange({
              ...layout,
              productPresentation: event.target.value as Layout['productPresentation'],
            })
          }
          className={selectClassName}
        >
          {Object.entries(PRODUCT_PRESENTATION_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="text-text-secondary grid gap-1.5 text-sm">
        Menu de categorias
        <select
          value={layout.categoryNavigation}
          onChange={(event) =>
            onChange({
              ...layout,
              categoryNavigation: event.target.value as Layout['categoryNavigation'],
            })
          }
          className={selectClassName}
        >
          {Object.entries(CATEGORY_NAVIGATION_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="text-text-secondary grid gap-1.5 text-sm">
        Sacola
        <select
          value={layout.cartPresentation}
          onChange={(event) =>
            onChange({
              ...layout,
              cartPresentation: event.target.value as Layout['cartPresentation'],
            })
          }
          className={selectClassName}
        >
          {Object.entries(CART_PRESENTATION_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** Ordem e visibilidade das seções; a capa (HEADER) continua sempre no topo. */
export function SectionOrderEditor({
  layout,
  onChange,
}: {
  layout: Layout;
  onChange: (layout: Layout) => void;
}) {
  const visible = layout.sectionOrder.filter((section): section is OrderableSection =>
    ORDERABLE_SECTIONS.includes(section as OrderableSection),
  );
  const hidden = ORDERABLE_SECTIONS.filter((section) => !visible.includes(section));
  const rows = [...visible, ...hidden];

  function commit(nextVisible: OrderableSection[]) {
    const keepsHeader = layout.sectionOrder.includes('HEADER');
    const sectionOrder: Layout['sectionOrder'] = [
      ...(keepsHeader ? (['HEADER'] as const) : []),
      ...nextVisible,
    ];
    const legacy = layout.sectionOrder.indexOf('BANNERS');
    if (legacy >= 0) sectionOrder.splice(legacy, 0, 'BANNERS');
    onChange({ ...layout, sectionOrder });
  }

  function move(section: OrderableSection, direction: -1 | 1) {
    const index = visible.indexOf(section);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= visible.length) return;
    const next = [...visible];
    [next[index], next[target]] = [next[target], next[index]];
    commit(next);
  }

  function toggle(section: OrderableSection, show: boolean) {
    commit(show ? [...visible, section] : visible.filter((item) => item !== section));
  }

  return (
    <fieldset>
      <legend className="text-text-primary text-sm font-medium">Ordem das seções</legend>
      <p className="text-text-secondary mt-1 text-xs">
        A capa fica sempre no topo. Com o menu de categorias em barra fixa, ele aparece logo abaixo
        da busca.
      </p>
      <ol className="mt-3 grid gap-2">
        {rows.map((section) => {
          const index = visible.indexOf(section);
          const isVisible = index >= 0;
          const label = ORDERABLE_SECTION_LABELS[section];
          return (
            <li
              key={section}
              className={cn(
                'border-border flex min-h-11 items-center gap-2 rounded-md border px-3 py-1',
                !isVisible && 'bg-surface-secondary',
              )}
            >
              <label className="text-text-primary flex min-w-0 flex-1 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={isVisible}
                  disabled={section === 'CATALOG'}
                  onChange={(event) => toggle(section, event.target.checked)}
                />
                <span className={cn(!isVisible && 'text-text-secondary')}>{label}</span>
              </label>
              <button
                type="button"
                onClick={() => move(section, -1)}
                disabled={!isVisible || index === 0}
                aria-label={`Subir ${label}`}
                className="hover:bg-surface-secondary inline-flex h-11 w-11 items-center justify-center rounded-md disabled:opacity-30"
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => move(section, 1)}
                disabled={!isVisible || index === visible.length - 1}
                aria-label={`Descer ${label}`}
                className="hover:bg-surface-secondary inline-flex h-11 w-11 items-center justify-center rounded-md disabled:opacity-30"
              >
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
    </fieldset>
  );
}
