import Link from 'next/link';
import {
  ArrowLeft,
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
import { cn } from '@/lib/utils';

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
  'group bg-surface focus-visible:ring-brand-500 flex min-h-[9.375rem] flex-col gap-1.5 rounded-[0.875rem] p-3.5 text-left transition-[border-color,box-shadow] duration-150 hover:border-brand-500! hover:shadow-sm focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none';

function sampleLabel(count: number): string {
  return count === 1 ? '1 produto de exemplo' : `${count} produtos de exemplo`;
}

/** Topo das páginas do catálogo: voltar, título e explicação. */
export function CatalogPageHeading({
  title,
  description,
  backHref,
}: {
  title: string;
  description: string;
  backHref: string;
}) {
  return (
    <div className="-mx-2 flex items-start gap-0.5 pb-1.5 xl:mx-0 xl:items-center xl:gap-2 xl:pb-5">
      <Link
        href={backHref}
        aria-label="Voltar"
        className="text-text-secondary hover:bg-surface-secondary focus-visible:ring-brand-500 flex size-11 shrink-0 items-center justify-center rounded-[0.625rem] focus-visible:ring-2 focus-visible:outline-none"
      >
        <ArrowLeft className="size-5" aria-hidden="true" />
      </Link>
      <div className="min-w-0 flex-1">
        <h1 className="font-display text-text-primary text-[1.75rem] leading-tight font-semibold break-words xl:text-4xl">
          {title}
        </h1>
        <p className="text-text-secondary mt-0.5 text-sm xl:text-[0.9375rem]">{description}</p>
      </div>
    </div>
  );
}

/** Grade de pontos de partida para uma categoria nova. */
export function CategoryPresetPicker({ choices }: { choices: PresetChoice[] }) {
  const available = choices.filter((choice) => !choice.existing);
  const taken = choices.filter((choice) => choice.existing);

  return (
    <div className="flex flex-col gap-3 xl:gap-5">
      <ul
        className="grid grid-cols-2 gap-2.5 xl:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] xl:gap-4"
        aria-label="Modelos de categoria"
      >
        <li className="flex">
          <Link
            href="/dashboard/catalog/categories/new?modelo=em-branco"
            className={cn(cardClass, 'border-text-muted! w-full border-[1.5px] border-dashed')}
          >
            <span className="bg-brand-50 text-brand-700 flex size-10 items-center justify-center rounded-[0.625rem]">
              <PencilLine className="size-5" aria-hidden="true" />
            </span>
            <span className="text-text-primary mt-1 text-[0.9375rem] font-bold">Em branco</span>
            <span className="text-text-secondary text-[0.8125rem]">
              Dê o nome que quiser e cadastre os produtos do zero.
            </span>
          </Link>
        </li>
        {available.map(({ preset }) => {
          const Icon = ICONS[preset.icon];
          const sampleCount = preset.products.length;
          const footer = [preset.schedule?.label, sampleCount > 0 ? sampleLabel(sampleCount) : null]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={preset.key} className="flex">
              <Link
                href={`/dashboard/catalog/categories/new?modelo=${preset.key}`}
                className={cn(cardClass, 'border-border w-full border')}
              >
                <span className="bg-brand-50 text-brand-700 flex size-10 items-center justify-center rounded-[0.625rem]">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="text-text-primary mt-1 text-[0.9375rem] font-bold">
                  {preset.name}
                </span>
                <span className="text-text-secondary text-[0.8125rem]">{preset.description}</span>
                {footer ? (
                  <span className="text-text-secondary mt-auto flex items-center gap-1 pt-1 text-xs">
                    {preset.schedule ? (
                      <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                    ) : null}
                    {footer}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>

      {taken.length > 0 ? (
        <>
          <h2 className="text-text-secondary pt-2 text-sm font-bold xl:text-[0.9375rem]">
            Você já tem estas
          </h2>
          <ul
            aria-label="Modelos que você já tem"
            className="border-border bg-surface rounded-[0.875rem] border xl:grid xl:grid-cols-[repeat(auto-fill,minmax(18.75rem,1fr))] xl:gap-3 xl:border-0 xl:bg-transparent"
          >
            {taken.map(({ preset, existing }, index) => {
              const Icon = ICONS[preset.icon];
              return (
                <li
                  key={preset.key}
                  className={cn(
                    'xl:border-border! xl:bg-surface flex min-h-[3.75rem] items-center gap-3 py-2 pr-1.5 pl-3.5 xl:min-h-16 xl:rounded-[0.875rem] xl:border xl:pr-2',
                    index > 0 &&
                      'max-xl:border-t max-xl:border-[rgb(28_25_21/0.07)]! max-xl:dark:border-white/[0.07]!',
                  )}
                >
                  <span className="bg-surface-tertiary text-text-secondary flex size-9 shrink-0 items-center justify-center rounded-[0.625rem]">
                    <Icon className="size-[1.125rem]" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-text-primary block text-[0.9375rem] font-semibold">
                      {preset.name}
                    </span>
                    <Link
                      href={`/dashboard/catalog/categories/${existing!.id}`}
                      className="text-text-secondary hover:text-text-primary focus-visible:ring-brand-500 rounded text-[0.8125rem] hover:underline focus-visible:ring-2 focus-visible:outline-none"
                    >
                      Você já tem “{existing!.name}”
                    </Link>
                  </span>
                  <Link
                    href={`/dashboard/catalog/categories/new?modelo=${preset.key}`}
                    className="text-brand-700 hover:bg-brand-50 focus-visible:ring-brand-500 inline-flex h-11 shrink-0 items-center rounded-[0.625rem] px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:outline-none"
                  >
                    Usar mesmo assim
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}
