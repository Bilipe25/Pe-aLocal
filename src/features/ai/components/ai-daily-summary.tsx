'use client';
import { useAiScope } from '../scope';

import Link from 'next/link';
import { useState } from 'react';
import {
  ArrowRight,
  Lightbulb,
  Loader2,
  RefreshCw,
  Star,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';
import { AiMark } from '@/features/ai/components/ai-mark';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { parseSummaryHighlights } from '@/domain/ai/chat-format';
import { AiRichText } from '@/features/ai/components/ai-rich-text';
import { generateDailySummaryAction } from '@/features/ai/insight-actions';
import { cn } from '@/lib/utils';

const HIGHLIGHT_ICONS: LucideIcon[] = [TrendingUp, Star, Lightbulb];

function timeLabel(iso: string) {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );
}

function SummaryBody({ text }: { text: string }) {
  const highlights = parseSummaryHighlights(text);
  if (!highlights) {
    return <AiRichText text={text} className="text-text-primary mt-3 text-sm leading-relaxed" />;
  }
  return (
    <ul className="mt-3 grid gap-2 sm:grid-cols-3">
      {highlights.map((item, index) => {
        const Icon = HIGHLIGHT_ICONS[index] ?? AiMark;
        return (
          <li key={item.label} className="bg-surface-secondary rounded-lg p-3">
            <p className="text-garrafa-700 flex items-center gap-1.5 text-xs font-semibold">
              <Icon className="size-3.5" aria-hidden="true" />
              {item.label}
            </p>
            <p className="text-text-primary mt-1 text-sm leading-snug">{item.text}</p>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Resumo do dia feito pela IA, em três destaques. Fica guardado até o fim do
 * dia: quem volta ao painel já vê o resumo, sem gastar IA de novo. Só refaz
 * quando o lojista pede.
 */
export function AiDailySummary({
  className,
  initialSummary = null,
  overview = false,
}: {
  className?: string;
  initialSummary?: { text: string; generatedAt: string } | null;
  overview?: boolean;
}) {
  const { storeId } = useAiScope();
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState(initialSummary);
  const [remaining, setRemaining] = useState<number | null>(null);

  async function generate(refresh: boolean) {
    setLoading(true);
    const result = await generateDailySummaryAction({ refresh, storeId }).catch(() => ({
      success: false as const,
      error: { message: 'Falha na conexão. Confira os dados antes de repetir.' },
    }));
    setLoading(false);
    if (!result.success) {
      toast.error(result.error.message);
      return;
    }
    setSummary({ text: result.data.text, generatedAt: result.data.generatedAt });
    setRemaining(result.data.quota.remaining);
  }

  return (
    <section
      className={cn(
        overview
          ? 'overview-ai-summary border-t px-4 py-3'
          : 'bg-surface shadow-card rounded-xl p-4 sm:p-5',
        className,
      )}
      aria-labelledby="ai-daily-summary-title"
      aria-busy={loading}
    >
      <div
        className={
          overview ? 'flex items-center gap-3' : 'flex flex-wrap items-start justify-between gap-3'
        }
      >
        {overview && <AiMark className="text-brand-700 size-[22px] shrink-0" aria-hidden="true" />}
        <div className={overview ? 'min-w-0 flex-1' : 'min-w-0'}>
          <h2
            id="ai-daily-summary-title"
            className={
              overview
                ? 'text-[13px] leading-[18px] font-semibold'
                : 'text-heading flex items-center gap-2 font-semibold'
            }
          >
            {!overview && <AiMark className="text-garrafa-700 size-5" aria-hidden="true" />}
            {overview ? 'Resumo do dia com IA' : 'Resumo do dia'}
          </h2>
          <p
            className={
              overview
                ? 'text-text-secondary text-[13px] leading-[18px]'
                : 'text-text-secondary mt-1 text-sm'
            }
          >
            {summary
              ? `Feito às ${timeLabel(summary.generatedAt)} com os números do painel.`
              : overview
                ? 'Lê seus números de hoje e da semana e mostra o que importa em 3 pontos.'
                : 'A IA lê seus números de hoje e da semana e mostra o que importa em 3 pontos.'}
          </p>
        </div>
        {!summary ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={overview ? 'overview-button overview-soft-button shrink-0' : undefined}
            onClick={() => generate(false)}
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : !overview ? (
              <AiMark aria-hidden="true" />
            ) : null}
            {loading ? 'Analisando…' : overview ? 'Resumir' : 'Resumir meu dia'}
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => generate(true)}
            disabled={loading}
            aria-label="Atualizar resumo do dia com os números de agora"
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
        {loading && !summary && (
          <div className="mt-3 grid gap-2 sm:grid-cols-3" aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <div key={index} className="bg-surface-secondary h-20 animate-pulse rounded-lg" />
            ))}
          </div>
        )}
        {summary && (
          <>
            <SummaryBody text={summary.text} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-text-tertiary text-xs">
                A IA pode errar: confira nos relatórios.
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
