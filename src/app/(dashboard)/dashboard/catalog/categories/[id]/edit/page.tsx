import { redirect } from 'next/navigation';

/** Endereço antigo da edição: agora tudo fica na página da categoria. */
export default async function EditCategoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/dashboard/catalog/categories/${encodeURIComponent(id)}`);
}
