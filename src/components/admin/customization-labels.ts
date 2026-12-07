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

export const PRESET_DESCRIPTIONS: Record<VisualPreset, string> = {
  CLASSIC: 'Equilibrado e acolhedor, em lista. Serve para quase todo cardápio.',
  MODERN: 'Limpo e tecnológico, em grade, com preços na cor principal.',
  MINIMALIST: 'Sem excessos: linhas finas, contornos e muito respiro.',
  BURGER: 'Forte e apetitoso, em grade, com títulos em caixa alta.',
  PIZZA: 'Tradicional e caloroso, em lista, com faixa listrada nos títulos.',
  ACAI_DESSERT: 'Divertido e colorido, em grade, com degradês nos destaques.',
  EXECUTIVE_RESTAURANT: 'Sóbrio e elegante, com capa editorial e lista de cardápio impresso.',
  DARK_PREMIUM: 'Fundo escuro com detalhes dourados e capa editorial.',
};

export const LAYOUT_DESCRIPTIONS: Record<LayoutTemplate, string> = {
  CLASSIC_LIST: 'Capa compacta e catálogo estreito, ideal para o celular.',
  MODERN_GRID: 'Catálogo mais largo no computador e destaques maiores.',
  EDITORIAL_HERO: 'Capa alta com título grande, categorias em abas e lista sem caixas.',
};

export const CATEGORY_NAVIGATION_LABELS = {
  HORIZONTAL_STICKY: 'Barra fixa no topo',
  VERTICAL: 'Lista vertical',
  DROPDOWN: 'Menu de seleção',
} as const;

export const CART_PRESENTATION_LABELS = {
  FLOATING: 'Botão flutuante',
  STICKY: 'Barra fixa no rodapé',
} as const;

export const PRODUCT_PRESENTATION_LABELS = {
  LIST: 'Lista (foto ao lado)',
  GRID: 'Grade (foto em cima)',
} as const;

/** Seções que o lojista pode reordenar ou ocultar (a capa fica sempre no topo). */
export const ORDERABLE_SECTION_LABELS = {
  BANNERS: 'Banners',
  FEATURED: 'Destaques',
  CATEGORIES: 'Menu de categorias',
  CATALOG: 'Catálogo',
  STORE_INFO: 'Sobre a loja',
} as const;
