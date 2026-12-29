import { MERCHANT_BRAND_NAME, MERCHANT_LOGOS } from '@/lib/brand/merchant-brand';
import { cn } from '@/lib/utils';

const SIZES = {
  logo: { width: 1888, height: 412 },
  symbol: { width: 340, height: 340 },
} as const;

interface PratocaLogoProps {
  /** `logo`: capivara com o nome. `symbol`: só a capivara, para espaços pequenos. */
  variant?: keyof typeof MERCHANT_LOGOS;
  /** Fundo em que o logo aparece. */
  tone?: 'light' | 'dark';
  /** Deixe vazio quando o link ou o texto ao lado já diz o nome. */
  alt?: string;
  /** Defina só a altura: a largura acompanha a proporção do desenho. */
  className?: string;
}

/** Logo do sistema. Só para telas do lojista; nunca no cardápio do cliente. */
export function PratocaLogo({
  variant = 'logo',
  tone = 'light',
  alt = MERCHANT_BRAND_NAME,
  className,
}: PratocaLogoProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- SVG estático, sem otimização a fazer
    <img
      src={MERCHANT_LOGOS[variant][tone]}
      alt={alt}
      {...SIZES[variant]}
      className={cn('w-auto max-w-none object-contain', className)}
    />
  );
}
