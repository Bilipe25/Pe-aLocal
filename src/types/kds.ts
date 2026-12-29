export const KDS_ORDER_STATUSES = ['CONFIRMED', 'PREPARING', 'READY'] as const;

export type KdsOrderStatus = (typeof KDS_ORDER_STATUSES)[number];
export type KdsLaneKey = 'TODO' | 'MAKING' | 'READY';
export type KdsUrgency = 'NORMAL' | 'WARNING' | 'CRITICAL';

export interface KdsOrderItemOptionDTO {
  id: string;
  name: string;
  groupName: string | null;
}

export interface KdsOrderItemDTO {
  id: string;
  productName: string;
  quantity: number;
  notes: string | null;
  offerGroup: { id: string; name: string } | null;
  options: KdsOrderItemOptionDTO[];
}

export interface KdsOrderDTO {
  id: string;
  orderNumber: number;
  modality: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  origin?: 'STOREFRONT' | 'DINE_IN_QR' | 'POS' | null;
  diningTableLabel: string | null;
  status: KdsOrderStatus;
  version: number;
  stageStartedAt: string;
  stageAlertThresholdMinutes: number;
  /** Início e fim do horário agendado; nulos em pedido para agora. */
  scheduledFor: string | null;
  scheduledUntil: string | null;
  /** Hora prometida ao cliente; nula em pedido antigo. */
  promisedUntil?: string | null;
  notes: string | null;
  items: KdsOrderItemDTO[];
}

/** Pedido que a cozinha já tinha recebido e foi cancelado há pouco. */
export interface KdsCancelledOrderDTO extends Pick<
  KdsOrderDTO,
  'id' | 'orderNumber' | 'modality' | 'diningTableLabel' | 'stageStartedAt' | 'items'
> {
  /** Etapa em que estava, para o aviso aparecer no mesmo lugar do cartão. */
  lane: KdsLaneKey;
}

export interface KdsLaneDTO {
  key: KdsLaneKey;
  items: KdsOrderDTO[];
  total: number;
}

export interface KdsSnapshotDTO {
  lanes: Record<KdsLaneKey, KdsLaneDTO>;
  cancelled: KdsCancelledOrderDTO[];
  total: number;
  truncated: boolean;
  estimatedTimeMaxMinutes: number;
  updatedAt: string;
}
