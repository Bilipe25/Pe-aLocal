export type MercadoPagoMappedState =
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED'
  | 'CHARGED_BACK'
  | 'REVIEW';

/**
 * Traduz o par status/status_detail da Orders API. A tabela oficial
 * ("Status da order") manda uma order vencida como `canceled/expired` ou
 * `failed/expired`; por isso o vencimento é reconhecido pelo detalhe, antes
 * do status. `expired/expired` continua aceito por compatibilidade.
 */
export function mapMercadoPagoOrderStatus(
  status: string,
  statusDetail: string,
): MercadoPagoMappedState {
  const normalizedStatus = status.toLowerCase();
  const detail = statusDetail.toLowerCase();
  const pair = `${normalizedStatus}/${detail}`;
  switch (pair) {
    case 'created/created':
    case 'processing/in_process':
    case 'action_required/waiting_payment':
    case 'action_required/waiting_transfer':
    case 'action_required/waiting_retry':
      return 'PENDING';
    case 'processed/accredited':
      return 'PAID';
    case 'processed/partially_refunded':
      return 'PARTIALLY_REFUNDED';
    case 'refunded/refunded':
      return 'REFUNDED';
    default:
      break;
  }
  if (normalizedStatus === 'charged_back') return 'CHARGED_BACK';
  if (
    detail === 'expired' &&
    ['canceled', 'cancelled', 'failed', 'expired'].includes(normalizedStatus)
  ) {
    return 'EXPIRED';
  }
  if (normalizedStatus === 'canceled' || normalizedStatus === 'cancelled') return 'CANCELLED';
  if (normalizedStatus === 'failed') return 'FAILED';
  return 'REVIEW';
}
