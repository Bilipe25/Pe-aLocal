import Link from 'next/link';

import { Illustration, type IllustrationName } from '@/components/shared/illustrations';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  /** Ícone opcional; sem ele, aparece a ilustração. */
  icon?: React.ReactNode;
  /** Ilustração de traço; o padrão é o prato vazio. */
  illustration?: IllustrationName;
  title: string;
  description: string;
  action?: React.ReactNode;
  actionLabel?: string;
  actionHref?: string;
  /** Sem superfície própria, para usar dentro de um cartão. */
  bare?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  illustration = 'plate',
  title,
  description,
  action,
  actionLabel,
  actionHref,
  bare = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'animate-rise flex flex-col items-center justify-center px-6 py-12 text-center',
        !bare && 'bg-surface shadow-card rounded-xl',
        className,
      )}
    >
      {icon ? (
        <div className="bg-garrafa-50 text-garrafa-700 mb-4 grid size-12 place-items-center rounded-full [&_svg]:size-5">
          {icon}
        </div>
      ) : (
        <Illustration name={illustration} className="mb-3" />
      )}
      <h3 className="font-display text-text-primary text-2xl leading-tight font-semibold text-balance">
        {title}
      </h3>
      <p className="text-text-secondary mt-2 max-w-sm text-sm text-pretty">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
      {actionLabel && actionHref && (
        <Button asChild className="mt-5">
          <Link href={actionHref}>{actionLabel}</Link>
        </Button>
      )}
    </div>
  );
}
