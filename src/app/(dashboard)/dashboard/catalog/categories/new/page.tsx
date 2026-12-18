import Link from 'next/link';
import { Info } from 'lucide-react';

import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CategoryForm, type CategoryFormPreset } from '@/features/catalog/components/category-form';
import { CategoryPresetPicker } from '@/features/catalog/components/category-preset-picker';
import {
  CATEGORY_PRESETS,
  findCategoryPreset,
  findExistingCategoryForPreset,
} from '@/domain/catalog/category-presets';
import { Permission } from '@/server/permissions';
import * as categoryRepo from '@/server/repositories/category.repository';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = { title: 'Nova categoria' };

const BLANK = 'em-branco';

export default async function NewCategoryPage({
  searchParams,
}: {
  searchParams: Promise<{ modelo?: string | string[] }>;
}) {
  const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
  const { modelo } = await searchParams;
  const choice = Array.isArray(modelo) ? modelo[0] : modelo;
  const preset = findCategoryPreset(choice);
  const categories = await categoryRepo.listCategories(session.tenantId, store.id);

  // Primeiro passo: escolher de onde partir.
  if (!preset && choice !== BLANK) {
    return (
      <div className="max-w-4xl">
        <PageHeader
          title="Nova categoria"
          description="Comece por um modelo pronto ou em branco. Tudo pode ser mudado depois."
          backHref="/dashboard/catalog/categories"
        />
        <CategoryPresetPicker
          choices={CATEGORY_PRESETS.map((item) => {
            const existing = findExistingCategoryForPreset(item, categories);
            return {
              preset: item,
              existing: existing ? { id: existing.id, name: existing.name } : undefined,
            };
          })}
        />
      </div>
    );
  }

  const existing = preset ? findExistingCategoryForPreset(preset, categories) : undefined;
  const formPreset: CategoryFormPreset | undefined = preset
    ? {
        key: preset.key,
        name: preset.name,
        description: preset.description,
        weekdays: [...(preset.schedule?.weekdays ?? [])],
        startMinute: preset.schedule?.startMinute ?? null,
        endMinuteExclusive: preset.schedule?.endMinuteExclusive ?? null,
        sampleProducts: preset.products.map((product) => ({
          name: product.name,
          price: product.price,
        })),
      }
    : undefined;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={preset ? `Nova categoria: ${preset.name}` : 'Nova categoria'}
        description={
          preset
            ? 'Já deixamos nome, descrição e horário sugeridos. Ajuste o que quiser.'
            : 'Dê um nome e, se quiser, uma foto. Depois você cadastra os produtos dela.'
        }
        backHref="/dashboard/catalog/categories/new"
      />
      {existing ? (
        <p
          className="bg-info-light text-info mb-4 flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm"
          role="note"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Você já tem a categoria{' '}
            <Link
              href={`/dashboard/catalog/categories/${existing.id}`}
              className="font-semibold underline underline-offset-2"
            >
              {existing.name}
            </Link>
            . Se criar esta, o cardápio terá as duas.
          </span>
        </p>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Dados da categoria</CardTitle>
        </CardHeader>
        <CardContent>
          <CategoryForm key={preset?.key ?? BLANK} preset={formPreset} />
        </CardContent>
      </Card>
    </div>
  );
}
