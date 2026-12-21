import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

interface PageHeaderProps {
  title: string;
  description?: string;
  backHref?: string;
  actions?: React.ReactNode;
  /** Linha curta acima do título, como a data ou o nome da loja. */
  eyebrow?: React.ReactNode;
}

/**
 * Cabeçalho de página do painel: título em Newsreader, descrição curta e ações
 * à direita. É o único lugar da página com a fonte de título grande.
 */
export function PageHeader({ title, description, backHref, actions, eyebrow }: PageHeaderProps) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-7 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
      <div className="flex min-w-0 items-start gap-2 sm:gap-3">
        {backHref && (
          <Link
            href={backHref}
            aria-label={
              /^\/dashboard\/stores\/[^/]+$/.test(backHref)
                ? 'Voltar para Minha loja'
                : `Voltar: ${title}`
            }
            className="text-text-secondary hover:bg-surface hover:text-text-primary focus-visible:ring-brand-600 -ml-2 flex size-10 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:outline-none sm:mt-0.5 pointer-coarse:size-11"
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </Link>
        )}
        <div className="min-w-0">
          {eyebrow ? <p className="text-text-muted mb-1 text-sm">{eyebrow}</p> : null}
          <h1 className="font-display text-text-primary sm:text-title text-[1.75rem] leading-[1.1] font-semibold tracking-[-0.01em] text-balance">
            {title}
          </h1>
          {description && (
            <p className="text-text-secondary mt-1.5 max-w-2xl text-sm leading-snug text-pretty sm:text-[0.9375rem]">
              {description}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>}
    </div>
  );
}
