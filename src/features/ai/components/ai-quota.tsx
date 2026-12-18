'use client';

import Link from 'next/link';
import { ArrowRight, Moon } from 'lucide-react';

import { aiQuotaLevel, aiQuotaUpgrade } from '@/domain/ai/limits';
import { cn } from '@/lib/utils';

const LEVEL_STYLES = {
  ok: { pill: 'bg-surface-secondary text-text-secondary', bar: 'bg-brand-500' },
  low: { pill: 'bg-warning-light text-text-primary', bar: 'bg-warning' },
  out: { pill: 'bg-error-light text-error', bar: 'bg-error' },
} as const;

/** "8 de 10 hoje" com uma barrinha que esvazia conforme o uso. */
export function AiQuotaPill({
  remaining,
  limit,
}: {
  remaining: number | null;
  limit: number | null;
}) {
  if (remaining === null) {
    return (
      <span className="bg-surface-secondary text-text-tertiary rounded-full px-2.5 py-1 text-xs font-semibold">
        …
      </span>
    );
  }
  const level = limit ? aiQuotaLevel(remaining, limit) : remaining > 0 ? 'ok' : 'out';
  const percent = limit ? Math.max(0, Math.min(100, (remaining / limit) * 100)) : 100;
  const label =
    limit !== null
      ? `${remaining} de ${limit} hoje`
      : `${remaining} ${remaining === 1 ? 'pergunta' : 'perguntas'} hoje`;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-semibold',
        LEVEL_STYLES[level].pill,
      )}
      title="Pedidos de IA que ainda restam hoje (perguntas, resumos, textos)"
    >
      {limit !== null ? (
        <span
          className="bg-border/70 relative hidden h-1.5 w-8 overflow-hidden rounded-full sm:block"
          aria-hidden="true"
        >
          <span
            className={cn('absolute inset-y-0 left-0 rounded-full', LEVEL_STYLES[level].bar)}
            style={{ width: `${percent}%` }}
          />
        </span>
      ) : null}
      {label}
    </span>
  );
}

/**
 * Aviso quando a cota está no fim ou acabou, com a próxima faixa de plano.
 * Some quando ainda há folga.
 */
export function AiQuotaNotice({
  remaining,
  limit,
  className,
}: {
  remaining: number | null;
  limit: number | null;
  className?: string;
}) {
  if (remaining === null || limit === null) return null;
  const level = aiQuotaLevel(remaining, limit);
  if (level === 'ok') return null;
  const upgrade = aiQuotaUpgrade(limit);
  return (
    <div
      className={cn(
        'flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-sm',
        level === 'out' ? 'bg-error-light' : 'bg-warning-light',
        className,
      )}
      role="status"
    >
      <Moon className="text-text-secondary mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {level === 'out'
            ? `Você usou os ${limit} pedidos de IA de hoje`
            : `Restam ${remaining} ${remaining === 1 ? 'pedido' : 'pedidos'} de IA hoje`}
        </p>
        <p className="text-text-secondary mt-0.5">
          A cota volta à meia-noite.
          {upgrade ? ` No plano ${upgrade.planLabel}, são ${upgrade.limit} por dia.` : ''}
        </p>
        {upgrade ? (
          <Link
            href="/dashboard/plan"
            className="text-brand-700 mt-1 inline-flex min-h-9 items-center gap-1 text-sm font-semibold hover:underline"
          >
            Ver planos <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </div>
  );
}
