import { TriangleAlert } from 'lucide-react';

import { KdsSyncError } from '@/hooks/use-kds-orders';

/** Diz o que aconteceu com a leitura e oferece a saída que resolve cada caso. */
export function KdsSyncBanner({
  error,
  online,
  lastSyncMs,
  timeZone,
  retrying,
  onRetry,
}: {
  error: Error | null;
  online: boolean;
  lastSyncMs: number;
  timeZone: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  if (!error && online) return null;
  const refusal = online && error instanceof KdsSyncError ? error : null;
  const lastSync = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(lastSyncMs));

  return (
    <div className="kds-system-banner kds-system-banner-error" role="alert">
      <TriangleAlert aria-hidden="true" />
      {refusal?.code === 'AUTHENTICATION_ERROR' ? (
        <>
          <span>Sua sessão expirou e os pedidos pararam de atualizar. Entre de novo.</span>
          {/* Navegação completa: a sessão vencida precisa passar pelo servidor. */}
          <button
            type="button"
            onClick={() => window.location.assign('/login?redirect=%2Fdashboard%2Fkds')}
          >
            Entrar de novo
          </button>
        </>
      ) : refusal?.code === 'TENANT_ACCESS_ERROR' || refusal?.code === 'AUTHORIZATION_ERROR' ? (
        <>
          <span>{refusal.message}</span>
          <button type="button" onClick={() => window.location.reload()}>
            Recarregar
          </button>
        </>
      ) : (
        <>
          <span>
            {online ? 'Não foi possível atualizar a cozinha.' : 'Este aparelho está sem internet.'}{' '}
            Última atualização às {lastSync}. Pedidos novos ou cancelados podem não aparecer.
          </span>
          <button type="button" onClick={onRetry} disabled={retrying || !online}>
            Tentar novamente
          </button>
        </>
      )}
    </div>
  );
}
