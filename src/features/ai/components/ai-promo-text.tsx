'use client';

import { useState } from 'react';
import { Camera, Check, Copy, Loader2, Megaphone, MessageCircle, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import type { PromoChannel, PromoTextInput } from '@/domain/ai/promo-text';
import { generatePromoTextAction } from '@/features/ai/promo-actions';
import { ToolDialog } from '@/features/catalog/components/tool-dialog';

export type PromoFacts = Pick<PromoTextInput, 'kind' | 'title'> & { id: string };

const CHANNELS: Array<{ value: PromoChannel; label: string; icon: typeof Camera }> = [
  { value: 'INSTAGRAM', label: 'Instagram', icon: Camera },
  { value: 'WHATSAPP', label: 'WhatsApp', icon: MessageCircle },
];

/**
 * "Divulgar" numa oferta ou cupom: a IA escreve a legenda do Instagram ou a
 * mensagem do WhatsApp, o dono edita e copia. Nada é publicado nem enviado
 * sozinho.
 */
export function AiPromoText({ facts, compact = false }: { facts: PromoFacts; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<PromoChannel>('INSTAGRAM');
  const [texts, setTexts] = useState<Partial<Record<PromoChannel, string>>>({});
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = texts[channel] ?? '';

  async function generate(target: PromoChannel, previous?: string) {
    setLoading(true);
    const result = await generatePromoTextAction({ ...facts, channel: target, previous }).catch(
      () => ({
        success: false as const,
        error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
      }),
    );
    setLoading(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setTexts((current) => ({ ...current, [target]: result.data.text }));
  }

  function openDialog() {
    setOpen(true);
    if (!loading && !texts[channel]) void generate(channel);
  }

  function pickChannel(next: PromoChannel) {
    setChannel(next);
    setCopied(false);
    if (!texts[next] && !loading) void generate(next);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Não foi possível copiar. Selecione o texto e copie.');
    }
  }

  const label = `Divulgar ${facts.kind === 'COUPON' ? 'o cupom' : ''} ${facts.title}`
    .replace(/\s+/g, ' ')
    .trim();

  return (
    <>
      {compact ? (
        <Button type="button" variant="ghost" size="icon" onClick={openDialog} aria-label={label}>
          <Megaphone aria-hidden="true" />
        </Button>
      ) : (
        <Button type="button" variant="outline" onClick={openDialog}>
          <Megaphone aria-hidden="true" /> Divulgar
        </Button>
      )}
      <ToolDialog
        open={open}
        onOpenChange={setOpen}
        title="Divulgar com IA"
        description={`Texto pronto para ${facts.kind === 'COUPON' ? 'o cupom' : 'a promoção'} “${facts.title}”. Revise antes de postar.`}
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => generate(channel, text || undefined)}
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw aria-hidden="true" />
              )}
              Outra versão
            </Button>
            {channel === 'WHATSAPP' && text.trim() ? (
              <Button asChild variant="outline">
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(text)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle aria-hidden="true" /> Abrir no WhatsApp
                </a>
              </Button>
            ) : null}
            <Button type="button" onClick={copy} disabled={!text.trim() || loading}>
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied ? 'Copiado' : 'Copiar texto'}
            </Button>
          </>
        }
      >
        <div
          role="radiogroup"
          aria-label="Onde vai divulgar"
          className="bg-surface-secondary mb-3 grid grid-cols-2 gap-1 rounded-lg p-1"
        >
          {CHANNELS.map(({ value, label: channelLabel, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              disabled={loading}
              aria-checked={channel === value}
              onClick={() => pickChannel(value)}
              className={`focus-visible:ring-brand-500 flex min-h-10 items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none ${
                channel === value
                  ? 'bg-surface text-text-primary shadow-sm'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Icon className="size-4" aria-hidden="true" />
              {channelLabel}
            </button>
          ))}
        </div>
        <label htmlFor="promo-text" className="sr-only">
          Texto para divulgar
        </label>
        <div className="relative">
          <textarea
            id="promo-text"
            value={text}
            onChange={(event) =>
              setTexts((current) => ({ ...current, [channel]: event.target.value }))
            }
            rows={channel === 'INSTAGRAM' ? 10 : 7}
            maxLength={1200}
            disabled={loading && !text}
            placeholder={loading ? '' : 'Clique em “Outra versão” para gerar um texto.'}
            className="border-border bg-surface text-text-primary w-full rounded-lg border p-3 text-base leading-6 sm:text-sm"
          />
          {loading ? (
            <p
              role="status"
              className="bg-surface/80 text-text-secondary absolute inset-0 flex items-center justify-center gap-2 rounded-lg text-sm"
            >
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Escrevendo…
            </p>
          ) : null}
        </div>
        <p className="text-text-tertiary mt-2 text-xs">
          {channel === 'INSTAGRAM'
            ? 'Copie e cole na legenda do post ou do story.'
            : '“Abrir no WhatsApp” deixa você escolher o contato ou grupo antes de enviar.'}
        </p>
      </ToolDialog>
    </>
  );
}
