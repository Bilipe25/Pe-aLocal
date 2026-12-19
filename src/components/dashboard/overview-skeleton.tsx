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
            <div className="mt-2.5 h-[34px] w-3/4 rounded-lg bg-white/10 motion-safe:animate-pulse lg:h-10" />
            {(!availability || open) && (
              <div className="overview-pipeline">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="overview-pipeline-tile motion-safe:animate-pulse" />
                ))}
              </div>
            )}
            <div className="overview-hero-actions">
              <div className="h-[52px] w-full rounded-lg bg-white/10 motion-safe:animate-pulse lg:w-60" />
            </div>
          </div>
          <div className="overview-card p-4 lg:hidden">
            <Placeholder className="mb-4 h-5 w-44" />
            {[0, 1, 2].map((i) => (
              <Placeholder key={i} className="mb-2 h-[72px]" />
            ))}
          </div>
          <div className="overview-card">
            <div className="p-4">
              <Placeholder className="mb-2 h-5 w-12" />
              <Placeholder className="h-4 w-48" />
            </div>
            <div className="overview-stats">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="overview-stat">
                  <Placeholder className="h-4 w-16" />
                  <Placeholder className="h-8 w-12" />
                  <Placeholder className="h-4 w-full" />
                </div>
              ))}
            </div>
            <Placeholder className="m-3 h-16" />
          </div>
          <div>
            <Placeholder className="mb-2.5 h-5 w-20" />
            <div className="overview-shortcuts">
              {[0, 1, 2, 3].map((i) => (
                <Placeholder key={i} className="h-[108px]" />
              ))}
            </div>
          </div>
        </div>
        <div className="overview-right">
          <div className="overview-card hidden p-4 lg:block">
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
          <div className="overview-card p-4">
            <Placeholder className="h-5 w-48" />
            <Placeholder className="mt-3 h-8" />
            <Placeholder className="mt-3 h-12" />
            <Placeholder className="mt-3 h-11" />
          </div>
        </div>
      </div>
      <span className="sr-only">Carregando…</span>
    </div>
  );
}
