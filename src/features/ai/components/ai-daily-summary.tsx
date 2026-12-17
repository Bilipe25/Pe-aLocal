'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { generateDailySummaryAction } from '@/features/ai/insight-actions';

/**
 * Resumo do dia feito pela IA. Só roda quando o lojista pede (não gasta IA a
 * cada abertura do painel) e, se nada mudou, volta do cache sem gastar cota.
 */
export function AiDailySummary({ className }: { className?: string }) {
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);

  async function generate() {
    setLoading(true);
    const result = await generateDailySummaryAction();
    setLoading(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setSummary(result.data.text);
    setRemaining(result.data.quota.remaining);
  }

  return (
    <section
      className={`border-brand-200 bg-brand-50/60 rounded-xl border p-4 ${className ?? ''}`}
      aria-labelledby="ai-daily-summary-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="ai-daily-summary-title" className="flex items-center gap-2 font-bold">
            <Sparkles className="text-brand-600 size-5" aria-hidden="true" />
            Resumo do dia
          </h2>
          {!summary && (
            <p className="text-text-secondary mt-1 text-sm">
              A IA lê seus números de hoje e da semana e conta o que importa em poucas linhas.
            </p>
          )}
        </div>
        {!summary ? (
          <Button type="button" size="sm" onClick={generate} disabled={loading}>
            {loading ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles aria-hidden="true" />
            )}
            {loading ? 'Analisando…' : 'Resumir meu dia'}
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={generate}
            disabled={loading}
            aria-label="Atualizar resumo do dia"
          >
            {loading ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            Atualizar
          </Button>
        )}
      </div>
      <div aria-live="polite">
        {summary && (
          <>
            <p className="text-text-primary mt-3 text-sm leading-relaxed whitespace-pre-line">
              {summary}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-text-tertiary text-xs">
                Feito pela IA com os números do painel. Pode errar: confira nos relatórios.
                {remaining !== null &&
                  ` ${remaining === 1 ? 'Resta 1 pedido' : `Restam ${remaining} pedidos`} de IA hoje.`}
              </p>
              <Link
                href="/dashboard/assistant"
                className="text-brand-700 inline-flex min-h-9 items-center gap-1 text-sm font-semibold hover:underline"
              >
                Perguntar mais <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
