'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  CircleCheck,
  CirclePause,
  CirclePlus,
  ClockPlus,
  Clock,
  ClockAlert,
  ExternalLink,
  PackageX,
  Star,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import {
  MobileStoreStatus,
  type DashboardStoreStatus,
} from '@/components/dashboard/mobile-store-status';
import { PushOffBanner } from '@/components/dashboard/push-off-banner';
import { Button } from '@/components/ui/button';
import {
  lateOrdersCopy,
  pendingReviewsCopy,
  staleOrdersCopy,
} from '@/domain/notifications/pendings';
import { AiDailySummary } from '@/features/ai/components/ai-daily-summary';
import { AiReviewReply } from '@/features/ai/components/ai-review-reply';
import { setProductAvailabilityAction } from '@/features/catalog/actions';
import { OptionStockSheet } from '@/features/catalog/components/option-stock-sheet';
import { toggleStoreStatusAction } from '@/features/stores/actions';
import { ExtraPrepSheet } from '@/features/stores/components/extra-prep-sheet';
import { StoreWhatsappInvite } from '@/features/store-whatsapp/components/store-whatsapp-invite';
import { StoreShareCard } from '@/features/stores/components/store-share-card';
import type { EffectiveStoreAvailability } from '@/features/stores/availability';
import { businessDate, type StoreSchedule } from '@/features/stores/next-business-day';
import { panelTransition } from '@/features/stores/panel-hours';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import { useOrderRealtime } from '@/hooks/use-order-realtime';
import { orderPollingInterval } from '@/hooks/use-orders';
import { runOrderQuery } from '@/features/orders/query-client';
import { orderQueryKeys } from '@/lib/query/keys/orders';
import { cn, formatCurrency } from '@/lib/utils';
import type { ExtraPrepSummaryDto } from '@/types/extra-prep';
import type { OptionStockSummaryDto } from '@/types/option-stock';
import type { ActiveOrderCountsDTO, DailyOrderMetricsDTO } from '@/types/order-query';
import type { getDashboardReviewSummary } from '@/server/services/order-review.service';

type Reviews = Awaited<ReturnType<typeof getDashboardReviewSummary>>;
type SoldOutProduct = { id: string; name: string; version: number };
type OverviewProps = {
  store: { id: string; name: string; url: string; timeZone: string };
  /** Horários da loja: a madrugada conta para a noite anterior. */
  schedule: StoreSchedule;
  initialNow: string;
  authorizationScope: string;
  availability: EffectiveStoreAvailability | null;
  storeStatus: DashboardStoreStatus | null;
  orderCounts: ActiveOrderCountsDTO | null;
  dailyMetrics: DailyOrderMetricsDTO | null;
  soldOut: SoldOutProduct[] | null;
  canMarkOutToday?: boolean;
  outToday?: OptionStockSummaryDto | null;
  canAddPrepTime?: boolean;
  extraPrep?: ExtraPrepSummaryDto | null;
  reviews: Reviews | null;
  canManageAvailability: boolean;
  canOperatePos: boolean;
  /** Sem acesso aos pedidos, a pessoa não vê a fila nem os números deles. */
  canViewOrders: boolean;
  canViewReports: boolean;
  canReply: boolean;
  aiEnabled: boolean;
  savedSummary: { text: string; generatedAt: string } | null;
  setup?: ReactNode;
  /** Convite discreto para "WhatsApp da loja". */
  inviteToWhatsapp?: boolean;
};

const ORDERS = '/dashboard/orders';
const SOLD_OUT = '/dashboard/catalog?filter=sold-out';
const REVIEWS = '/dashboard/reviews';

function plural(count: number, singular: string, multiple: string) {
  return `${count} ${count === 1 ? singular : multiple}`;
}

function OverviewDate({ initialNow, timeZone }: { initialNow: string; timeZone: string }) {
  const minute = useMinuteClock();
  const now = minute ? new Date(minute) : new Date(initialNow);
  const short = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(now)
    .replace(/\./g, '');
  const long = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(now);
  return (
    <time className="overview-date" dateTime={now.toISOString()}>
      <span className="md:hidden">{short}</span>
      <span className="hidden md:inline">{long}</span>
    </time>
  );
}

