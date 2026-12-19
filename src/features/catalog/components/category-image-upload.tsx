'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { removeCategoryImageAction } from '@/features/catalog/catalog-tools-actions';
import { tenantStoreAssetUrl } from '@/features/assets/urls';
import { IMAGE_ACCEPT, uploadTenantImage } from '@/features/assets/prepare-image';

/** Foto da categoria, exibida no cardápio no lugar da imagem da personalização. */
export function CategoryImageUpload({
  categoryId,
  categoryName,
  imageAssetId,
}: {
  categoryId: string;
  categoryName: string;
  imageAssetId: string | null;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(
    imageAssetId ? tenantStoreAssetUrl(imageAssetId, 384) : null,
  );
  const [busy, setBusy] = useState(false);

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy) return;
    setBusy(true);
    try {
      const asset = await uploadTenantImage(
        file,
        { categoryId },
        `Imagem da categoria ${categoryName}`,
      );
      setPreview(tenantStoreAssetUrl(asset.id, 384));
      toast.success('Foto da categoria atualizada.');
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao enviar a foto.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    setBusy(true);
    const result = await removeCategoryImageAction(categoryId);
    setBusy(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setPreview(null);
    toast.success('Foto removida.');
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-text-primary text-sm font-semibold">
        Foto <span className="text-text-secondary font-normal">(opcional)</span>
      </p>
      <div className="flex items-center gap-3">
        <div className="bg-surface-tertiary text-text-muted flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-[0.625rem]">
          {busy ? (
            <Loader2 className="text-text-muted h-5 w-5 animate-spin" aria-hidden="true" />
          ) : preview ? (
            // A prévia autenticada deve ser carregada diretamente pelo navegador.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="h-full w-full object-cover" />
          ) : (
            <ImagePlus className="text-text-muted h-5 w-5" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlus aria-hidden="true" /> {preview ? 'Trocar foto' : 'Adicionar foto'}
          </Button>
          {preview && (
            <Button
              type="button"
              variant="ghost"
              className="text-error hover:bg-error-light hover:text-error h-11"
              disabled={busy}
              onClick={handleRemove}
            >
              <Trash2 aria-hidden="true" /> Remover
            </Button>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        aria-label={`Selecionar foto da categoria ${categoryName}`}
        onChange={handleFile}
      />
    </div>
  );
}
