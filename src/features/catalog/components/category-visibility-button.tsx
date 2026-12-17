'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { setCategoryProductsVisibilityAction } from '@/features/catalog/catalog-tools-actions';

/** Mostra de uma vez os produtos ocultos da categoria (ex.: depois de um modelo). */
export function CategoryVisibilityButton({
  categoryId,
  categoryName,
  hiddenCount,
}: {
  categoryId: string;
  categoryName: string;
  hiddenCount: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function handleClick() {
    setBusy(true);
    const result = await setCategoryProductsVisibilityAction(categoryId, true);
    setBusy(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    toast.success(`${categoryName}: ${result.data.updated} produtos agora aparecem no cardápio.`);
    router.refresh();
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={handleClick}
      disabled={busy}
      aria-label={`Mostrar no cardápio os ${hiddenCount} produtos ocultos de ${categoryName}`}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Eye aria-hidden="true" />}
      Mostrar {hiddenCount === 1 ? '1 oculto' : `${hiddenCount} ocultos`}
    </Button>
  );
}
