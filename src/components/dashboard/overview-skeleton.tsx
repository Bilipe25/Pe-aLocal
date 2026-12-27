import type { EffectiveStoreAvailability } from '@/features/stores/availability';

function Placeholder({ className }: { className: string }) {
  return (
    <div
      className={`bg-surface-tertiary rounded-lg motion-safe:animate-pulse ${className}`}
      aria-hidden="true"
    />
  );
}

export function OverviewSkeleton({
  availability,
}: {
  availability?: EffectiveStoreAvailability | null;
}) {
  const open = availability?.acceptingOrders;
  return (
    <div className="merchant-overview" role="status" aria-label="Carregando visão geral">
      <header className="overview-header">
        <div className="overview-header-title">
          <h1>Visão geral</h1>
          <Placeholder className="mt-1 h-4 w-40" />
        </div>
      </header>
      <div className="overview-columns">
        <div className="overview-left">
          <div className="overview-hero">
            <div className="min-w-0">
              <p className="overview-operation-status">
                <span
                  className={`overview-status-dot ${open ? 'overview-status-open' : ''}`}
                  aria-hidden="true"
                />
                <strong>
                  {availability
                    ? open
                      ? 'Recebendo pedidos'
                      : 'Loja fechada'
                    : 'Carregando status da loja…'}
                </strong>
              </p>
              <div className="mt-1 h-8 w-3/4 rounded-lg bg-white/10 motion-safe:animate-pulse" />
            </div>
            <div className="overview-pipeline">
              {[0, 1, 2].map((i) => (
                <div key={i} className="overview-pipeline-tile motion-safe:animate-pulse" />
              ))}
            </div>
            <div className="overview-hero-action rounded-lg bg-white/10 motion-safe:animate-pulse md:h-11 md:w-52" />
          </div>
          <div>
            <h2 className="overview-section-title mb-2">Atalhos</h2>
            <div className="overview-shortcuts">
              {[0, 1, 2].map((i) => (
                <Placeholder key={i} className="h-[88px]" />
              ))}
            </div>
          </div>
          <div className="overview-card p-4 md:hidden">
            <Placeholder className="mb-4 h-5 w-44" />
            {[0, 1, 2].map((i) => (
              <Placeholder key={i} className="mb-2 h-[72px]" />
            ))}
          </div>
          <div className="overview-card">
            <div className="overview-card-heading">
              <Placeholder className="h-5 w-12" />
            </div>
            <div className="overview-stats">
              <div className="overview-stat overview-stat-main">
                <Placeholder className="h-4 w-16" />
                <Placeholder className="h-9 w-40" />
                <Placeholder className="h-4 w-48" />
              </div>
              {[0, 1, 2].map((i) => (
                <div key={i} className="overview-stat">
                  <Placeholder className="h-4 w-16" />
                  <Placeholder className="h-6 w-12" />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="overview-right">
          <div className="overview-card overview-todos-wide hidden p-4 md:block">
            <Placeholder className="mb-4 h-5 w-44" />
            {[0, 1, 2].map((i) => (
              <Placeholder key={i} className="mb-2 h-[72px]" />
            ))}
          </div>
          <div className="overview-card p-4">
            <Placeholder className="h-5 w-24" />
            <Placeholder className="mt-3 h-12 w-40" />
            <Placeholder className="mt-4 h-16" />
            <Placeholder className="mt-3 h-11 w-40" />
          </div>
        </div>
        <div className="overview-card overview-share p-4">
          <div>
            <Placeholder className="h-5 w-48" />
            <Placeholder className="mt-1 h-4 w-60 max-w-full" />
          </div>
          <Placeholder className="mt-3 h-11 md:h-[148px] xl:mt-0 xl:h-11 xl:w-96" />
        </div>
      </div>
      <span className="sr-only">Carregando…</span>
    </div>
  );
}
