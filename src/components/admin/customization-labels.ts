import type { CustomizationRevisionOrigin } from '@prisma/client';

import type { LayoutTemplate, VisualPreset } from '@/schemas/customization';
import type { BannerDestinationTypeValue } from '@/schemas/store-banner';

/** Nomes em português dos códigos de personalização mostrados ao administrador. */
export const LAYOUT_LABELS: Record<LayoutTemplate, string> = {
  CLASSIC_LIST: 'Lista clássica',
  MODERN_GRID: 'Grade moderna',
  EDITORIAL_HERO: 'Capa editorial',
};

export const PRESET_LABELS: Record<VisualPreset, string> = {
  CLASSIC: 'Clássico',
  MODERN: 'Moderno',
  MINIMALIST: 'Minimalista',
  BURGER: 'Hamburgueria',
  PIZZA: 'Pizzaria',
  ACAI_DESSERT: 'Açaí e sobremesas',
  EXECUTIVE_RESTAURANT: 'Restaurante executivo',
  DARK_PREMIUM: 'Escuro premium',
};

export const BANNER_DESTINATION_LABELS: Record<BannerDestinationTypeValue, string> = {
  NONE: 'Sem link',
  CATEGORY: 'Categoria',
  PRODUCT: 'Produto',
  COUPON: 'Cupom',
  INTERNAL_PATH: 'Página do cardápio',
};

export const REVISION_ORIGIN_LABELS: Record<CustomizationRevisionOrigin, string> = {
  SUPER_ADMIN_UI: 'Painel da plataforma',
  RESTORE: 'Restauração',
  MIGRATION: 'Migração',
  SYSTEM_DEFAULT: 'Padrão do sistema',
};
