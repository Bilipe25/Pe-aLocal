import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        default: 'bg-brand-50 text-brand-700',
        solid: 'bg-brand-600 text-white',
        secondary: 'bg-surface-tertiary text-text-secondary',
        success: 'bg-success-light text-success',
        warning: 'bg-warning-light text-warning',
        destructive: 'bg-error-light text-error',
        info: 'bg-info-light text-info',
        highlight: 'bg-mostarda-light text-[#6b4a07]',
        outline: 'text-text-secondary shadow-[inset_0_0_0_1px_var(--color-border-strong)]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
