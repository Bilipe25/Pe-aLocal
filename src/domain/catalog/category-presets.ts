// Pontos de partida para uma categoria nova. Cada modelo sugere nome, descrição,
// horário (quando faz sentido) e alguns produtos de exemplo. Os produtos entram
// ocultos e com preço de referência, para o lojista revisar antes de mostrar.

import type { CategoryWeekday } from '@/domain/catalog/category-schedule';
import { CATALOG_TEMPLATES, type CatalogTemplateProduct } from '@/domain/catalog/templates';

export type CategoryPresetIcon =
  | 'sandwich'
  | 'pizza'
  | 'popcorn'
  | 'cooking-pot'
  | 'ice-cream'
  | 'cup-soda'
  | 'cake'
  | 'package'
  | 'coffee'
  | 'beer';

export interface CategoryPreset {
  key: string;
  name: string;
  description: string;
  icon: CategoryPresetIcon;
  /** Outros nomes comuns: servem para reconhecer uma categoria que a loja já tem. */
  aliases?: readonly string[];
  schedule?: {
    weekdays?: readonly CategoryWeekday[];
    startMinute?: number;
    endMinuteExclusive?: number;
    /** Como o horário aparece no cartão, ex.: "Das 6h às 11h". */
    label: string;
  };
  products: readonly CatalogTemplateProduct[];
}

function templateProducts(templateKey: string, categoryName: string) {
  return (
    CATALOG_TEMPLATES.find((template) => template.key === templateKey)?.categories.find(
      (category) => category.name === categoryName,
    )?.products ?? []
  );
}

export const CATEGORY_PRESETS: readonly CategoryPreset[] = [
  {
    key: 'lanches',
    name: 'Lanches',
    description: 'Hambúrgueres artesanais e clássicos da casa.',
    icon: 'sandwich',
    aliases: ['hamburgueres', 'hambúrgueres', 'burgers', 'sanduiches', 'sanduíches'],
    products: templateProducts('burger', 'Lanches'),
  },
  {
    key: 'pizzas',
    name: 'Pizzas',
    description: 'Escolha o tamanho e monte com até 3 sabores.',
    icon: 'pizza',
    aliases: ['pizza', 'pizzas salgadas'],
    products: templateProducts('pizza', 'Pizzas'),
  },
  {
    key: 'porcoes',
    name: 'Porções',
    description: 'Para dividir ou acompanhar o pedido.',
    icon: 'popcorn',
    aliases: ['porcoes', 'petiscos', 'acompanhamentos'],
    products: templateProducts('burger', 'Porções'),
  },
  {
    key: 'pratos',
    name: 'Pratos e marmitas',
    description: 'Refeições completas para o almoço e o jantar.',
    icon: 'cooking-pot',
    aliases: ['pratos', 'marmitas', 'refeicoes', 'refeições', 'executivos'],
    products: templateProducts('meals', 'Pratos'),
  },
  {
    key: 'acai',
    name: 'Açaí',
    description: 'Monte do seu jeito com complementos.',
    icon: 'ice-cream',
    aliases: ['acai', 'açaí e cremes'],
    products: templateProducts('acai', 'Açaí'),
  },
  {
    key: 'bebidas',
    name: 'Bebidas',
    description: 'Refrigerantes, sucos e água.',
    icon: 'cup-soda',
    aliases: ['refrigerantes', 'sucos', 'bebidas geladas'],
    products: templateProducts('burger', 'Bebidas'),
  },
  {
    key: 'sobremesas',
    name: 'Sobremesas',
    description: 'Um doce para fechar o pedido.',
    icon: 'cake',
    aliases: ['doces', 'sobremesa'],
    products: [
      { name: 'Pudim', description: 'Fatia de pudim de leite condensado.', price: 1090 },
      { name: 'Brownie', description: 'Brownie de chocolate com casquinha.', price: 990 },
      { name: 'Mousse de maracujá', description: 'Pote de 200 ml.', price: 890 },
    ],
  },
  {
    key: 'combos',
    name: 'Combos',
    description: 'Lanche, acompanhamento e bebida por um preço especial.',
    icon: 'package',
    aliases: ['combo', 'promocoes', 'promoções'],
    products: [],
  },
  {
    key: 'cafe-da-manha',
    name: 'Café da manhã',
    description: 'Servido só pela manhã.',
    icon: 'coffee',
    aliases: ['cafe', 'café', 'cafes', 'cafés'],
    schedule: { startMinute: 6 * 60, endMinuteExclusive: 11 * 60, label: 'Das 6h às 11h' },
    products: [
      { name: 'Pão na chapa', description: 'Pão francês com manteiga.', price: 690 },
      { name: 'Café com leite', description: 'Copo de 300 ml.', price: 590 },
      { name: 'Misto quente', description: 'Pão de forma, presunto e queijo.', price: 1190 },
    ],
  },
  {
    key: 'happy-hour',
    name: 'Happy hour',
    description: 'Petiscos e bebidas no fim da tarde.',
    icon: 'beer',
    aliases: ['cervejas', 'bar', 'drinks'],
    schedule: {
      weekdays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
      startMinute: 17 * 60,
      endMinuteExclusive: 20 * 60,
      label: 'Seg a sex, das 17h às 20h',
    },
    products: [
      { name: 'Cerveja long neck', description: '355 ml.', price: 990 },
      { name: 'Batata com cheddar e bacon', description: 'Porção para 2 pessoas.', price: 3290 },
    ],
  },
];

export function findCategoryPreset(key: string | null | undefined) {
  if (!key) return undefined;
  return CATEGORY_PRESETS.find((preset) => preset.key === key);
}

export function normalizeCategoryName(name: string) {
  return name
    .trim()
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/** A loja já tem uma categoria deste modelo? Compara nome e apelidos, sem acentos. */
export function findExistingCategoryForPreset<T extends { name: string }>(
  preset: CategoryPreset,
  categories: readonly T[],
): T | undefined {
  const names = new Set(
    [preset.name, ...(preset.aliases ?? [])].map((name) => normalizeCategoryName(name)),
  );
  return categories.find((category) => names.has(normalizeCategoryName(category.name)));
}
