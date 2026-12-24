import { getOwnerBillingNotice } from '@/server/services/owner-billing.service';

import { BillingNoticeLink } from './billing-notice-link';

/** Aviso da mensalidade no topo do painel. Só o layout do proprietário usa. */
export async function OwnerBillingNotice({ storeId }: { storeId: string }) {
  const notice = await getOwnerBillingNotice(storeId).catch(() => null);
  if (!notice) return null;
  return (
    <BillingNoticeLink
      title={notice.title}
      body={notice.body}
      href={notice.invoice ? `/dashboard/plan/invoices/${notice.invoice.id}` : '/dashboard/plan'}
      tone={
        notice.kind === 'TRIAL_ENDING' ? 'info' : notice.kind === 'DUE_TODAY' ? 'warning' : 'error'
      }
      paused={notice.kind === 'PAUSED'}
    />
  );
}
