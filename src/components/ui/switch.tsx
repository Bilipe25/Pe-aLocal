'use client';

import * as React from 'react';
import * as SwitchPrimitives from '@radix-ui/react-switch';
import { cn } from '@/lib/utils';

const Switch = React.forwardRef<
  React.ComponentRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      'peer focus-visible:ring-brand-600 focus-visible:ring-offset-surface disabled:before:bg-surface-tertiary data-[state=checked]:before:bg-garrafa-700 relative inline-flex h-9 w-12 shrink-0 cursor-pointer items-center rounded-full border-0 bg-transparent transition-colors before:absolute before:inset-x-1 before:inset-y-2 before:rounded-full before:bg-[#d9d3c9] before:transition-colors before:duration-200 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed pointer-coarse:h-11 pointer-coarse:w-14 pointer-coarse:before:inset-y-2.5',
      className,
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        'pointer-events-none relative z-10 block size-4 rounded-full bg-white shadow-[0_1px_2px_rgb(28_25_21/0.25)] ring-0 transition-transform duration-200 ease-out data-[state=checked]:translate-x-6 data-[state=unchecked]:translate-x-2 pointer-coarse:size-5 pointer-coarse:data-[state=checked]:translate-x-8',
      )}
    />
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
