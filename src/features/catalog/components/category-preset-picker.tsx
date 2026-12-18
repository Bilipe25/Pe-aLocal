import Link from 'next/link';
import {
  ArrowRight,
  CakeSlice,
  Beer,
  Clock,
  Coffee,
  CookingPot,
  CupSoda,
  IceCreamBowl,
  Package,
  PencilLine,
  Pizza,
  Popcorn,
  Sandwich,
  type LucideIcon,
} from 'lucide-react';

import type { CategoryPreset, CategoryPresetIcon } from '@/domain/catalog/category-presets';

const ICONS: Record<CategoryPresetIcon, LucideIcon> = {
  sandwich: Sandwich,
  pizza: Pizza,
  popcorn: Popcorn,
  'cooking-pot': CookingPot,
  'ice-cream': IceCreamBowl,
  'cup-soda': CupSoda,
  cake: CakeSlice,
  package: Package,
  coffee: Coffee,
  beer: Beer,
};

export interface PresetChoice {
  preset: CategoryPreset;
  /** Categoria da loja que já cobre este modelo. */
  existing?: { id: string; name: string };
}

const cardClass =
  'group border-border bg-surface focus-visible:ring-brand-500 relative flex min-h-28 flex-col gap-2 rounded-xl border p-4 text-left transition-[border-color,box-shadow,background-color] duration-150 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

/** Grade de pontos de partida para uma categoria nova. */
export function CategoryPresetPicker({ choices }: { choices: PresetChoice[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Modelos de categoria">
      <li>
        <Link
          href="/dashboard/catalog/categories/new?modelo=em-branco"
          className={`${cardClass} hover:border-brand-500 border-dashed hover:shadow-sm`}
        >
          <span className="bg-surface-secondary text-text-secondary flex h-10 w-10 items-center justify-center rounded-lg">
            <PencilLine className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="text-text-primary font-semibold">Em branco</span>
          <span className="text-text-secondary text-sm">
            Dê o nome que quiser e cadastre os produtos do zero.
          </span>
        </Link>
      </li>
      {choices.map(({ preset, existing }) => {
        const Icon = ICONS[preset.icon];
        const sampleCount = preset.products.length;
        if (existing) {
          return (
            <li key={preset.key}>
              <Link
                href={`/dashboard/catalog/categories/${existing.id}`}
                className={`${cardClass} bg-surface-secondary/60 hover:border-border-strong`}
                aria-label={`${preset.name}: você já tem a categoria ${existing.name}. Abrir`}
              >
                <span className="bg-surface text-text-muted flex h-10 w-10 items-center justify-center rounded-lg">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-text-secondary font-semibold">{preset.name}</span>
                <span className="text-text-muted mt-auto inline-flex items-center gap-1 text-xs font-medium">
                  Você já tem “{existing.name}” · abrir
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          );
        }
        return (
          <li key={preset.key}>
            <Link
              href={`/dashboard/catalog/categories/new?modelo=${preset.key}`}
              className={`${cardClass} hover:border-brand-500 hover:shadow-sm`}
            >
              <span className="bg-brand-50 text-brand-700 flex h-10 w-10 items-center justify-center rounded-lg">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-text-primary font-semibold">{preset.name}</span>
              <span className="text-text-secondary text-sm">{preset.description}</span>
              {preset.schedule || sampleCount > 0 ? (
                <span className="text-text-muted mt-auto flex flex-wrap gap-x-3 gap-y-1 pt-1 text-xs">
                  {preset.schedule ? (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {preset.schedule.label}
                    </span>
                  ) : null}
                  {sampleCount > 0 ? (
                    <span>
                      {sampleCount === 1
                        ? '1 produto de exemplo'
                        : `${sampleCount} produtos de exemplo`}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
