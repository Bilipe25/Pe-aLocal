import { cn } from '@/lib/utils';

interface StatProps {
  label: string;
  value: React.ReactNode;
  /** Comparação curta, como "+12% vs. ontem". */
  delta?: React.ReactNode;
  tone?: 'neutral' | 'positive' | 'negative' | 'attention';
  /** Destaca o número (por exemplo, pedidos aguardando). */
  emphasis?: boolean;
  size?: 'md' | 'lg';
  className?: string;
}

const deltaTone = {
  neutral: 'text-text-muted',
  positive: 'text-success',
  negative: 'text-error',
  attention: 'text-brand-700',
} as const;

/** Número com rótulo, para usar dentro de um <dl>. */
export function Stat({
  label,
  value,
  delta,
  tone = 'neutral',
  emphasis = false,
  size = 'md',
  className,
}: StatProps) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-lg px-3 py-2.5 sm:px-4 sm:py-3',
        emphasis ? 'bg-brand-50' : 'bg-surface-secondary',
        className,
      )}
    >
      <dt
        className={cn(
          'truncate text-xs font-medium sm:text-sm',
          emphasis ? 'text-brand-800' : 'text-text-secondary',
        )}
      >
        {label}
      </dt>
      <dd
        className={cn(
          'mt-0.5 truncate font-semibold tracking-[-0.02em]',
          size === 'lg'
            ? 'text-[1.75rem] leading-tight sm:text-[2rem]'
            : 'text-[1.375rem] leading-tight sm:text-2xl',
          emphasis ? 'text-brand-700' : 'text-text-primary',
        )}
      >
        {value}
      </dd>
      {delta ? (
        <p className={cn('mt-0.5 truncate text-xs font-medium', deltaTone[tone])}>{delta}</p>
      ) : null}
    </div>
  );
}
