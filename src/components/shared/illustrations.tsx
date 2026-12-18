import type { SVGProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * Ilustrações de traço do universo da cozinha, para estados vazios, erro e
 * celebração. Usam currentColor no traço e um toque de mostarda ou pimenta,
 * então acompanham o tema de quem as usa. São decorativas: sempre aria-hidden.
 */
export type IllustrationName = 'ticket' | 'pot' | 'bag' | 'plate' | 'table' | 'spill';

interface IllustrationProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IllustrationName;
}

const common = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function Shapes({ name }: { name: IllustrationName }) {
  switch (name) {
    case 'ticket':
      // Comanda presa no trilho, com uma linha destacada.
      return (
        <>
          <path {...common} d="M18 14h60" />
          <path
            {...common}
            d="M28 14v52l4-3 4 3 4-3 4 3 4-3 4 3 4-3 4 3 4-3 4 3V14"
            fill="var(--color-surface)"
          />
          <rect x="34" y="26" width="22" height="5" rx="2.5" fill="var(--color-mostarda)" />
          <path {...common} d="M34 38h28M34 46h20M34 54h24" />
          <circle cx="66" cy="28.5" r="2" fill="currentColor" />
        </>
      );
    case 'pot':
      // Panela com vapor.
      return (
        <>
          <path {...common} d="M38 18c-2 3 2 5 0 8M48 15c-2 3 2 5 0 8M58 18c-2 3 2 5 0 8" />
          <path {...common} d="M22 36h52" />
          <path
            {...common}
            d="M26 36v20a10 10 0 0 0 10 10h24a10 10 0 0 0 10-10V36"
            fill="var(--color-surface)"
          />
          <path {...common} d="M18 40h8M70 40h8" />
          <path
            d="M30 50h36v6a6 6 0 0 1-6 6H36a6 6 0 0 1-6-6z"
            fill="var(--color-mostarda)"
            opacity=".55"
          />
          <path {...common} d="M42 30h12" />
        </>
      );
    case 'bag':
      // Sacola de entrega fechada com etiqueta.
      return (
        <>
          <path {...common} d="M36 28v-4a12 12 0 0 1 24 0v4" />
          <path {...common} d="M24 28h48l-3 40H27z" fill="var(--color-surface)" />
          <rect x="38" y="40" width="20" height="13" rx="2" fill="var(--color-brand-100)" />
          <path {...common} d="M38 40h20v13H38z" />
          <path {...common} d="M42 46h12" />
        </>
      );
    case 'plate':
      // Prato vazio com talheres: nada por aqui ainda.
      return (
        <>
          <circle {...common} cx="48" cy="44" r="22" fill="var(--color-surface)" />
          <circle cx="48" cy="44" r="13" fill="var(--color-mostarda)" opacity=".28" />
          <circle {...common} cx="48" cy="44" r="13" />
          <path {...common} d="M16 26v10a4 4 0 0 0 4 4v26M20 26v10M24 26v10a4 4 0 0 1-4 4" />
          <path {...common} d="M78 66V26c-4 2-6 8-6 14v6h6" />
        </>
      );
    case 'table':
      // Mesa com toalha e vaso: salão.
      return (
        <>
          <path {...common} d="M18 44h60" />
          <path {...common} d="M22 44l-2 22M74 44l2 22M30 44v14M66 44v14" />
          <path {...common} d="M24 44c4 6 8 6 12 0 4 6 8 6 12 0 4 6 8 6 12 0 4 6 8 6 12 0" />
          <path {...common} d="M44 44v-8h8v8" fill="var(--color-surface)" />
          <path
            d="M48 36c-6-4-6-12 0-14 6 2 6 10 0 14z"
            fill="var(--color-brand-400)"
            opacity=".85"
          />
          <path {...common} d="M48 36v-8" />
        </>
      );
    case 'spill':
      // Xícara virada: algo deu errado.
      return (
        <>
          <path {...common} d="M30 30l26 8-8 24-26-8z" fill="var(--color-surface)" />
          <path {...common} d="M54 46c6 2 8 8 4 10s-8-2-6-6" />
          <path
            d="M20 60c8-2 20 2 34 0s20 4 24 2c-2 6-14 8-30 7s-28-2-28-9z"
            fill="var(--color-mostarda)"
            opacity=".45"
          />
          <path {...common} d="M64 22l4-6M70 28l7-2M60 18l-1-7" />
        </>
      );
  }
}

export function Illustration({ name, className, ...props }: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 96 80"
      aria-hidden="true"
      focusable="false"
      className={cn('text-text-primary h-20 w-24', className)}
      {...props}
    >
      <Shapes name={name} />
    </svg>
  );
}