function RetryBlock({
  onRetry,
  message = 'Não foi possível carregar',
}: {
  onRetry: () => void;
  message?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm" role="status">
      <span>{message}</span>
      <Button type="button" variant="outline" className="overview-button" onClick={onRetry}>
        Tentar de novo
      </Button>
    </div>
  );
}

function PipelineTile({
  label,
  count,
  statuses,
  hot = false,
}: {
  label: string;
  count: number;
  statuses: string;
  hot?: boolean;
}) {
  return (
    <Link
      href={`${ORDERS}?statuses=${statuses}`}
      aria-label={`${label}: ${count}`}
      className={cn('overview-pipeline-tile', hot && 'overview-pipeline-hot')}
    >
      <strong>{count}</strong>
      <span>{label}</span>
    </Link>
  );
}

function OperationHero({
  data,
  onRetry,
  onChanged,
}: {
  data: OverviewProps;
  onRetry: () => void;
  onChanged: () => void;
}) {
  const { availability, storeStatus, orderCounts, store, canViewOrders } = data;
  const minute = useMinuteClock();
  const [opening, setOpening] = useState(false);
  const state = availability?.state;
  const open = availability?.acceptingOrders;
  const byHand = state === 'MANUALLY_CLOSED' || state === 'PAUSED';
  const waiting = canViewOrders ? (orderCounts?.pending ?? 0) : 0;
  const title = !canViewOrders
    ? open
      ? 'A loja está aberta'
      : 'A loja não está recebendo pedidos'
    : !orderCounts
      ? 'Fila de pedidos'
      : waiting === 0
        ? 'Nenhum pedido esperando'
        : `${plural(waiting, 'pedido esperando', 'pedidos esperando')} você`;
  const statusLabel = open
    ? 'Recebendo pedidos'
    : state === 'PAUSED'
      ? 'Pedidos pausados'
      : state === 'ON_HOLD'
        ? 'Loja pausada'
        : 'Loja fechada';
  const next = availability?.nextTransitionAt
    ? panelTransition(
        new Date(availability.nextTransitionAt),
        store.timeZone,
        new Date(minute || data.initialNow),
      )
    : null;
  const statusDetail = open
    ? next && `fecha ${next}`
    : byHand
      ? 'até você reabrir'
      : state === 'CLOSED_BY_SCHEDULE'
        ? next && `abre ${next}`
        : state === 'ON_HOLD'
          ? 'o proprietário vê aqui como voltar'
          : availability?.reason;

  async function reopen() {
    if (!storeStatus) return;
    setOpening(true);
    try {
      const result = await toggleStoreStatusAction(
        store.id,
        storeStatus.configurationVersion,
        'OPEN',
      );
      if (!result.success) {
        toast.error(result.error.message);
        return;
      }
      toast.success('A loja voltou a seguir o horário.');
      onChanged();
    } catch {
      toast.error('Não foi possível reabrir a loja. Tente de novo.');
    } finally {
      setOpening(false);
    }
  }

  function heroAction() {
    // Pausada ou fechada à mão: só quem pode reabrir vê o botão.
    if (byHand) {
      return storeStatus?.canChange ? (
        <Button
          type="button"
          className="overview-primary overview-hero-action"
          disabled={opening}
          onClick={reopen}
        >
          {opening ? 'Reabrindo…' : 'Reabrir'}
        </Button>
      ) : null;
    }
    if (waiting > 0) {
      return (
        <Button asChild className="overview-primary overview-hero-action">
          <Link href={`${ORDERS}?statuses=PENDING`}>
            {waiting === 1 ? 'Ver pedido' : 'Ver pedidos'}{' '}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </Button>
      );
    }
    const quiet =
      state === 'CLOSED_BY_SCHEDULE' && storeStatus?.canEditHours
        ? { href: `/dashboard/stores/${store.id}/hours`, label: 'Ver horários' }
        : canViewOrders
          ? { href: ORDERS, label: 'Abrir central de pedidos' }
          : null;
    return quiet ? (
      <Button asChild className="overview-hero-quiet overview-hero-action">
        <Link href={quiet.href}>
          {quiet.label} <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </Button>
    ) : null;
  }

  return (
    <section aria-label="Operação agora" className="overview-hero">
      {!availability ? (
        <RetryBlock onRetry={onRetry} message="Não foi possível carregar o status da loja" />
      ) : (
        <>
          <div className="min-w-0">
            <p className="overview-operation-status">
              <span
                className={cn('overview-status-dot', open && 'overview-status-open')}
                aria-hidden="true"
              />
              <strong>{statusLabel}</strong>
              {statusDetail && <span className="text-[#B9CEC4]">· {statusDetail}</span>}
            </p>
            <h2 className="overview-operation-title">{title}</h2>
          </div>
          {!canViewOrders ? null : orderCounts ? (
            <div className="overview-pipeline">
              <PipelineTile
                label="Aguardando"
                count={orderCounts.pending}
                statuses="PENDING"
                hot={waiting > 0}
              />
              <PipelineTile
                label="Em preparo"
                count={orderCounts.preparing}
                statuses="CONFIRMED,PREPARING"
              />
              <PipelineTile
                label="Prontos/rota"
                count={orderCounts.ready}
                statuses="READY,OUT_FOR_DELIVERY"
              />
            </div>
          ) : (
            <div className="overview-pipeline">
              <RetryBlock onRetry={onRetry} message="Não foi possível carregar a fila" />
            </div>
          )}
          {heroAction()}
        </>
      )}
    </section>
  );
}

