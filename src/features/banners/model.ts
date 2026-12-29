import type { MenuBannerCommand } from '@/schemas/menu-banner';
import type { MenuCard } from '@/domain/banners/menu-batch';
import type { PublicStorefrontProductSummaryDto } from '@/types/storefront';
export type Save = Extract<MenuBannerCommand, { action: 'SAVE' }>;
export type Target = Save['target'];
export type Choice = {
  id: string;
  card: Exclude<MenuCard, { kind: 'NOTICE' }>;
  deadline: string | null;
  product?: PublicStorefrontProductSummaryDto;
  available: boolean;
  endMinute?: number | null;
};
export type Row = {
  metrics?: { taps: number; orders: number } | null;
  id: string;
  version: number;
  target: Target;
  endsAt: string;
  active: boolean;
  visible: boolean;
  reserved: boolean;
  reason: string | null;
};
export type PanelData = {
  storeId: string;
  name: string;
  color: string;
  cover: string | null;
  timeZone: string;
  now: string;
  canEdit: boolean;
  rows: Row[];
  choices: Choice[];
  categories: string[];
};
