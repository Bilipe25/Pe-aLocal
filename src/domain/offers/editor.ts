import type { CanonicalOfferAdminInput } from '@/schemas/offers';
export interface CanonicalOfferEditorData {
  id: string;
  version: number;
  kind: CanonicalOfferAdminInput['kind'];
  name: string;
  description: string | null;
  imageAssetId?: string | null;
  isActive: boolean;
  modalities: string[];
  fixedPrice: number;
  productId: string | null;
  requiredQuantity?: number;
  buyQuantity?: number;
  getQuantity?: number;
  discountValue?: number;
  minSubtotal?: number;
  maxApplicationsPerOrder: number;
  maxTotalUses: number | null;
  maxUsesPerCustomer: number | null;
  startsOn: string | null;
  endsOnExclusive: string | null;
  weekdays: string[];
  startMinute: number | null;
  endMinuteExclusive: number | null;
  groups?: Array<{
    name: string;
    quantity: number;
    choices: Array<{ productId: string; priceDelta: number }>;
  }>;
}
export function shiftOfferDate(value: string, days: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Informe uma data válida.');
  const date = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    throw new Error('Informe uma data válida.');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