function TodoRow({
  icon: Icon,
  tone,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  tone: 'danger' | 'warning' | 'info';
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <li className="overview-todo-row">
      <span
        className={cn(
          'overview-todo-icon',
          tone === 'danger' && 'bg-error-light text-error',
          tone === 'warning' && 'bg-warning-light text-warning',
          tone === 'info' && 'bg-info-light text-info',
        )}
      >
        <Icon size={20} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-5 font-semibold">{title}</span>
        <span className="text-text-secondary mt-0.5 block text-[13px] leading-[18px]">
          {description}
        </span>
      </span>
      {action}
    </li>
  );
}

function TodoList({
  data,
  headingId,
  onRetry,
  selling,
  onResume,
}: {
  data: OverviewProps;
  headingId: string;
  onRetry: () => void;
  selling: boolean;
  onResume: (product: SoldOutProduct) => void;
}) {
  const soldOut = data.soldOut;
  const late = data.canViewOrders ? (data.orderCounts?.late ?? 0) : 0;
  const stale = data.canViewOrders ? (data.orderCounts?.stale ?? 0) : 0;
  // Quem não pode responder vê as avaliações no cartão delas, não como pendência.
  const unanswered = data.canReply ? (data.reviews?.unansweredCount ?? 0) : 0;
  const count =
    Number(late > 0) + Number(stale > 0) + Number(!!soldOut?.length) + Number(unanswered > 0);
  const hasError =
    (data.canViewOrders && data.orderCounts === null) ||
    data.soldOut === null ||
    (data.canReply && data.reviews === null);
  const lateCopy = lateOrdersCopy(late);
  const staleCopy = staleOrdersCopy(stale);
  const reviewsCopy = pendingReviewsCopy(unanswered);

  if (!count && !hasError)
    return (
      <section
        className="overview-card flex items-center gap-3 p-4"
        aria-label="Precisa de atenção"
      >
        <span className="overview-todo-icon bg-success-light text-success">
          <CircleCheck size={22} aria-hidden="true" />
        </span>
        <div>
          <strong className="block text-[15px]">Nada pendente</strong>
          <p className="text-text-secondary text-[13px]">Está tudo em dia por aqui.</p>
        </div>
      </section>
    );
  return (
    <section className="overview-card" aria-labelledby={headingId}>
      <header className="overview-card-heading">
        <h2 id={headingId} className="overview-section-title flex-1">
          Precisa de atenção
        </h2>
        {count > 0 && (
          <span className="bg-warning-light text-warning min-w-6 rounded-full px-2 text-center text-xs leading-6 font-semibold">
            {count}
            <span className="sr-only"> {count === 1 ? 'pendência' : 'pendências'}</span>
          </span>
        )}
      </header>
      <ul className="overview-todo-list">
        {late > 0 && (
          <TodoRow
            icon={ClockAlert}
            tone="danger"
            title={lateCopy.title}
            description={lateCopy.body}
            action={
              <Button asChild variant="outline" className="overview-button">
                <Link href={`${ORDERS}?delayed=1`}>Ver</Link>
              </Button>
            }
          />
        )}
        {stale > 0 && (
          <TodoRow
            icon={Clock}
            tone="warning"
            title={staleCopy.title}
            description={staleCopy.body}
            action={
              <Button asChild variant="outline" className="overview-button">
                <Link href={`${ORDERS}/antigos`}>Revisar</Link>
              </Button>
            }
          />
        )}
        {unanswered > 0 && (
          <TodoRow
            icon={Star}
            tone="info"
            title={reviewsCopy.title}
            description={reviewsCopy.body}
            action={
              <Button asChild variant="outline" className="overview-button">
                <Link href={`${REVIEWS}?pending=1`}>Responder</Link>
              </Button>
            }
          />
        )}
        {!!soldOut?.length && (
          <TodoRow
            icon={PackageX}
            tone="warning"
            title={
              soldOut.length === 1
                ? `${soldOut[0].name} está esgotado`
                : plural(soldOut.length, 'produto esgotado', 'produtos esgotados')
            }
            description={
              soldOut.length === 1
                ? 'Aparece no cardápio, mas ninguém consegue pedir.'
                : 'Volte a vender os produtos disponíveis.'
            }
            action={
              soldOut.length === 1 && data.canManageAvailability ? (
                <Button
                  type="button"
                  variant="outline"
                  className="overview-button"
                  disabled={selling}
                  onClick={() => onResume(soldOut[0])}
                >
                  {selling ? 'Salvando…' : 'Vender'}
                </Button>
              ) : (
                <Button asChild variant="outline" className="overview-button">
                  <Link href={SOLD_OUT}>{data.canManageAvailability ? 'Vender' : 'Ver'}</Link>
                </Button>
              )
            }
          />
        )}
      </ul>
      {hasError && <RetryBlock onRetry={onRetry} />}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="overview-stat">
      <dt>{label}</dt>
      <dd className="overview-stat-value">{value}</dd>
    </div>
  );
}

