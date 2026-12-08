import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

interface PageHeaderProps {
  title: string;
  description?: string;
  backHref?: string;
  actions?: React.ReactNode;
}

export function PageHeader({ title, description, backHref, actions }: PageHeaderProps) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="flex min-w-0 items-start gap-2 sm:gap-3">
        {backHref && (
          <Link
            href={backHref}
            aria-label={`Voltar: ${title}`}
            className="text-text-secondary hover:bg-surface-secondary hover:text-text-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
        )}
        <div className="min-w-0">
          <h1 className="text-text-primary text-xl leading-tight font-bold text-balance sm:text-2xl">
            {title}
          </h1>
          {description && (
            <p className="text-text-secondary mt-1 text-sm leading-snug">{description}</p>
          )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>}
    </div>
  );
}
