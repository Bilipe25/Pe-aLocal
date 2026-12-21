import type { EffectiveStoreAvailabilityState } from './availability';

const EFFECTIVE_STATUS_MAP = {
  OPEN: { label: 'Aceitando pedidos' },
  CLOSED_BY_SCHEDULE: { label: 'Fechada agora' },
  MANUALLY_CLOSED: { label: 'Fechada manualmente' },
  PAUSED: { label: 'Pedidos pausados' },
  TENANT_SUSPENDED: { label: 'Indisponível' },
  BILLING_LOCKED: { label: 'Mensalidade vencida' },
  STORE_INACTIVE: { label: 'Unidade inativa' },
  NOT_READY: { label: 'Configuração incompleta' },
};

export function storePresentation(
  state: EffectiveStoreAvailabilityState,
  schedulingEnabled = false,
) {
  return {
    label:
      state === 'CLOSED_BY_SCHEDULE' && schedulingEnabled
        ? 'Somente agendamentos'
        : EFFECTIVE_STATUS_MAP[state].label,
    dot:
      state === 'OPEN'
        ? 'bg-success'
        : state === 'CLOSED_BY_SCHEDULE'
          ? 'bg-text-secondary'
          : state === 'PAUSED'
            ? 'bg-warning'
            : 'bg-error',
  };
}
