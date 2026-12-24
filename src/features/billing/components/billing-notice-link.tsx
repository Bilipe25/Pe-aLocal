'use client';

import { ChevronRight, CircleAlert, Clock } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils';

const TONES = {
  info: 'bg-info-light text-info',
  warning: 'bg-warning-light text-warning',
  error: 'bg-error-light text-error',
} as const;

/** Some onde o assunto já está na tela: Plano e cobrança e a tela de pausa. */
export function BillingNoticeLink({
  title,
  body,
  href,
  tone,
  paused,
}: {
  title: string;
  body: string;
  href: string;
  tone: keyof typeof TONES;
  paused: boolean;
}) {
  const pathname = usePathname();
  if (pathname.startsWith('/dashboard/plan') || (paused && pathname === '/dashboard')) return null;
  const Icon = tone === 'error' ? CircleAlert : Clock;
  return (
    <Link
      href={href}
      className={cn(
        'focus-visible:ring-brand-600 mb-4 flex min-h-14 items-center gap-3 rounded-xl p-4 text-sm focus-visible:ring-2 focus-visible:outline-none',
        TONES[tone],
      )}
    >
      <Icon className="size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 wrap-anywhere">
        <strong className="block">{title}</strong>
        <span className="text-text-primary">{body}</span>
      </span>
      <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
    </Link>
  );
}