function StatGrid({ data, onRetry }: { data: OverviewProps; onRetry: () => void }) {
  const metrics = data.dailyMetrics;
  if (!data.canViewOrders) return null;
  const orders = metrics?.orderCount ?? 0;
  return (
    <section className="overview-card" aria-labelledby="overview-today">
      <header className="overview-card-heading">
        <h2 id="overview-today" className="overview-section-title flex-1">
          Hoje
        </h2>
        {data.canViewReports && (
          <Link className="overview-text-action" href="/dashboard/reports">
            Relatórios
          </Link>
        )}
      </header>
      {metrics ? (
        <>
          <dl className="overview-stats">
            {metrics.financialMetricsVisible ? (
              <>
                <div className="overview-stat overview-stat-main">
                  <dt>Vendas</dt>
                  <dd className="overview-stat-value">{formatCurrency(metrics.grossSales ?? 0)}</dd>
                  <dd className="overview-stat-caption">
                    {orders === 0
                      ? 'Os números aparecem com o primeiro pedido.'
                      : metrics.pendingRevenue
                        ? `Falta receber ${formatCurrency(metrics.pendingRevenue)}`
                        : 'Tudo recebido'}
                  </dd>
                </div>
                <Stat label="Pedidos" value={String(orders)} />
                <Stat label="Concluídos" value={String(metrics.completedCount)} />
                <Stat
                  label="Média"
                  value={
                    metrics.averageTicket === null ? '—' : formatCurrency(metrics.averageTicket)
                  }
                />
              </>
            ) : (
              <>
                <Stat label="Pedidos" value={String(orders)} />
                <Stat label="Concluídos" value={String(metrics.completedCount)} />
                <Stat label="Em andamento" value={String(metrics.activeCount)} />
              </>
            )}
          </dl>
          {data.aiEnabled && orders > 0 && (
            <AiDailySummary
              key={businessDate(data.schedule, new Date(data.initialNow))}
              overview
              initialSummary={data.savedSummary}
            />
          )}
        </>
      ) : (
        <RetryBlock onRetry={onRetry} />
      )}
    </section>
  );
}

