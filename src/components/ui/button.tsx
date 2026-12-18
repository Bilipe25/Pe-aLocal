import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

/*
 * Botão da plataforma.
 * - Ação principal em pimenta-600 (5,2:1 com texto branco).
 * - 40 px no computador; em telas de toque a altura mínima sobe para 44 px.
 * - Resposta ao toque: leve redução de escala (desligada em movimento reduzido).
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-[background-color,box-shadow,color,transform] duration-150 ease-out active:scale-[0.98] motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:bg-surface-tertiary disabled:text-text-muted disabled:shadow-none [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-brand-600 text-white shadow-sm hover:bg-brand-700',
        destructive: 'bg-error text-white shadow-sm hover:bg-error/90',
        outline:
          'border border-border bg-surface text-text-primary shadow-sm hover:border-border-hover hover:bg-surface-secondary hover:text-text-primary',
        secondary: 'bg-surface-tertiary text-text-primary hover:bg-[#e6e0d6]',
        ghost: 'text-text-primary hover:bg-surface-secondary hover:text-text-primary',
        link: 'text-brand-700 underline-offset-4 hover:underline active:scale-100',
        inverse: 'bg-garrafa-900 text-white shadow-sm hover:bg-garrafa-800',
      },
      size: {
        default: 'h-10 px-4 pointer-coarse:min-h-11',
        sm: 'h-9 px-3 pointer-coarse:min-h-11',
        lg: 'h-11 px-5 text-base pointer-coarse:min-h-12',
        icon: 'size-10 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
