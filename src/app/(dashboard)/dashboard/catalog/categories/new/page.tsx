import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CategoryForm } from '@/features/catalog/components/category-form';
import { Permission } from '@/server/permissions';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = { title: 'Nova Categoria' };

export default async function NewCategoryPage() {
  await requireActiveStoreContext(Permission.MANAGE_CATALOG);

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Nova categoria"
        description="Dê um nome e, se quiser, uma foto. Depois você cadastra os produtos dela."
        backHref="/dashboard/catalog/categories"
      />
      <Card>
        <CardHeader>
          <CardTitle>Dados da categoria</CardTitle>
        </CardHeader>
        <CardContent>
          <CategoryForm />
        </CardContent>
      </Card>
    </div>
  );
}