function ShortcutText({
  icon: Icon,
  label,
  active,
}: {
  icon: LucideIcon;
  label: ReactNode;
  /** O que está ligado agora, como "+20 min". */
  active: string | null;
}) {
  return (
    <>
      <Icon size={24} aria-hidden="true" />
      <span className="overview-shortcut-label">{label}</span>
      {active && <span className="overview-shortcut-active">{active}</span>}
    </>
  );
}

function Shortcuts({ data, onChanged }: { data: OverviewProps; onChanged: () => void }) {
  const [stockOpen, setStockOpen] = useState(false);
  const [prepOpen, setPrepOpen] = useState(false);
  const minute = useMinuteClock();
  const { storeStatus, store } = data;
  const out = data.outToday?.names.length ?? 0;
  // Some sozinho na hora marcada, sem esperar a página recarregar.
  const extra =
    data.extraPrep && Date.parse(data.extraPrep.until) > (minute || Date.parse(data.initialNow))
      ? data.extraPrep
      : null;
  // Pausar a loja continua só com o proprietário, na mesma janela de sempre.
  const pausable = storeStatus?.canChange && storeStatus.state !== 'ON_HOLD' ? storeStatus : null;
  const paused = pausable?.state === 'PAUSED';
  if (!data.canAddPrepTime && !data.canMarkOutToday && !pausable) return null;
  return (
    <section aria-label="Atalhos">
      <h2 className="overview-section-title mb-2">Atalhos</h2>
      <div className="overview-shortcuts">
        {data.canAddPrepTime && (
          <button
            type="button"
            className="overview-shortcut"
            data-active={extra ? true : undefined}
            onClick={() => setPrepOpen(true)}
          >
            <ShortcutText
              icon={ClockPlus}
              label="Mais tempo"
              active={extra ? `+${extra.minutes} min` : null}
            />
          </button>
        )}
        {data.canMarkOutToday && (
          <button
            type="button"
            className="overview-shortcut"
            data-active={out > 0 || undefined}
            onClick={() => setStockOpen(true)}
          >
            <ShortcutText
              icon={PackageX}
              label="Acabou hoje"
              active={out > 0 ? `${out} em falta` : null}
            />
          </button>
        )}
        {pausable && (
          <MobileStoreStatus
            storeStatus={pausable}
            share={{ storeName: store.name, storeUrl: store.url }}
            initialChoice={paused ? 'OPEN' : 'PAUSED'}
            trigger={
              <button type="button" className="overview-shortcut" data-active={paused || undefined}>
                <ShortcutText
                  icon={CirclePause}
                  label={
                    <>
                      Pausar<span className="hidden md:inline"> pedidos</span>
                    </>
                  }
                  active={paused ? 'Pausado' : null}
                />
              </button>
            }
          />
        )}
      </div>
      {data.canAddPrepTime && (
        <ExtraPrepSheet
          storeId={store.id}
          open={prepOpen}
          onOpenChange={setPrepOpen}
          onChanged={onChanged}
        />
      )}
      {data.canMarkOutToday && (
        <OptionStockSheet
          storeId={store.id}
          open={stockOpen}
          onOpenChange={setStockOpen}
          onChanged={onChanged}
        />
      )}
    </section>
  );
}

const STARS = [0, 1, 2, 3, 4];

