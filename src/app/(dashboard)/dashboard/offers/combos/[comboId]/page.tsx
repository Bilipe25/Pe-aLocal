import { redirect } from 'next/navigation';

// Edição antiga de combo. O combo tem o mesmo ID na oferta nova, que é a usada no
// cardápio; editar por aqui sobrescreveria a versão nova.
export default async function LegacyComboEditPage({
  params,
}: {
  params: Promise<{ comboId: string }>;
}) {
  const { comboId } = await params;
  redirect(`/dashboard/offers/${encodeURIComponent(comboId)}`);
}
