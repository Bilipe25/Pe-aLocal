'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { removeOptionImageAction } from '@/features/catalog/actions';
import { tenantStoreAssetUrl } from '@/features/assets/urls';

const MAX_MB = 3;
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'];

/** Foto pequena de um sabor, enviada assim que o lojista escolhe o arquivo. */
export function OptionImageUpload({
  optionId,
  optionName,
  imageAssetId,
}: {
  optionId: string;
  optionName: string;
  imageAssetId: string | null;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(
    imageAssetId ? tenantStoreAssetUrl(imageAssetId, 192) : null,
  );
  const [busy, setBusy] = useState(false);

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy) return;
    if (file.size > MAX_MB * 1024 * 1024) {
      toast.error(`A foto deve ter no máximo ${MAX_MB} MB.`);
      return;
    }
    if (!ACCEPTED.includes(file.type)) {
      toast.error('Use PNG, JPEG, WebP ou AVIF.');
      return;
    }
    setBusy(true);
    try {
      const payload = new FormData();
      payload.set('file', file);
      payload.set('optionId', optionId);
      payload.set('altText', `Foto de ${optionName}`);
      const response = await fetch('/api/tenant/assets', { method: 'POST', body: payload });
      const body = (await response.json().catch(() => ({}))) as {
        asset?: { id: string };
        message?: string;
      };
      if (!response.ok || !body.asset) {
        throw new Error(body.message ?? 'Não foi possível enviar a foto.');
      }
      setPreview(tenantStoreAssetUrl(body.asset.id, 192));
      toast.success('Foto do sabor atualizada.');
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao enviar a foto.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    setBusy(true);
    const result = await removeOptionImageAction(optionId);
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
    <div className="flex items-center gap-3">
      <div className="border-border bg-surface-secondary flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border">
        {busy ? (
          <Loader2 className="text-text-secondary size-5 animate-spin" aria-hidden="true" />
        ) : preview ? (
          // Prévia autenticada carregada direto pelo navegador.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt={`Foto de ${optionName}`} className="size-full object-cover" />
        ) : (
          <ImagePlus className="text-text-secondary size-5" aria-hidden="true" />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          <ImagePlus aria-hidden="true" /> {preview ? 'Trocar foto' : 'Adicionar foto'}
        </Button>
        {preview && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={handleRemove}>
            <Trash2 aria-hidden="true" /> Remover
          </Button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED.join(',')}
        className="hidden"
        aria-label={`Selecionar foto de ${optionName}`}
        onChange={handleFile}
      />
    </div>
  );
}
