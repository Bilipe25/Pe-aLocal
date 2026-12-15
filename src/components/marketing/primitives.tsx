import Link from 'next/link';

import { cn } from '@/lib/utils';

export const ctaPrimaryClass =
  'group inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 py-3 text-base font-semibold text-white shadow-[0_8px_20px_-8px_rgb(194_65_12/0.6)] transition-[background-color,transform,box-shadow] hover:-translate-y-px hover:bg-brand-700 hover:shadow-[0_12px_24px_-10px_rgb(194_65_12/0.7)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-600 motion-reduce:transition-none motion-reduce:hover:translate-y-0';

export const ctaSecondaryClass =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-6 py-3 text-base font-semibold text-text-primary transition-colors hover:border-border-hover hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-600';

export function Container({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={cn('mx-auto w-full max-w-6xl px-5 sm:px-6', className)}>{children}</div>;
}

export function SectionHeading({
  id,
  eyebrow,
  title,
  description,
  align = 'left',
  tone = 'light',
}: {
  id: string;
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  align?: 'left' | 'center';
  tone?: 'light' | 'dark';
}) {
  return (
    <div className={cn('mk-reveal max-w-2xl', align === 'center' && 'mx-auto text-center')}>
      {eyebrow ? (
        <p
          className={cn(
            'text-sm font-semibold',
            tone === 'dark' ? 'text-brand-300' : 'text-brand-600',
          )}
        >
          {eyebrow}
        </p>
      ) : null}
      <h2
        id={id}
        className={cn(
          'font-display mt-3 text-[2rem] leading-[1.1] font-bold tracking-[-0.02em] text-balance sm:text-[2.5rem]',
          tone === 'dark' ? 'text-papel' : 'text-text-primary',
        )}
      >
        {title}
      </h2>
      {description ? (
        <p
          className={cn(
            'mt-4 text-base leading-7 text-pretty sm:text-lg sm:leading-8',
            tone === 'dark' ? 'text-papel/75' : 'text-text-secondary',
          )}
        >
          {description}
        </p>
      ) : null}
    </div>
  );
}

export function ArrowCta({
  href,
  children,
  className,
  trackLocation,
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
  trackLocation?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(ctaPrimaryClass, className)}
      data-track="cta_click"
      data-track-location={trackLocation}
    >
      {children}
      <span
        aria-hidden="true"
        className="transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
      >
        →
      </span>
    </Link>
  );
}
