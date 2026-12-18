import * as React from 'react';

import { cn } from '@/lib/utils';

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'border-border-strong bg-surface text-text-primary file:text-text-primary placeholder:text-text-muted hover:border-border-hover focus-visible:border-brand-600 focus-visible:ring-brand-100 aria-invalid:border-error aria-invalid:focus-visible:ring-error-light disabled:bg-surface-secondary disabled:text-text-muted flex h-10 w-full rounded-lg border px-3 py-2 text-sm transition-[border-color,box-shadow] duration-150 file:border-0 file:bg-transparent file:text-sm file:font-medium focus-visible:ring-3 focus-visible:outline-none disabled:cursor-not-allowed pointer-coarse:min-h-11 pointer-coarse:text-base',
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';

export { Input };
