import type { getPosManualDiscountReport } from '@/server/services/pos-operations.service';
import type { getPosWorkspace } from '@/server/services/pos-order.service';

export type Workspace = Awaited<ReturnType<typeof getPosWorkspace>>;
export type PosManualDiscountReport = Awaited<ReturnType<typeof getPosManualDiscountReport>>;
export type Product = Workspace['products'][number];
export type Offer = Workspace['offers'][number];

export interface PosDraftSummary {
  id: string;
  version: number;
  modality: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  customerName: string;
  itemCount: number;
  expiresAt: Date;
  updatedAt: Date;
  createdByName: string;
  terminal: { id: string; name: string; isActive: boolean } | null;
}
