import { MERCHANT_BRAND_NAME } from '@/lib/brand/merchant-brand';
import { PageHeader } from '@/components/shared/page-header';
import { formatBillingMonth, toBillingFilter } from '@/domain/billing/store-billing-status';
import {
  billingHref,
  BillingList,
  BillingTotals,
  MissingSetupNotice,
} from '@/features/billing/components/billing-board';
import { StoreBillingPanel } from '@/features/billing/components/store-billing-panel';
import { cn } from '@/lib/utils';
import { getBillingBoard, getStoreBillingDetail } from '@/server/services/admin-billing.service';

export const metadata = { title: 'Cobranças' };

type Param = string | string[] | undefined;
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

export default async function AdminBillingPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: Param; q?: Param; page?: Param; store?: Param }>;
}) {
  const params = await searchParams;
  const filter = toBillingFilter(first(params.filter));
  const query = (first(params.q) ?? '').slice(0, 80);
  const page = Math.trunc(Number(first(params.page))) || 1;
  const storeId = first(params.store);
  const [board, detail] = await Promise.all([
    getBillingBoard({ filter, query, page }),
    storeId ? getStoreBillingDetail(storeId) : null,
  ]);
  const month = formatBillingMonth(board.today.slice(0, 7));

  return (
    <div className={cn(detail && 'items-start gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_23rem]')}>
      {/* No celular o detalhe ocupa a tela; no computador fica ao lado da lista. */}
      <div className={cn('min-w-0', detail && 'hidden lg:block')}>
        <PageHeader
          title="Cobranças"
          description={`${month[0]!.toUpperCase()}${month.slice(1)}. Mensalidades das lojas no ${MERCHANT_BRAND_NAME}.`}
        />
        <MissingSetupNotice missing={board.missingSetup} />
        <BillingTotals totals={board.totals} />
        <BillingList
          board={board}
          filter={filter}
          query={query}
          selectedId={detail?.scope.storeId}
        />
      </div>
      {detail ? (
        <StoreBillingPanel
          key={detail.scope.storeId}
          detail={detail}
          backHref={billingHref({ filter, query, page: board.page })}
        />
      ) : null}
    </div>
  );
}