/** 4,5 mostra quatro cheias e uma pela metade. */
function Stars({ rating, size }: { rating: number; size: number }) {
  const rounded = Math.round(rating * 2) / 2;
  return (
    <span
      role="img"
      aria-label={`${rating.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} de 5 estrelas`}
      className="inline-flex shrink-0 gap-px text-[#F0A500]"
    >
      {STARS.map((star) => {
        const filled = Math.min(1, Math.max(0, rounded - star));
        return (
          <span key={star} className="relative inline-flex" data-filled={filled}>
            <Star size={size} aria-hidden="true" />
            {filled > 0 && (
              <span
                className="absolute inset-y-0 left-0 overflow-hidden"
                style={{ width: `${filled * 100}%` }}
              >
                <Star size={size} fill="currentColor" className="max-w-none" aria-hidden="true" />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

function ReviewSummary({ data, onRetry }: { data: OverviewProps; onRetry: () => void }) {
  const reviews = data.reviews;
  const last = reviews?.recent[0];
  return (
    <section className="overview-card p-4" aria-labelledby="overview-reviews">
      <header className="mb-3 flex items-center gap-2">
        <h2 id="overview-reviews" className="overview-section-title flex-1">
          Avaliações
        </h2>
        <Link href={REVIEWS} className="overview-text-action">
          Ver todas
        </Link>
      </header>
      {!reviews ? (
        <RetryBlock onRetry={onRetry} />
      ) : reviews.count === 0 || reviews.average === null ? (
        <p className="text-text-secondary text-sm">
          {last
            ? 'Nenhuma avaliação nos últimos 30 dias.'
            : 'Ainda sem avaliações. Elas aparecem aqui depois dos primeiros pedidos.'}
        </p>
      ) : (
        <div className="flex items-center gap-3.5">
          <span className="font-display text-[44px] leading-[48px] font-semibold">
            {reviews.average.toLocaleString('pt-BR', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}
          </span>
          <div className="flex flex-col gap-1">
            <Stars size={16} rating={reviews.average} />
            <span className="text-text-secondary text-[13px]">
              {reviews.count} nos últimos 30 dias
            </span>
          </div>
        </div>
      )}
      {last && (
        <>
          <div className="bg-surface-tertiary mt-3.5 rounded-lg px-3.5 py-3">
            <div className="overview-review-meta flex flex-wrap items-center gap-1.5 text-[13px] font-semibold">
              <Stars rating={last.rating} size={12} />
              <span>
                {last.customerName
                  ? `${last.customerName} · pedido #${last.orderNumber}`
                  : `Pedido #${last.orderNumber}`}
              </span>
            </div>
            {last.comment && (
              <p className="mt-1.5 text-[15px] leading-[22px] break-words">“{last.comment}”</p>
            )}
          </div>
          {data.canReply && (
            <AiReviewReply
              key={last.orderId}
              orderId={last.orderId}
              answered={last.answered}
              aiEnabled={data.aiEnabled}
              overview
            />
          )}
        </>
      )}
    </section>
  );
}

export function MerchantOverview(initial: OverviewProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [selling, setSelling] = useState(false);
  const [restored, setRestored] = useState<SoldOutProduct | null>(null);
  const minute = useMinuteClock();
  const storeId = initial.store.id;
  const initialDate = businessDate(initial.schedule, new Date(initial.initialNow));
  const localDate = minute ? businessDate(initial.schedule, new Date(minute)) : initialDate;
  const timeout = useRef<number | null>(null);
  const refreshOrders = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['orders', storeId, 'overview'] });
    void queryClient.invalidateQueries({ queryKey: orderQueryKeys.metricsStore(storeId) });
  }, [queryClient, storeId]);
  const refresh = useCallback(() => {
    refreshOrders();
    router.refresh();
  }, [refreshOrders, router]);
  const scheduleRefresh = useCallback(() => {
    if (timeout.current !== null) return;
    timeout.current = window.setTimeout(() => {
      timeout.current = null;
      refreshOrders();
    }, 500);
  }, [refreshOrders]);
  const realtime = useOrderRealtime(storeId, {
    onNewOrder: scheduleRefresh,
    onOrderUpdated: scheduleRefresh,
    onPaymentUpdated: scheduleRefresh,
    onCatalogStockUpdated: () => router.refresh(),
    onReconcileRequired: scheduleRefresh,
  });
  const pollingInterval = orderPollingInterval(realtime);
  const counts = useQuery({
    queryKey: ['orders', storeId, 'overview', initial.authorizationScope],
    queryFn: async ({ signal }) => {
      const result = await runOrderQuery('activeOrderCounts', undefined, signal);
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
    initialData: initial.orderCounts ?? undefined,
    initialDataUpdatedAt: Date.parse(initial.initialNow),
    staleTime: pollingInterval,
    refetchInterval: pollingInterval,
    retry: 1,
  });
  const metrics = useQuery({
    queryKey: orderQueryKeys.metrics(storeId, initial.authorizationScope, localDate),
    queryFn: async ({ signal }) => {
      const result = await runOrderQuery('dailyOrderMetrics', { localDate }, signal);
      if (!result.success) throw new Error(result.error.message);
      return result.data;
    },
    initialData: localDate === initialDate ? (initial.dailyMetrics ?? undefined) : undefined,
    initialDataUpdatedAt: Date.parse(initial.initialNow),
    staleTime: pollingInterval,
    refetchInterval: pollingInterval,
    retry: 1,
  });
  const data = {
    ...initial,
    orderCounts: counts.data ?? null,
    dailyMetrics: metrics.data ?? null,
    soldOut:
      initial.soldOut?.filter(
        (product) => product.id !== restored?.id || product.version !== restored.version,
      ) ?? null,
  };

  async function resume(product: SoldOutProduct) {
    setSelling(true);
    // Sai da lista de esgotados na hora; volta se o servidor recusar.
    setRestored(product);
    try {
      const result = await setProductAvailabilityAction(
        product.id,
        { isSoldOut: false },
        product.version,
      );
      if (!result.success) {
        setRestored(null);
        toast.error(result.error.message);
        refresh();
        return;
      }
      toast.success(`${product.name} voltou a vender.`);
      refresh();
    } catch {
      setRestored(null);
      toast.error('Não foi possível voltar a vender. Tente de novo.');
    } finally {
      setSelling(false);
    }
  }
  useEffect(() => {
    const visibleRefresh = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    const interval = window.setInterval(visibleRefresh, 60_000);
    document.addEventListener('visibilitychange', visibleRefresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', visibleRefresh);
      if (timeout.current !== null) {
        window.clearTimeout(timeout.current);
        timeout.current = null;
      }
    };
  }, [router]);

  // Com pedido esperando, os números de hoje vêm antes das pendências.
  const waiting = data.canViewOrders && (data.orderCounts?.pending ?? 0) > 0;
  const today = <StatGrid key="today" data={data} onRetry={refresh} />;
  const todos = (
    <div key="todos" className="md:hidden">
      <TodoList
        data={data}
        headingId="overview-todos-mobile"
        onRetry={refresh}
        selling={selling}
        onResume={resume}
      />
    </div>
  );

  return (
    <div className="merchant-overview">
      <header className="overview-header">
        <div className="overview-header-title">
          <h1>Visão geral</h1>
          <OverviewDate initialNow={data.initialNow} timeZone={data.store.timeZone} />
        </div>
        <div className="overview-header-actions">
          <Button asChild variant="outline" className="overview-button">
            <Link href={data.store.url} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden="true" /> Ver cardápio
            </Link>
          </Button>
          {data.canOperatePos && (
            <Button asChild className="overview-primary">
              <Link href="/dashboard/pos">
                <CirclePlus aria-hidden="true" /> Novo pedido
              </Link>
            </Button>
          )}
        </div>
      </header>
      <PushOffBanner storeName={data.store.name} />
      <div className="overview-columns">
        <div className="overview-left">
          <OperationHero data={data} onRetry={refresh} onChanged={refresh} />
          <Shortcuts data={data} onChanged={() => router.refresh()} />
          {waiting ? [today, todos] : [todos, today]}
        </div>
        <div className="overview-right">
          <div className="overview-todos-wide hidden md:block">
            <TodoList
              data={data}
              headingId="overview-todos-desktop"
              onRetry={refresh}
              selling={selling}
              onResume={resume}
            />
          </div>
          <ReviewSummary data={data} onRetry={refresh} />
        </div>
        <StoreShareCard
          variant="overview"
          className="overview-share"
          storeName={data.store.name}
          storeUrl={data.store.url}
        />
        {data.inviteToWhatsapp && <StoreWhatsappInvite storeId={data.store.id} />}
      </div>
      {data.setup}
    </div>
  );
}
