import { cn } from '@/lib/utils';

interface SectionHeaderProps {
  title: string;
  description?: React.ReactNode;
  /** Ação discreta à direita (link ou botão pequeno). */
  action?: React.ReactNode;
  id?: string;
  as?: 'h2' | 'h3';
  className?: string;
}

/** Título de seção sem ícone: o peso vem do texto, não de um enfeite. */
export function SectionHeader({
  title,
  description,
  action,
  id,
  as: Heading = 'h2',
  className,
}: SectionHeaderProps) {
  return (
    <div className={cn('flex items-start justify-between gap-4', className)}>
      <div className="min-w-0">
        <Heading id={id} className="text-text-primary text-heading font-semibold">
          {title}
        </Heading>
        {description ? (
          <p className="text-text-secondary mt-0.5 text-sm text-pretty">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
