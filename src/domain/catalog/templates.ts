// Modelos de cardápio por segmento. Tudo entra oculto ("Visível no cardápio"
// desligado) para o lojista revisar nomes e preços antes de mostrar.

export interface CatalogTemplateOption {
  name: string;
  /** Centavos. */
  price: number;
  description?: string;
  maxFlavors?: number;
  /** Preço do sabor por tamanho, pelo nome do tamanho (centavos). */
  sizePrices?: Record<string, number>;
}

export interface CatalogTemplateGroup {
  title: string;
  description?: string;
  kind?: 'SIZE';
  isRequired: boolean;
  isMultiple: boolean;
  minSelections: number;
  maxSelections: number;
  pricingMode?: 'SUM' | 'AVERAGE' | 'HIGHEST';
  options: CatalogTemplateOption[];
}

export interface CatalogTemplateProduct {
  name: string;
  description: string;
  /** Centavos. */
  price: number;
  groups?: CatalogTemplateGroup[];
}

export interface CatalogTemplate {
  key: 'burger' | 'pizza' | 'acai' | 'meals';
  label: string;
  description: string;
  categories: { name: string; products: CatalogTemplateProduct[] }[];
}

const doneness: CatalogTemplateGroup = {
  title: 'Ponto da carne',
  isRequired: true,
  isMultiple: false,
  minSelections: 1,
  maxSelections: 1,
  options: [
    { name: 'Ao ponto', price: 0 },
    { name: 'Bem passado', price: 0 },
    { name: 'Mal passado', price: 0 },
  ],
};

const burgerExtras: CatalogTemplateGroup = {
  title: 'Adicionais',
  isRequired: false,
  isMultiple: true,
  minSelections: 0,
  maxSelections: 5,
  options: [
    { name: 'Bacon', price: 400 },
    { name: 'Cheddar', price: 300 },
    { name: 'Ovo', price: 250 },
    { name: 'Carne extra', price: 800 },
  ],
};

const drinks = {
  name: 'Bebidas',
  products: [
    { name: 'Refrigerante lata', description: '350 ml', price: 600 },
    { name: 'Água mineral', description: '500 ml', price: 400 },
    { name: 'Suco natural', description: '500 ml', price: 900 },
  ],
};

export const CATALOG_TEMPLATES: readonly CatalogTemplate[] = [
  {
    key: 'burger',
    label: 'Hamburgueria',
    description: 'Lanches com ponto da carne e adicionais, porções e bebidas.',
    categories: [
      {
        name: 'Lanches',
        products: [
          {
            name: 'X-Burguer',
            description: 'Pão, hambúrguer 150 g, queijo e molho da casa.',
            price: 2490,
            groups: [doneness, burgerExtras],
          },
          {
            name: 'X-Salada',
            description: 'Pão, hambúrguer 150 g, queijo, alface e tomate.',
            price: 2690,
            groups: [doneness, burgerExtras],
          },
          {
            name: 'X-Bacon',
            description: 'Pão, hambúrguer 150 g, queijo e bacon crocante.',
            price: 2990,
            groups: [doneness, burgerExtras],
          },
        ],
      },
      {
        name: 'Porções',
        products: [
          { name: 'Batata frita', description: 'Porção individual.', price: 1490 },
          { name: 'Onion rings', description: 'Anéis de cebola empanados.', price: 1690 },
        ],
      },
      drinks,
    ],
  },
  {
    key: 'pizza',
    label: 'Pizzaria',
    description: 'Pizza com tamanhos e até 3 sabores, bebidas.',
    categories: [
      {
        name: 'Pizzas',
        products: [
          {
            name: 'Pizza',
            description: 'Escolha o tamanho e os sabores.',
            price: 0,
            groups: [
              {
                title: 'Tamanho',
                kind: 'SIZE',
                isRequired: true,
                isMultiple: false,
                minSelections: 1,
                maxSelections: 1,
                options: [
                  { name: 'Média', price: 0, maxFlavors: 2, description: '6 fatias' },
                  { name: 'Grande', price: 0, maxFlavors: 3, description: '8 fatias' },
                ],
              },
              {
                title: 'Sabores',
                isRequired: true,
                isMultiple: true,
                minSelections: 1,
                maxSelections: 3,
                pricingMode: 'AVERAGE',
                options: [
                  {
                    name: 'Mussarela',
                    price: 4990,
                    description: 'Molho, mussarela e orégano.',
                    sizePrices: { Média: 3990, Grande: 4990 },
                  },
                  {
                    name: 'Calabresa',
                    price: 5290,
                    description: 'Molho, mussarela, calabresa e cebola.',
                    sizePrices: { Média: 4290, Grande: 5290 },
                  },
                  {
                    name: 'Portuguesa',
                    price: 5690,
                    description: 'Molho, mussarela, presunto, ovo, cebola e azeitona.',
                    sizePrices: { Média: 4590, Grande: 5690 },
                  },
                ],
              },
            ],
          },
        ],
      },
      drinks,
    ],
  },
  {
    key: 'acai',
    label: 'Açaí',
    description: 'Copos por tamanho com acompanhamentos.',
    categories: [
      {
        name: 'Açaí',
        products: [
          {
            name: 'Açaí 500 ml',
            description: 'Monte do seu jeito.',
            price: 1890,
            groups: [
              {
                title: 'Acompanhamentos',
                description: 'Até 4 inclusos.',
                isRequired: false,
                isMultiple: true,
                minSelections: 0,
                maxSelections: 4,
                options: [
                  { name: 'Granola', price: 0 },
                  { name: 'Banana', price: 0 },
                  { name: 'Leite em pó', price: 0 },
                  { name: 'Paçoca', price: 0 },
                ],
              },
              {
                title: 'Turbine',
                isRequired: false,
                isMultiple: true,
                minSelections: 0,
                maxSelections: 3,
                options: [
                  { name: 'Nutella', price: 500 },
                  { name: 'Morango', price: 400 },
                  { name: 'Leite condensado', price: 300 },
                ],
              },
            ],
          },
        ],
      },
      drinks,
    ],
  },
  {
    key: 'meals',
    label: 'Marmitaria / Restaurante',
    description: 'Pratos do dia com acompanhamentos e bebidas.',
    categories: [
      {
        name: 'Pratos',
        products: [
          {
            name: 'Marmita tradicional',
            description: 'Arroz, feijão, salada e uma proteína.',
            price: 2290,
            groups: [
              {
                title: 'Proteína',
                isRequired: true,
                isMultiple: false,
                minSelections: 1,
                maxSelections: 1,
                options: [
                  { name: 'Frango grelhado', price: 0 },
                  { name: 'Bife acebolado', price: 300 },
                  { name: 'Ovo frito', price: 0 },
                ],
              },
            ],
          },
          { name: 'Prato executivo', description: 'Prato do dia completo.', price: 2890 },
        ],
      },
      drinks,
    ],
  },
];

export function findCatalogTemplate(key: string): CatalogTemplate | undefined {
  return CATALOG_TEMPLATES.find((template) => template.key === key);
}
