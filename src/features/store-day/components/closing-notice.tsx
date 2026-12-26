import { ArrowRight, Wallet } from 'lucide-react';
import Link from 'next/link';

import { getStoreDayNotice } from '@/server/services/store-day.service';

import { CLOSING, dayLabel, plural } from '../presentation';

/** Aviso do Início: dia sem fechar ou caixa sem o troco. Nunca impede de vender. */
export async function ClosingNotice(scope: { tenantId: string; storeId: string }) {
  const notice = await getStoreDayNotice(scope).catch(() => null);
  if (!notice) return null;
  const { forgotten } = notice;
  if (!forgotten.length && (!notice.needsOpening || notice.todayClosed)) return null;
  const title = !forgotten.length
    ? 'Com quanto o caixa começou hoje?'
    : forgotten.length === 1
      ? `${dayLabel(forgotten[0]!)} ficou sem fechar`
      : `${plural(forgotten.length, 'dia ficou', 'dias ficaram')} sem fechar`;
  return (
    <Link
      href={forgotten.length === 1 ? `${CLOSING}?date=${forgotten[0]}` : CLOSING}
      className="border-border bg-surface text-text-primary mb-4 flex min-h-14 items-center gap-3 rounded-xl border p-3"
    >
      <Wallet className="text-warning size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 font-semibold">{title}</span>
      <ArrowRight className="text-text-secondary shrink-0" aria-hidden="true" />
    </Link>
  );
}
