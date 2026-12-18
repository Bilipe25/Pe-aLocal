import * as React from 'react';
import { cn } from '@/lib/utils';

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          'border-border-strong bg-surface text-text-primary placeholder:text-text-muted hover:border-border-hover focus-visible:border-brand-600 focus-visible:ring-brand-100 aria-invalid:border-error aria-invalid:focus-visible:ring-error-light disabled:bg-surface-secondary disabled:text-text-muted flex min-h-[88px] w-full rounded-lg border px-3 py-2 text-sm leading-relaxed transition-[border-color,box-shadow] duration-150 focus-visible:ring-3 focus-visible:outline-none disabled:cursor-not-allowed pointer-coarse:text-base',
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Textarea.displayName = 'Textarea';

export { Textarea };
