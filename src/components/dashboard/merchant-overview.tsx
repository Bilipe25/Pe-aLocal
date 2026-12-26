'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Bike,
  ChefHat,
  ChevronDown,
  CircleCheck,
  CirclePause,
  CirclePlay,
  CirclePlus,
  ClockPlus,
  Clock,
  ExternalLink,
  Flame,
  Inbox,
  PackageX,
  ShoppingBag,
  Star,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import {
  MobileStoreStatus,
  type DashboardStoreStatus,
} from '@/components/dashboard/mobile-store-status';
import { Button } from '@/components/ui/button';
import { AiDailySummary } from '@/features/ai/components/ai-daily-summary';
import { AiReviewReply } from '@/features/ai/components/ai-review-reply';
import { setProductAvailabilityAction } from '@/features/catalog/actions';
import { OptionStockSheet } from '@/features/catalog/components/option-stock-sheet';
import { toggleStoreStatusAction } from '@/features/stores/actions';
import { ExtraPrepSheet } from '@/features/stores/components/extra-prep-sheet';
import { StoreShareCard } from '@/features/stores/components/store-share-card';
import { formatTransition, type EffectiveStoreAvailability } from '@/features/stores/availability';
import { useMinuteClock } from '@/hooks/use-minute-clock';
import { useOrderRealtime } from '@/hooks/use-order-realtime';
import { orderPollingInterval } from '@/hooks/use-orders';
import { runOrderQuery } from '@/features/orders/query-client';
import { orderQueryKeys } from '@/lib/query/keys/orders';
import { getStoreLocalDate } from '@/lib/time/store-time';
import { cn, formatCurrency } from '@/lib/utils';
import type { ExtraPrepSummaryDto } from '@/types/extra-prep';
import type { OptionStockSummaryDto } from '@/types/option-stock';
import type { ActiveOrderCountsDTO, DailyOrderMetricsDTO } from '@/types/order-query';
import type { getDashboardReviewSummary } from '@/server/services/order-review.service';

type Reviews = Awaited<ReturnType<typeof getDashboardReviewSummary>>;
type SoldOutProduct = { id: string; name: string; version: number };
type OverviewProps = {
  store: { id: string; name: string; url: string; timeZone: string };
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
  canViewKds: boolean;
  canViewReports: boolean;
  canReply: boolean;
  aiEnabled: boolean;
  savedSummary: { text: string; generatedAt: string } | null;
  setup?: ReactNode;
};

const ORDERS = '/dashboard/orders';
const PRODUCTS = '/dashboard/catalog';
const SOLD_OUT = `${PRODUCTS}?filter=sold-out`;
const REVIEWS = '/dashboard/reviews';

function plural(count: number, singular: string, multiple: string) {
  return `${count} ${count === 1 ? singular : multiple}`;
}

