import Link from 'next/link';
import {
  ArrowRight,
  CalendarClock,
  CircleAlert,
  Settings,
  Truck,
  UtensilsCrossed,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { EffectiveStoreAvailability } from '@/features/stores/availability';
import { formatCurrency } from '@/lib/utils';
import type { StoreReadiness } from '@/server/services/store-readiness.service';
import type { ActiveOrderCountsDTO, DailyOrderMetricsDTO } from '@/types/order-query';

interface DashboardOverviewSummary {
  categoryCount: number;
  productCount: number;
  deliveryZoneCount: number;
  activeHourCount: number;
  hasAddress: boolean;
}

interface DashboardOverviewProps {
  hideSetup?: boolean;
  store: { id: string; name: string; slug: string };
  summary: DashboardOverviewSummary;
  readiness: StoreReadiness;
  availability: EffectiveStoreAvailability;
  orderCounts?: ActiveOrderCountsDTO;
  dailyMetrics?: DailyOrderMetricsDTO;
}

const AVAILABILITY = {
  OPEN: {
    label: 'Aceitando pedidos',
    dot: 'bg-success',
  },
  CLOSED_BY_SCHEDULE: {
    label: 'Fechada pelo horário',
    dot: 'bg-text-muted',
  },
  MANUALLY_CLOSED: {
    label: 'Fechada manualmente',
    dot: 'bg-error',
  },
  PAUSED: {
    label: 'Pedidos pausados',
    dot: 'bg-warning',
  },
  TENANT_SUSPENDED: {
    label: 'Estabelecimento suspenso',
    dot: 'bg-error',
  },
  BILLING_LOCKED: {
    label: 'Mensalidade vencida',
    dot: 'bg-error',
  },
  STORE_INACTIVE: {
    label: 'Unidade inativa',
    dot: 'bg-error',
  },
  NOT_READY: {
    label: 'Configuração incompleta',
    dot: 'bg-warning',
  },
};

function plural(value: number, singular: string, pluralLabel: string) {
  return `${value} ${value === 1 ? singular : pluralLabel}`;
}

function MetricValue({ children, large = false }: { children: React.ReactNode; large?: boolean }) {
  return (
    <dd
      className={`text-text-primary mt-1 truncate font-semibold tracking-[-0.02em] ${large ? 'text-[2rem] leading-none sm:text-[2.5rem]' : 'text-xl leading-tight sm:text-2xl'}`}
    >
      {children}
    </dd>
  );
}

export function DashboardOverview({
  hideSetup = false,
  store,
  summary,
  readiness,
  availability,
  orderCounts,
  dailyMetrics,
}: DashboardOverviewProps) {
  const availabilityPresentation = AVAILABILITY[availability.state];
  const activeOrders = orderCounts?.total ?? null;
  const orderQueue = [
    ['Aguardando', orderCounts?.pending ?? null],
    ['Em preparo', orderCounts?.preparing ?? null],
    ['Prontos ou em rota', orderCounts?.ready ?? null],
  ] as const;
  const staleOrders = orderCounts?.stale ?? 0;
  const scheduledOrders = orderCounts?.scheduled ?? 0;

  const catalogReady = !readiness.blockers.some((issue) => issue.code === 'CATALOG_REQUIRED');
  const deliveryReady = !readiness.issues.some((issue) => issue.code === 'DELIVERY_ZONE_REQUIRED');
  const storeDataReady = !readiness.blockers.some((issue) =>
    [
      'ESSENTIAL_DATA_MISSING',
      'OPENING_HOURS_REQUIRED',
      'OPENING_HOURS_INVALID',
      'ADDRESS_REQUIRED',
      'TIMEZONE_INVALID',
    ].includes(issue.code),
  );
  const setupItems = [
    {
      title: 'Catálogo',
      detail: `${plural(summary.categoryCount, 'categoria', 'categorias')} · ${plural(summary.productCount, 'produto', 'produtos')}`,
      href: '/dashboard/catalog',
      icon: UtensilsCrossed,
      complete: catalogReady,
    },
    {
      title: 'Entrega',
      detail: plural(summary.deliveryZoneCount, 'zona configurada', 'zonas configuradas'),
      href: '/dashboard/delivery',
      icon: Truck,
      complete: deliveryReady,
    },
    {
      title: 'Dados da loja',
      detail: `${plural(summary.activeHourCount, 'dia com horário', 'dias com horários')}${summary.hasAddress ? ' · endereço completo' : ''}`,
      href: `/dashboard/stores/${store.id}`,
      icon: Settings,
      complete: storeDataReady,
    },
  ];
  const setupComplete = setupItems.filter((item) => item.complete).length;
  // Com tudo configurado e sem recomendações, o cartão só ocuparia espaço.
  const showSetup =
    !hideSetup &&
    (setupComplete < setupItems.length || !readiness.isReady || readiness.warnings.length > 0);

  const todayValues = dailyMetrics
    ? [
        { label: 'Pedidos hoje', value: String(dailyMetrics.orderCount) },
        { label: 'Concluídos', value: String(dailyMetrics.completedCount) },
        ...(dailyMetrics.financialMetricsVisible
          ? [
              {
                label: 'Vendas do dia',
                value: formatCurrency(dailyMetrics.grossSales ?? 0),
              },
              {
                label: 'Ticket médio',
                value:
                  dailyMetrics.averageTicket === null
                    ? '—'
                    : formatCurrency(dailyMetrics.averageTicket),
              },
            ]
          : [
              { label: 'Em andamento', value: String(dailyMetrics.activeCount) },
              { label: 'Cancelados', value: String(dailyMetrics.cancelledCount) },
            ]),
      ]
    : null;

  return (
    <div className="space-y-5 sm:space-y-6">
      <section
        className="bg-surface shadow-card overflow-hidden rounded-2xl"
        aria-labelledby="operation-now-heading"
      >
        <div className="p-4 sm:flex sm:items-start sm:justify-between sm:gap-6 sm:p-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2
                id="operation-now-heading"
                className="text-text-primary text-heading font-semibold"
              >
                Operação agora
              </h2>
              <span className="text-text-secondary inline-flex items-center gap-1.5 text-sm font-medium">
                <span
                  className={`size-2 shrink-0 rounded-full ${availabilityPresentation.dot}`}
                  aria-hidden="true"
                />
                {availabilityPresentation.label}
              </span>
            </div>
            <p className="text-text-secondary mt-1 text-sm">{availability.reason}</p>
            <p className="font-display text-text-primary mt-3 text-[1.375rem] leading-snug text-balance sm:text-2xl">
              {activeOrders === null
                ? 'Não foi possível atualizar a fila neste momento.'
                : activeOrders === 0
                  ? 'Tudo em dia: nenhum pedido exige acompanhamento.'
                  : plural(activeOrders, 'pedido exige', 'pedidos exigem') + ' acompanhamento.'}
            </p>
          </div>
          <Button asChild className="mt-4 w-full sm:mt-0 sm:w-auto sm:shrink-0">
            <Link href="/dashboard/orders">
              Abrir central <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <dl className="grid grid-cols-3 gap-2 px-4 pb-4 sm:gap-3 sm:px-6 sm:pb-6">
          {orderQueue.map(([label, value], index) => {
            const waiting = index === 0 && (value ?? 0) > 0;
            return (
              <div
                key={label}
                className={`min-w-0 rounded-xl px-3 py-3 sm:px-4 sm:py-4 ${waiting ? 'bg-brand-50' : 'bg-surface-secondary'}`}
              >
                <dt
                  className={`line-clamp-2 text-xs leading-4 font-medium sm:text-sm ${waiting ? 'text-brand-800' : 'text-text-secondary'}`}
                >
                  {label}
                </dt>
                <MetricValue large>
                  <span className={waiting ? 'text-brand-700' : undefined}>{value ?? '—'}</span>
                </MetricValue>
              </div>
            );
          })}
        </dl>

        {staleOrders > 0 || scheduledOrders > 0 ? (
          <div className="border-border divide-border divide-y border-t text-sm">
            {staleOrders > 0 ? (
              <Link
                href="/dashboard/orders"
                className="hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-12 items-center gap-2 px-4 py-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset sm:px-6"
              >
                <CircleAlert className="text-warning h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="text-text-primary min-w-0 flex-1">
                  {plural(staleOrders, 'pedido aberto', 'pedidos abertos')} há mais de 24 h
                  <span className="text-text-secondary"> · revise e conclua</span>
                </span>
                <ArrowRight className="text-text-muted h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            ) : null}
            {scheduledOrders > 0 ? (
              <p className="text-text-secondary flex min-h-12 items-center gap-2 px-4 py-2.5 sm:px-6">
                <CalendarClock className="text-info h-4 w-4 shrink-0" aria-hidden="true" />
                {plural(scheduledOrders, 'pedido agendado', 'pedidos agendados')} para mais tarde
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <div
        className={`grid items-start gap-5 lg:gap-6 ${showSetup ? 'lg:grid-cols-[minmax(0,1.35fr)_minmax(19rem,0.85fr)]' : ''}`}
      >
        <section className="bg-surface shadow-card rounded-xl" aria-labelledby="today-heading">
          <header className="px-4 pt-4 sm:px-5 sm:pt-5">
            <h2 id="today-heading" className="text-text-primary text-heading font-semibold">
              Resultado de hoje
            </h2>
            <p className="text-text-secondary mt-0.5 hidden text-sm sm:block">
              Pedidos criados no dia local desta unidade.
            </p>
          </header>

          {todayValues ? (
            <dl className="mt-1 grid grid-cols-2 sm:grid-cols-4">
              {todayValues.map((item, index) => (
                <div
                  key={item.label}
                  className={`min-w-0 px-4 py-3 sm:px-5 sm:py-4 ${index % 2 === 1 ? 'border-border border-l' : ''} ${index >= 2 ? 'border-border border-t sm:border-t-0' : ''} ${index >= 1 ? 'sm:border-border sm:border-l' : ''}`}
                >
                  <dt className="text-text-secondary text-xs font-medium sm:text-sm">
                    {item.label}
                  </dt>
                  <MetricValue>{item.value}</MetricValue>
                </div>
              ))}
            </dl>
          ) : (
            <div className="bg-warning-light text-warning mx-4 mt-3 mb-4 rounded-lg px-4 py-3 text-sm sm:mx-5 sm:mb-5">
              O resumo de hoje está temporariamente indisponível. A Central de Pedidos continua
              acessível.
            </div>
          )}
        </section>

        {showSetup ? (
          <section
            className="bg-surface shadow-card overflow-hidden rounded-xl"
            aria-labelledby="setup-heading"
          >
            <header className="px-4 py-4 sm:px-5">
              <h2 id="setup-heading" className="text-text-primary text-heading font-semibold">
                Pronta para vender
              </h2>
              <p
                className={`mt-0.5 flex items-center gap-1.5 text-sm ${readiness.isReady ? 'text-text-secondary' : 'text-warning font-medium'}`}
              >
                {!readiness.isReady ? (
                  <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
                ) : null}
                {readiness.isReady
                  ? readiness.warnings.length > 0
                    ? `${plural(readiness.warnings.length, 'recomendação pendente', 'recomendações pendentes')}.`
                    : 'Configurações essenciais revisadas.'
                  : `${plural(readiness.blockers.length, 'bloqueador exige', 'bloqueadores exigem')} correção.`}
              </p>
            </header>

            <nav
              className="divide-border border-border divide-y border-t"
              aria-label="Preparação da loja"
            >
              {setupItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group hover:bg-surface-secondary focus-visible:ring-brand-600 flex min-h-14 items-center gap-3 px-4 py-3 transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset sm:px-5"
                >
                  <item.icon className="text-text-secondary size-5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="text-text-primary block text-sm font-semibold">
                      {item.title}
                    </span>
                    <span className="text-text-secondary mt-0.5 block truncate text-xs">
                      {item.detail}
                    </span>
                  </span>
                  <Badge
                    variant={item.complete ? 'success' : 'warning'}
                    className="hidden min-[380px]:inline-flex"
                  >
                    {item.complete ? 'Configurado' : 'Revisar'}
                  </Badge>
                  <ArrowRight
                    className="text-text-muted h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </nav>

            <div className="border-border border-t p-2 sm:px-3">
              <Button asChild variant="ghost" size="sm" className="w-full justify-center">
                <Link href={`/dashboard/stores/${store.id}`}>
                  Revisar Minha Loja <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
