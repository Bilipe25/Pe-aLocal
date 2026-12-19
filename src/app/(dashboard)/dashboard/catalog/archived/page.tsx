import { listArchivedCatalogAction } from '@/features/catalog/actions';
import { ArchivedCatalogPanel } from '@/features/catalog/components/archived-catalog-panel';
import { CatalogPageHeading } from '@/features/catalog/components/category-preset-picker';

export const metadata = { title: 'Arquivados — Catálogo' };

export default async function ArchivedCatalogPage() {
  const { categories, products } = await listArchivedCatalogAction();

  return (
    <div>
      <CatalogPageHeading
        title="Arquivados"
        description="Categorias e produtos fora do cardápio. Restaure o que quiser de volta."
        backHref="/dashboard/catalog"
      />
      <ArchivedCatalogPanel categories={categories} products={products} />
    </div>
  );
}
