'use client';

import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';

import { Illustration } from '@/components/shared/illustrations';
import { Button } from '@/components/ui/button';

interface AppErrorStateProps {
  error: Error & { digest?: string };
  reset: () => void;
  /** Identifica a área no log, por exemplo `DASHBOARD`. */
  scope: string;
  title: string;
  description: string;
  homeHref: string;
  homeLabel: string;
  /** Ocupa a tela inteira quando não há layout em volta. */
  fullPage?: boolean;
}

/**
 * Estado de erro das áreas da aplicação. Nunca mostra a mensagem técnica:
 * em produção o Next só entrega o `digest`, que permite localizar o erro nos logs.
 */
export function AppErrorState({
  error,
  reset,
  scope,
  title,
  description,
  homeHref,
  homeLabel,
  fullPage = false,
}: AppErrorStateProps) {
  useEffect(() => {
    console.error(`[${scope}_SEGMENT_ERROR]`, { digest: error.digest ?? 'unavailable' });
  }, [error.digest, scope]);

  const content = (
    <section
      role="alert"
      aria-live="assertive"
      className="bg-surface shadow-card animate-rise mx-auto w-full max-w-xl rounded-2xl p-6 sm:p-8"
    >
      <Illustration name="spill" className="-ml-2" />
      <h1 className="font-display text-text-primary mt-2 text-[1.75rem] leading-tight font-semibold text-balance">
        {title}
      </h1>
      <p className="text-text-secondary mt-2 text-sm text-pretty">{description}</p>
      {error.digest && (
        <p className="text-text-muted mt-3 text-xs">
          Código para o suporte: <span className="font-mono select-all">{error.digest}</span>
        </p>
      )}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Button type="button" onClick={reset}>
          <RefreshCw aria-hidden="true" /> Tentar novamente
        </Button>
        <Button asChild variant="outline">
          <Link href={homeHref}>{homeLabel}</Link>
        </Button>
      </div>
    </section>
  );

  if (!fullPage) return <div className="py-8">{content}</div>;
  return (
    <main className="bg-surface-secondary flex min-h-dvh items-center justify-center px-4 py-12">
      {content}
    </main>
  );
}