function OverviewDate({ initialNow, timeZone }: { initialNow: string; timeZone: string }) {
  const minute = useMinuteClock();
  const now = minute ? new Date(minute) : new Date(initialNow);
  const time = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(now);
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
      <span className="lg:hidden">{short}</span>
      <span className="hidden lg:inline">{long}</span> · {time}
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
  icon: Icon,
  statuses,
  hot = false,
}: {
  label: string;
  count: number;
  icon: LucideIcon;
  statuses: string;
  hot?: boolean;
}) {
  return (
    <Link
      href={`${ORDERS}?statuses=${statuses}`}
      aria-label={`${label}: ${count}`}
      className={cn('overview-pipeline-tile', hot && 'overview-pipeline-hot')}
    >
      <span className="overview-pipeline-mobile">
        <strong>{count}</strong>
        <Icon size={18} className="opacity-80" aria-hidden="true" />
      </span>
      <span className="overview-pipeline-label">
        <Icon size={16} aria-hidden="true" />
        {label}
      </span>
      <strong className="overview-pipeline-desktop">{count}</strong>
      {hot ? (
        <span className="overview-pipeline-footer flex items-center gap-1 font-bold">
          Aceitar<span className="hidden lg:inline"> agora</span>
          <ArrowRight size={13} aria-hidden="true" />
        </span>
      ) : count === 0 ? (
        <span className="overview-pipeline-footer hidden text-[#B9CEC4] lg:block">Nada agora</span>
      ) : null}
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
  const { availability, storeStatus, orderCounts, store } = data;
  const [opening, setOpening] = useState(false);
  const open = availability?.acceptingOrders;
  const nextTransition = availability?.nextTransitionAt;
  const storeShare = { storeName: store.name, storeUrl: store.url };
  const manuallyClosed =
    availability?.state === 'MANUALLY_CLOSED' || availability?.state === 'PAUSED';
  const closedBySchedule = availability?.state === 'CLOSED_BY_SCHEDULE';
  const canOpen = storeStatus?.canChange && manuallyClosed;
  const blocked = availability && !open && !manuallyClosed && !closedBySchedule;
  const waiting = orderCounts?.pending;
  const title = open
    ? waiting === undefined
      ? 'Fila de pedidos'
      : waiting === 0
        ? 'Nenhum pedido esperando'
        : `${plural(waiting, 'pedido esperando', 'pedidos esperando')} você`
    : 'Tudo em dia por aqui';
  const statusLabel = open
    ? 'Recebendo pedidos'
    : availability?.state === 'PAUSED'
      ? 'Pedidos pausados'
      : availability?.state === 'ON_HOLD'
        ? 'Loja pausada'
        : 'Loja fechada';
  const statusDetail = open
    ? nextTransition
      ? `fecha ${formatTransition(new Date(nextTransition), store.timeZone)}`
      : null
    : blocked
      ? availability?.state === 'ON_HOLD'
        ? 'o proprietário vê aqui como voltar'
        : availability?.reason
      : 'clientes veem o cardápio, mas não pedem';

  async function openStore() {
    if (!storeStatus || !canOpen) return;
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
      toast.success('Loja aberta para novos pedidos.');
      onChanged();
    } catch {
      toast.error('Não foi possível abrir a loja. Tente de novo.');
    } finally {
      setOpening(false);
    }
  }

  return (
    <section aria-label="Operação agora" className="overview-hero">
      <ShoppingBag aria-hidden="true" strokeWidth={1} size={220} className="overview-hero-bag" />
      {!availability ? (
        <RetryBlock onRetry={onRetry} message="Não foi possível carregar o status da loja" />
      ) : (
        <>
          <div className="relative flex items-start gap-2">
            <div className="min-w-0 flex-1">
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
            {storeStatus && (
              <div className="hidden shrink-0 lg:block">
                <MobileStoreStatus
                  storeStatus={storeStatus}
                  share={storeShare}
                  trigger={
                    <button type="button" className="overview-status-change">
                      Mudar status <ChevronDown size={16} aria-hidden="true" />
                    </button>
                  }
                />
              </div>
            )}
          </div>
          {open &&
            (orderCounts ? (
              <div className="overview-pipeline">
                <PipelineTile
                  label="Aguardando"
                  count={orderCounts.pending}
                  icon={Inbox}
                  statuses="PENDING"
                  hot={orderCounts.pending > 0}
                />
                <PipelineTile
                  label="Em preparo"
                  count={orderCounts.preparing}
                  icon={Flame}
                  statuses="CONFIRMED,PREPARING"
                />
                <PipelineTile
                  label="Prontos ou em rota"
                  count={orderCounts.ready}
                  icon={Bike}
                  statuses="READY,OUT_FOR_DELIVERY"
                />
              </div>
            ) : (
              <RetryBlock onRetry={onRetry} message="Não foi possível carregar a fila" />
            ))}
          <div className="overview-hero-actions">
            {open ? (
              <>
                <Button asChild className="overview-primary overview-hero-action">
                  <Link href={ORDERS}>
                    Abrir central de pedidos <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                </Button>
                <span className="hidden text-[13px] text-[#B9CEC4] lg:inline">
                  Toque no card para filtrar a central.
                </span>
              </>
            ) : canOpen ? (
              <Button
                type="button"
                className="overview-primary overview-hero-action"
                disabled={opening}
                onClick={openStore}
              >
                <CirclePlay aria-hidden="true" />
                {opening ? 'Abrindo…' : 'Abrir a loja agora'}
              </Button>
            ) : closedBySchedule && storeStatus?.canChange ? (
              <Button asChild className="overview-primary overview-hero-action">
                <Link href={`/dashboard/stores/${store.id}/hours`}>
                  <Clock aria-hidden="true" /> Ver horários de funcionamento
                </Link>
              </Button>
            ) : (
              <Button asChild className="overview-primary overview-hero-action">
                <Link href={ORDERS}>
                  Abrir central de pedidos <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            )}
            {!open && !!orderCounts?.total && (
              <Link
                href={ORDERS}
                className="flex min-h-11 items-center gap-1 text-sm font-semibold"
              >
                {plural(orderCounts.total, 'pedido em andamento', 'pedidos em andamento')}{' '}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </div>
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
  tone: 'warning' | 'info';
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <li className="overview-todo-row">
      <span
        className={cn(
          'overview-todo-icon',
          tone === 'warning' ? 'bg-warning-light text-warning' : 'bg-info-light text-info',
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
  const stale = data.orderCounts?.stale ?? 0;
  const unanswered = data.reviews?.unansweredCount ?? 0;
  const first = data.reviews?.firstUnanswered;
  const count = Number(stale > 0) + Number(!!soldOut?.length) + Number(unanswered > 0);
  const hasError = data.orderCounts === null || data.soldOut === null || data.reviews === null;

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
          <p className="text-text-secondary text-[13px]">
            Pedidos, cardápio e avaliações estão em dia.
          </p>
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
          <span className="bg-warning-light text-warning rounded-full px-2 text-xs leading-6 font-semibold">
            {plural(count, 'item', 'itens')}
          </span>
        )}
      </header>
      <ul className="overview-todo-list">
        {stale > 0 && (
          <TodoRow
            icon={Clock}
            tone="warning"
            title={`${plural(stale, 'pedido aberto', 'pedidos abertos')} há mais de 24\u00a0h`}
            description="Conclua ou cancele para limpar a central."
            action={
              <Button asChild variant="outline" className="overview-button">
                <Link href={`${ORDERS}?stale=1`}>Revisar</Link>
              </Button>
            }
          />
        )}
        {!!soldOut?.length && (
          <TodoRow
            icon={UtensilsCrossed}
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
        {unanswered > 0 && (
          <TodoRow
            icon={Star}
            tone="info"
            title={plural(unanswered, 'avaliação sem resposta', 'avaliações sem resposta')}
            description={
              unanswered === 1 && first
                ? `Pedido #${first.order.orderNumber} · ${plural(first.rating, 'estrela', 'estrelas')}`
                : 'Responda aos seus clientes.'
            }
            action={
              <Button asChild variant="outline" className="overview-button">
                <Link href={`${REVIEWS}?unanswered=1`}>{data.canReply ? 'Responder' : 'Ver'}</Link>
              </Button>
            }
          />
        )}
      </ul>
      {hasError && <RetryBlock onRetry={onRetry} />}
    </section>
  );
}

function StatGrid({ data, onRetry }: { data: OverviewProps; onRetry: () => void }) {
  const metrics = data.dailyMetrics;
  const stats = metrics
    ? [
        { label: 'Pedidos', value: String(metrics.orderCount), caption: 'criados hoje' },
        {
          label: 'Concluídos',
          value: String(metrics.completedCount),
          caption: 'entregues ou retirados',
        },
        ...(metrics.financialMetricsVisible
          ? [
              {
                label: 'Vendas',
                value: formatCurrency(metrics.grossSales ?? 0),
                caption: 'pedidos concluídos',
              },
              {
                label: 'Ticket médio',
                value: metrics.averageTicket === null ? '—' : formatCurrency(metrics.averageTicket),
                caption: metrics.averageTicket === null ? 'aparece com o 1º pedido' : 'por pedido',
              },
            ]
          : [
              {
                label: 'Em andamento',
                value: String(metrics.activeCount),
                caption: 'pedidos ativos',
              },
              {
                label: 'Cancelados',
                value: String(metrics.cancelledCount),
                caption: 'pedidos cancelados',
              },
            ]),
      ]
    : [];
  return (
    <section className="overview-card" aria-labelledby="overview-today">
      <header className="overview-card-heading items-start pb-3">
        <div className="flex-1">
          <h2 id="overview-today" className="overview-section-title">
            Hoje
          </h2>
          <p className="text-text-secondary mt-0.5 text-[13px]">
            Pedidos criados no dia local desta unidade.
          </p>
        </div>
        {data.canViewReports && (
          <Link className="overview-text-action" href="/dashboard/reports">
            Relatórios
          </Link>
        )}
      </header>
      {metrics ? (
        <dl className="overview-stats">
          {stats.map((stat) => (
            <div key={stat.label} className="overview-stat">
              <dt>{stat.label}</dt>
              <dd>
                <span
                  className={cn('overview-stat-value', stat.value === '—' && 'text-text-muted')}
                >
                  {stat.value}
                </span>
                <span className="overview-stat-caption">{stat.caption}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <RetryBlock onRetry={onRetry} />
      )}
      {data.aiEnabled && (
        <AiDailySummary
          key={getStoreLocalDate(new Date(data.initialNow), data.store.timeZone)}
          overview
          initialSummary={data.savedSummary}
        />
      )}
    </section>
  );
}

function ShortcutText({
  icon: Icon,
  label,
  caption,
  warning = false,
}: {
  icon: LucideIcon;
  label: string;
  caption: string;
  warning?: boolean;
}) {
  return (
    <>
      <span className="overview-shortcut-icon">
        <Icon size={20} aria-hidden="true" />
      </span>
      <span>
        <span className="block text-[15px] font-semibold">{label}</span>
        <span
          className={cn(
            'block text-xs',
            warning ? 'text-warning font-semibold' : 'text-text-secondary',
          )}
        >
          {caption}
        </span>
      </span>
    </>
  );
}

function Shortcuts({ data, onChanged }: { data: OverviewProps; onChanged: () => void }) {
  const [stockOpen, setStockOpen] = useState(false);
  const [prepOpen, setPrepOpen] = useState(false);
  const minute = useMinuteClock();
  const { storeStatus, store } = data;
  const out = data.outToday?.names ?? [];
  // Some sozinho na hora marcada, sem esperar a página recarregar.
  const extra =
    data.extraPrep && Date.parse(data.extraPrep.until) > (minute || Date.parse(data.initialNow))
      ? data.extraPrep
      : null;
  // Pausar a loja continua só com o proprietário, na mesma janela de sempre.
  const pausable = storeStatus?.canChange && storeStatus.state !== 'ON_HOLD' ? storeStatus : null;
  const paused = pausable?.state === 'PAUSED';
  const share = { storeName: store.name, storeUrl: store.url };
  const count = data.soldOut?.length ?? 0;
  const items = [
    ...(data.canOperatePos
      ? [{ icon: CirclePlus, label: 'Novo pedido', caption: 'PDV', href: '/dashboard/pos' }]
      : []),
    ...(data.canViewKds
      ? [{ icon: ChefHat, label: 'Cozinha', caption: 'Tela da cozinha', href: '/dashboard/kds' }]
      : []),
    {
      icon: UtensilsCrossed,
      label: 'Produtos',
      caption: count ? plural(count, 'esgotado', 'esgotados') : 'Cardápio',
      href: PRODUCTS,
      warning: count > 0,
    },
    {
      icon: ExternalLink,
      label: 'Ver cardápio',
      caption: 'Como o cliente vê',
      href: data.store.url,
      external: true,
    },
  ];
  return (
    <section aria-label="Atalhos">
      <h2 className="overview-section-title mb-2.5 ml-0.5">Atalhos</h2>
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
              caption={extra ? `+${extra.minutes} min` : 'Aumentar o prazo'}
              warning={extra !== null}
            />
          </button>
        )}
        {data.canMarkOutToday && (
          <button
            type="button"
            className="overview-shortcut"
            data-active={out.length > 0 || undefined}
            onClick={() => setStockOpen(true)}
          >
            <ShortcutText
              icon={PackageX}
              label="Acabou hoje"
              caption={out.length ? `${out.length} em falta` : 'Tirar adicional'}
              warning={out.length > 0}
            />
          </button>
        )}
        {pausable && (
          <MobileStoreStatus
            storeStatus={pausable}
            share={share}
            trigger={
              <button type="button" className="overview-shortcut" data-active={paused || undefined}>
                <ShortcutText
                  icon={CirclePause}
                  label="Pausar"
                  caption={paused ? 'Pedidos pausados' : 'Parar novos pedidos'}
                  warning={paused}
                />
              </button>
            }
          />
        )}
        {items.map(({ icon: Icon, label, caption, href, ...item }) => (
          <Link
            key={label}
            href={href}
            target={'external' in item ? '_blank' : undefined}
            rel={'external' in item ? 'noreferrer' : undefined}
            className="overview-shortcut"
          >
            <ShortcutText
              icon={Icon}
              label={label}
              caption={caption}
              warning={'warning' in item && item.warning}
            />
          </Link>
        ))}
      </div>
      {(paused || extra || out.length > 0) && (
        <ul className="overview-active" aria-label="Ligado agora">
          {paused && pausable && (
            <li>
              <span>
                <strong>Pedidos pausados</strong> até você retomar
              </span>
              <MobileStoreStatus
                storeStatus={pausable}
                share={share}
                trigger={
                  <button type="button" aria-label="Mudar a pausa">
                    Mudar
                  </button>
                }
              />
            </li>
          )}
          {extra && (
            <li>
              <span>
                <strong>Preparo em {extra.range}</strong> · até{' '}
                {formatTransition(new Date(extra.until), store.timeZone)}
              </span>
              <button
                type="button"
                aria-label="Mudar o tempo extra"
                onClick={() => setPrepOpen(true)}
              >
                Mudar
              </button>
            </li>
          )}
          {out.length > 0 && (
            <li>
              <span>
                <strong>Em falta:</strong> {out.slice(0, 3).join(', ')}
                {out.length > 3 ? ` e mais ${out.length - 3}` : ''}
                {data.outToday?.until
                  ? ` · até ${formatTransition(new Date(data.outToday.until), store.timeZone)}`
                  : ''}
              </span>
              <button
                type="button"
                aria-label="Ver o que está em falta"
                onClick={() => setStockOpen(true)}
              >
                Ver
              </button>
            </li>
          )}
        </ul>
      )}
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

function Stars({ rating, size }: { rating: number; size: number }) {
  return (
    <span
      role="img"
      aria-label={`${rating.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} de 5 estrelas`}
      className="inline-flex shrink-0 gap-px text-[#F0A500]"
    >
      {Array.from({ length: 5 }, (_, i) => (
        <Star
          key={i}
          size={size}
          fill={i < Math.round(rating) ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      ))}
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
              {plural(reviews.count, 'avaliação', 'avaliações')} nos últimos 30 dias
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
                Pedido #{last.orderNumber}
                {last.customerName ? ` · ${last.customerName}` : ''}
              </span>
            </div>
            {last.comment && (
              <p className="mt-1.5 text-[15px] leading-[22px] break-words">“{last.comment}”</p>
            )}
          </div>
          {data.canReply &&
            (data.aiEnabled ? (
              <AiReviewReply
                key={last.orderId}
                orderId={last.orderId}
                answered={last.answered}
                overview
              />
            ) : (
              <Link className="overview-text-action mt-1.5" href={REVIEWS}>
                Responder
              </Link>
            ))}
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
  const { id: storeId, timeZone } = initial.store;
  const initialDate = getStoreLocalDate(new Date(initial.initialNow), timeZone);
  const localDate = minute ? getStoreLocalDate(new Date(minute), timeZone) : initialDate;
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
                <CirclePlus aria-hidden="true" /> Novo pedido no PDV
              </Link>
            </Button>
          )}
        </div>
      </header>
      <div className="overview-columns">
        <div className="overview-left">
          <OperationHero data={data} onRetry={refresh} onChanged={refresh} />
          <div className="lg:hidden">
            <TodoList
              data={data}
              headingId="overview-todos-mobile"
              onRetry={refresh}
              selling={selling}
              onResume={resume}
            />
          </div>
          <StatGrid data={data} onRetry={refresh} />
          <Shortcuts data={data} onChanged={() => router.refresh()} />
        </div>
        <div className="overview-right">
          <div className="hidden lg:block">
            <TodoList
              data={data}
              headingId="overview-todos-desktop"
              onRetry={refresh}
              selling={selling}
              onResume={resume}
            />
          </div>
          <ReviewSummary data={data} onRetry={refresh} />
          <StoreShareCard
            variant="overview"
            storeName={data.store.name}
            storeUrl={data.store.url}
          />
        </div>
      </div>
      {data.setup}
    </div>
  );
}
