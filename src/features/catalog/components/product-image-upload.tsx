'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { removeProductImageAction } from '@/features/catalog/actions';
import { tenantStoreAssetUrl } from '@/features/assets/urls';
import { IMAGE_ACCEPT, uploadTenantImage } from '@/features/assets/prepare-image';

interface ProductImageUploadProps {
  productId: string;
  productName: string;
  currentImageUrl?: string | null;
}

export function ProductImageUpload({
  productId,
  productName,
  currentImageUrl,
}: ProductImageUploadProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const localPreviewRef = useRef<string | null>(null);
  const uploadInFlightRef = useRef(false);
  const [preview, setPreview] = useState<string | null>(currentImageUrl ?? null);
  const [uploading, setUploading] = useState(false);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  useEffect(
    () => () => {
      if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current);
    },
    [],
  );

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (uploadInFlightRef.current) {
      e.target.value = '';
      return;
    }

    // Preview local imediato
    const previousPreview = preview;
    const localUrl = URL.createObjectURL(file);
    if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current);
    localPreviewRef.current = localUrl;
    uploadInFlightRef.current = true;
    setPreview(localUrl);
    setImageLoadFailed(false);
    setUploading(true);

    try {
      // A foto é reduzida e comprimida no navegador antes de subir.
      const uploaded = await uploadTenantImage(file, { productId }, `Imagem de ${productName}`);

      setPreview(uploaded.url ?? tenantStoreAssetUrl(uploaded.id, 768));
      toast.success('Imagem do produto atualizada!');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao enviar imagem.');
      setPreview(previousPreview);
    } finally {
      URL.revokeObjectURL(localUrl);
      if (localPreviewRef.current === localUrl) localPreviewRef.current = null;
      uploadInFlightRef.current = false;
      setUploading(false);
      // Reset o input para permitir re-upload do mesmo arquivo
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function handleRemove(): Promise<boolean> {
    const result = await removeProductImageAction(productId);
    if (result.success) {
      setPreview(null);
      setImageLoadFailed(false);
      toast.success('Imagem removida.');
      router.refresh();
      return true;
    } else {
      toast.error(result.error.message);
      return false;
    }
  }

  const hasImage = Boolean(preview) && !imageLoadFailed;
  const removeButton = (
    <ConfirmDialog
      title="Remover foto do produto?"
      description="A foto sai do produto. Você pode enviar outra quando quiser."
      confirmLabel="Remover"
      destructive
      onConfirm={handleRemove}
      trigger={
        <Button
          type="button"
          variant="ghost"
          className="text-error hover:bg-error-light hover:text-error h-11"
        >
          <Trash2 aria-hidden="true" /> Remover
        </Button>
      }
    />
  );

  return (
    <section
      aria-label="Foto do produto"
      className="border-border bg-surface relative overflow-hidden rounded-[0.875rem] border"
    >
      {hasImage ? (
        <div className="bg-surface-secondary relative h-[11.875rem] w-full xl:h-60">
          {/* A prévia autenticada deve ser carregada diretamente pelo navegador. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={preview ?? undefined}
            alt={`Imagem de ${productName}`}
            className="h-full w-full object-cover"
            onError={() => !uploading && setImageLoadFailed(true)}
          />
          {uploading ? (
            <div className="absolute inset-0 flex items-center justify-center bg-black/40">
              <Loader2 className="h-8 w-8 animate-spin text-white" aria-label="Enviando foto" />
            </div>
          ) : (
            // Celular: botão por cima da foto, onde o polegar alcança.
            <div className="absolute bottom-2.5 left-2.5 flex gap-2 xl:hidden">
              <Button
                type="button"
                variant="outline"
                className="bg-surface h-11 shadow-[0_1px_4px_rgb(0_0_0/0.2)]"
                onClick={() => inputRef.current?.click()}
              >
                <ImagePlus aria-hidden="true" /> Trocar foto
              </Button>
              <ConfirmDialog
                title="Remover foto do produto?"
                description="A foto sai do produto. Você pode enviar outra quando quiser."
                confirmLabel="Remover"
                destructive
                onConfirm={handleRemove}
                trigger={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Remover foto"
                    className="bg-surface text-error size-11 shadow-[0_1px_4px_rgb(0_0_0/0.2)]"
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                }
              />
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="text-text-secondary hover:bg-surface-secondary hover:text-brand-700 focus-visible:ring-brand-500 flex h-[11.875rem] w-full flex-col items-center justify-center gap-2 transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50 xl:h-60"
        >
          {uploading ? (
            <Loader2 className="h-8 w-8 animate-spin" aria-label="Enviando foto" />
          ) : (
            <>
              <ImagePlus className="h-8 w-8" aria-hidden="true" />
              <span className="text-text-primary text-[0.9375rem] font-semibold">
                {imageLoadFailed ? 'Foto indisponível — enviar de novo' : 'Adicionar foto'}
              </span>
              <span className="text-[0.8125rem]">Fotos do celular são reduzidas sozinhas.</span>
            </>
          )}
        </button>
      )}

      {/* Computador: ações embaixo da foto. */}
      {hasImage && !uploading ? (
        <div className="hidden gap-2 px-4 py-3 xl:flex">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlus aria-hidden="true" /> Trocar foto
          </Button>
          {removeButton}
        </div>
      ) : null}

      {/* Input oculto */}
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        disabled={uploading}
        className="hidden"
        aria-label="Selecionar imagem do produto"
        onChange={handleFileChange}
      />
    </section>
  );
}
