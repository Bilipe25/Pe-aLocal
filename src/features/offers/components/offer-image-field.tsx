'use client';
import { useRef, useState } from 'react';
import { ProductImage } from '@/components/storefront/product-image';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
export function OfferImageField({
  value,
  onChange,
  onBusy,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  onBusy: (busy: boolean) => void;
}) {
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || pending.current) return;
    const input = event.target;
    input.value = '';
    setError(null);
    if (
      file.size > 3 * 1024 * 1024 ||
      !['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(file.type)
    ) {
      setError('Use PNG, JPEG, WebP ou AVIF com até 3 MB.');
      return;
    }
    pending.current = true;
    setBusy(true);
    onBusy(true);
    try {
      const body = new FormData();
      body.set('file', file);
      body.set('altText', 'Imagem da oferta');
      const response = await fetch('/api/tenant/offers/image', { method: 'POST', body });
      const result = (await response.json()) as { asset?: { id: string }; message?: string };
      if (!response.ok || !result.asset)
        throw new Error(result.message ?? 'Não foi possível enviar a imagem.');
      onChange(result.asset.id);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Não foi possível enviar. Tente novamente.',
      );
    } finally {
      pending.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <section className="space-y-3" aria-label="Imagem da oferta">
      <Label htmlFor="offer-image">Imagem própria (opcional)</Label>
      <p className="text-text-secondary text-sm">
        Sem imagem própria, a vitrine usa a foto do produto. O envio fica na biblioteca da loja; só
        será associado após confirmar a oferta.
      </p>
      {value && (
        <div className="aspect-square w-full max-w-64 overflow-hidden rounded-xl">
          <ProductImage
            name="Prévia da imagem da oferta"
            imageUrl={null}
            imageAssetId={value}
            width={384}
            sizes="256px"
          />
        </div>
      )}
      <Input
        id="offer-image"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif"
        disabled={busy}
        onChange={upload}
      />
      <input type="hidden" name="imageAssetId" value={value ?? ''} />
      {value && (
        <Button type="button" variant="outline" disabled={busy} onClick={() => onChange(null)}>
          Usar imagem do produto
        </Button>
      )}
      {busy && <p role="status">Enviando imagem…</p>}
      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}
    </section>
  );
}
