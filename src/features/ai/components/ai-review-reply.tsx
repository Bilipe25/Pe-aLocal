'use client';

import { useState } from 'react';
import { Check, Copy, Loader2, MessageCircle, RefreshCw } from 'lucide-react';
import { AiMark } from '@/features/ai/components/ai-mark';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { generateReviewReplyAction, type ReviewReplyResult } from '@/features/ai/insight-actions';

/**
 * "Responder com IA" numa avaliação: a IA sugere a mensagem, o dono pode
 * editar e envia pelo WhatsApp do cliente (ou copia). Nada é enviado sozinho.
 */
export function AiReviewReply({ orderId }: { orderId: string }) {
  const [reply, setReply] = useState<ReviewReplyResult | null>(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  async function generate(previous?: string) {
    setLoading(true);
    const result = await generateReviewReplyAction({ orderId, previous }).catch(() => ({
      success: false as const,
      error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
    }));
    setLoading(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setReply(result.data);
    setText(result.data.text);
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

  if (!reply) {
    return (
      <button
        type="button"
        onClick={() => generate()}
        disabled={loading}
        className="text-brand-700 hover:bg-brand-50 focus-visible:ring-brand-500 mt-1.5 inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
      >
        {loading ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <AiMark className="size-3.5" aria-hidden="true" />
        )}
        {loading ? 'Escrevendo…' : 'Responder com IA'}
      </button>
    );
  }

  // O link do WhatsApp leva o texto como está agora (com as edições do dono).
  const whatsappUrl = reply.whatsappUrl
    ? reply.whatsappUrl.replace(/\?text=.*$/, `?text=${encodeURIComponent(text)}`)
    : null;

  return (
    <div className="bg-surface-secondary mt-2 space-y-2 rounded-lg p-2.5">
      <label className="sr-only" htmlFor={`reply-${orderId}`}>
        Resposta para o cliente
      </label>
      <textarea
        id={`reply-${orderId}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={3}
        maxLength={600}
        className="border-border bg-surface text-text-primary w-full rounded-lg border p-2.5 text-base sm:text-sm"
      />
      <div className="flex flex-wrap gap-2">
        {whatsappUrl ? (
          <Button asChild size="sm">
            <a href={whatsappUrl} target="_blank" rel="noreferrer">
              <MessageCircle aria-hidden="true" /> Enviar no WhatsApp
            </a>
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" onClick={copy} disabled={!text.trim()}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Copiado' : 'Copiar'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => generate(text)}
          disabled={loading}
        >
          {loading ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw aria-hidden="true" />
          )}
          Outra versão
        </Button>
      </div>
      {!reply.whatsappUrl ? (
        <p className="text-text-tertiary text-xs">
          Esse pedido não tem um celular válido: copie e envie por onde preferir.
        </p>
      ) : null}
    </div>
  );
}
