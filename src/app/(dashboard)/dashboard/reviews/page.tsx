import Link from 'next/link';
import { redirect } from 'next/navigation';

import { AiReviewReply } from '@/features/ai/components/ai-review-reply';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { hasTenantPermission, Permission } from '@/server/permissions';
import { isAiAvailable } from '@/server/services/ai-assistant.service';
import { listDashboardReviews } from '@/server/services/order-review.service';
import { getActiveStoreContext } from '@/server/services/store-context.service';

export const metadata = { title: 'Avaliações' };

const TABS = [
  { filter: 'all', href: '/dashboard/reviews', label: 'Todas', empty: 'Ainda sem avaliações.' },
  {
    filter: 'pending',
    href: '/dashboard/reviews?pending=1',
    label: 'Precisam de resposta',
    empty: 'Nenhuma avaliação precisa de resposta.',
  },
  {
    filter: 'unanswered',
    href: '/dashboard/reviews?unanswered=1',
    label: 'Sem resposta',
    empty: 'Nenhuma avaliação sem resposta.',
  },
] as const;

export default async function ReviewsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await getActiveStoreContext(Permission.VIEW_STORE_OVERVIEW);
  if (!context) redirect('/dashboard/stores');
  const params = await searchParams;
  const page = Math.max(1, Math.min(10000, Number.parseInt(String(params.page), 10) || 1));
  const filter =
    params.pending === '1' ? 'pending' : params.unanswered === '1' ? 'unanswered' : 'all';
  const { count, items } = await listDashboardReviews(
    context.session.tenantId,
    context.store.id,
    page,
    filter,
  );
  const canReply = hasTenantPermission(context.session, Permission.VIEW_BASIC_REPORTS);
  const aiEnabled = canReply && isAiAvailable();
  const pageHref = (n: number) =>
    `/dashboard/reviews?page=${n}${filter === 'all' ? '' : `&${filter}=1`}`;
  return (
    <div>
      <PageHeader
        title="Avaliações"
        description="Acompanhe o que os clientes dizem sobre seus pedidos."
        actions={
          <Button asChild variant="outline">
            <Link href="/dashboard">Visão geral</Link>
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <Button key={tab.filter} asChild variant={filter === tab.filter ? 'default' : 'outline'}>
            <Link href={tab.href} aria-current={filter === tab.filter ? 'page' : undefined}>
              {tab.label}
            </Link>
          </Button>
        ))}
      </div>
      <section className="bg-surface divide-y rounded-xl border">
        {items.length === 0 && (
          <p className="text-text-secondary p-4">
            {TABS.find((tab) => tab.filter === filter)?.empty}
          </p>
        )}
        {items.map((review) => (
          <article key={review.orderId} className="p-4">
            <p className="font-semibold">
              <span
                role="img"
                aria-label={`${review.rating} de 5 estrelas`}
                className="text-amber-600"
              >
                {'★'.repeat(review.rating)}
                {'☆'.repeat(5 - review.rating)}
              </span>{' '}
              · Pedido #{review.orderNumber}
              {review.customerName ? ` · ${review.customerName}` : ''}
            </p>
            {review.comment && (
              <p className="text-text-secondary mt-2 break-words">“{review.comment}”</p>
            )}
            {canReply && (
              <AiReviewReply
                orderId={review.orderId}
                answered={review.answered}
                aiEnabled={aiEnabled}
              />
            )}
          </article>
        ))}
      </section>
      <nav
        className="mt-4 flex items-center justify-between gap-2"
        aria-label="Páginas de avaliações"
      >
        {page > 1 ? (
          <Button asChild variant="outline">
            <Link href={pageHref(page - 1)}>Anterior</Link>
          </Button>
        ) : (
          <span />
        )}
        <span className="text-text-secondary text-sm">
          Página {page} de {Math.max(1, Math.ceil(count / 20))}
        </span>
        {page * 20 < count ? (
          <Button asChild variant="outline">
            <Link href={pageHref(page + 1)}>Próxima</Link>
          </Button>
        ) : (
          <span />
        )}
      </nav>
    </div>
  );
}
