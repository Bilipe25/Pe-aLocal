'use client';

import Link from 'next/link';
import { AlertTriangle, ArrowRight, Info } from 'lucide-react';
import { AiMark } from '@/features/ai/components/ai-mark';

import type { StoreAlert } from '@/domain/ai/store-alerts';
import { requestAssistantQuestion } from '@/features/ai/assistant-events';
import { cn } from '@/lib/utils';

/**
 * "Fique de olho": alertas por regras simples (sem gastar IA). Quando o
 * assistente está disponível, cada alerta pode virar uma pergunta para ele.
 */
export function StoreAlerts({
  alerts,
  aiEnabled,
  className,
}: {
  alerts: StoreAlert[];
  aiEnabled: boolean;
  className?: string;
}) {
  if (alerts.length === 0) return null;
  return (
    <section
      className={cn('border-border bg-surface rounded-xl border', className)}
      aria-labelledby="store-alerts-title"
    >
      <h2 id="store-alerts-title" className="px-4 pt-4 pb-1 font-bold">
        Fique de olho
      </h2>
      <ul className="divide-border divide-y">
        {alerts.map((alert) => {
          const Icon = alert.tone === 'warning' ? AlertTriangle : Info;
          return (
            <li key={alert.id} className="flex gap-3 px-4 py-3">
              <span
                className={cn(
                  'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
                  alert.tone === 'warning'
                    ? 'bg-warning-light text-warning'
                    : 'bg-brand-50 text-brand-700',
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{alert.title}</p>
                <p className="text-text-secondary mt-0.5 text-sm">{alert.detail}</p>
                {(alert.href || (aiEnabled && alert.askAi)) && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {aiEnabled && alert.askAi ? (
                      <button
                        type="button"
                        onClick={() => requestAssistantQuestion(alert.askAi!)}
                        className="bg-brand-50 text-brand-700 hover:bg-brand-100 focus-visible:ring-brand-500 inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold focus-visible:ring-2 focus-visible:outline-none"
                      >
                        <AiMark className="size-3.5" aria-hidden="true" />
                        Perguntar à IA
                      </button>
                    ) : null}
                    {alert.href ? (
                      <Link
                        href={alert.href}
                        className="border-border hover:bg-surface-secondary focus-visible:ring-brand-500 inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-semibold focus-visible:ring-2 focus-visible:outline-none"
                      >
                        {alert.hrefLabel ?? 'Abrir'}
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
