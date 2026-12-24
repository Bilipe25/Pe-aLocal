import type { ComponentProps } from 'react';

import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** Campo do PIN: teclado numérico, números escondidos e sem salvar no navegador. */
export function PinInput({
  className,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Input>, 'onChange' | 'type'> & {
  onChange: (pin: string) => void;
}) {
  return (
    <Input
      {...props}
      type="password"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={4}
      autoComplete="off"
      data-1p-ignore
      data-lpignore="true"
      onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 4))}
      className={cn('h-14 text-center text-2xl tracking-[0.5em]', className)}
    />
  );
}
