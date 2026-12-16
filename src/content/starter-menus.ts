import type { OptionGroupPricingMode } from '@/domain/catalog/option-pricing';

/**
 * Cardápios de exemplo criados junto com a loja no cadastro pelo site.
 *
 * O lojista troca nomes e preços em vez de começar do zero. As chaves são os
 * mesmos slugs de `MARKETING_SEGMENTS`; "outro" cria a loja sem cardápio.
 * Preços em centavos.
 */

export const STARTER_SEGMENTS = [
  'hamburgueria',
  'pizzaria',
  'acai-e-sorvete',
  'marmitaria-e-restaurante',
  'lanchonete-e-padaria',
  'bar-e-petiscaria',
  'outro',
] as const;

export type StarterSegment = (typeof STARTER_SEGMENTS)[number];

export const STARTER_SEGMENT_LABELS: Record<StarterSegment, string> = {
  hamburgueria: 'Hamburgueria',
  pizzaria: 'Pizzaria',
  'acai-e-sorvete': 'Açaí e sorvete',
  'marmitaria-e-restaurante': 'Marmitaria e restaurante',
  'lanchonete-e-padaria': 'Lanchonete e padaria',
  'bar-e-petiscaria': 'Bar e petiscaria',
  outro: 'Outro tipo de negócio',
};

export interface StarterOption {
  name: string;
  price: number;
}

export interface StarterOptionGroup {
  title: string;
  isRequired: boolean;
  isMultiple: boolean;
  minSelections: number;
  maxSelections: number;
  /** Ausente = SUM. AVERAGE/HIGHEST para pizza de sabores. */
  pricingMode?: OptionGroupPricingMode;
  options: StarterOption[];
}

export interface StarterProduct {
  name: string;
  description: string;
  price: number;
  featured?: boolean;
  optionGroups?: StarterOptionGroup[];
}

export interface StarterCategory {
  name: string;
  products: StarterProduct[];
}

const extras = (options: StarterOption[], max = options.length): StarterOptionGroup => ({
  title: 'Adicionais',
  isRequired: false,
  isMultiple: true,
  minSelections: 0,
  maxSelections: max,
  options,
});

const drinks: StarterCategory = {
  name: 'Bebidas',
  products: [
    { name: 'Refrigerante lata', description: '350 ml. Consulte os sabores.', price: 600 },
    { name: 'Água mineral', description: '500 ml, com ou sem gás.', price: 400 },
  ],
};

export const STARTER_MENUS: Record<Exclude<StarterSegment, 'outro'>, StarterCategory[]> = {
  hamburgueria: [
    {
      name: 'Hambúrgueres',
      products: [
        {
          name: 'X-Burger',
          description: 'Pão brioche, hambúrguer de 150 g, queijo e molho da casa.',
          price: 2490,
          featured: true,
          optionGroups: [
            extras([
              { name: 'Bacon', price: 500 },
              { name: 'Queijo extra', price: 400 },
              { name: 'Ovo', price: 300 },
            ]),
          ],
        },
        {
          name: 'X-Salada',
          description: 'Hambúrguer de 150 g, queijo, alface, tomate e maionese.',
          price: 2690,
          optionGroups: [
            extras([
              { name: 'Bacon', price: 500 },
              { name: 'Queijo extra', price: 400 },
            ]),
          ],
        },
        {
          name: 'X-Bacon',
          description: 'Hambúrguer de 150 g, queijo, bacon crocante e cebola caramelizada.',
          price: 2990,
        },
      ],
    },
    {
      name: 'Porções',
      products: [
        { name: 'Batata frita', description: 'Porção de 300 g.', price: 1890 },
        { name: 'Anéis de cebola', description: 'Porção de 250 g com molho.', price: 2190 },
      ],
    },
    drinks,
  ],
  pizzaria: [
    {
      name: 'Pizzas',
      products: [
        {
          name: 'Pizza de muçarela',
          description: 'Molho de tomate, muçarela e orégano. 8 fatias.',
          price: 4990,
          featured: true,
          optionGroups: [
            {
              title: 'Borda',
              isRequired: false,
              isMultiple: false,
              minSelections: 0,
              maxSelections: 1,
              options: [
                { name: 'Catupiry', price: 900 },
                { name: 'Cheddar', price: 900 },
              ],
            },
          ],
        },
        {
          name: 'Pizza de calabresa',
          description: 'Calabresa fatiada, cebola, muçarela e azeitonas. 8 fatias.',
          price: 5290,
        },
        {
          name: 'Pizza portuguesa',
          description: 'Presunto, ovo, cebola, ervilha e muçarela. 8 fatias.',
          price: 5690,
        },
        {
          name: 'Pizza meio a meio',
          description: 'Escolha 2 sabores. O preço é a média dos dois. 8 fatias.',
          price: 0,
          optionGroups: [
            {
              title: 'Sabores',
              isRequired: true,
              isMultiple: true,
              minSelections: 2,
              maxSelections: 2,
              pricingMode: 'AVERAGE',
              options: [
                { name: 'Muçarela', price: 4990 },
                { name: 'Calabresa', price: 5290 },
                { name: 'Portuguesa', price: 5690 },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'Pizzas doces',
      products: [
        {
          name: 'Pizza de chocolate',
          description: 'Chocolate ao leite e granulado. 8 fatias.',
          price: 4790,
        },
      ],
    },
    {
      name: 'Bebidas',
      products: [
        { name: 'Refrigerante 2 L', description: 'Consulte os sabores.', price: 1400 },
        ...drinks.products,
      ],
    },
  ],
  'acai-e-sorvete': [
    {
      name: 'Açaí',
      products: [
        {
          name: 'Açaí 300 ml',
          description: 'Açaí batido na hora. Escolha os complementos.',
          price: 1590,
          featured: true,
          optionGroups: [
            extras(
              [
                { name: 'Leite em pó', price: 200 },
                { name: 'Granola', price: 200 },
                { name: 'Banana', price: 200 },
                { name: 'Leite condensado', price: 300 },
                { name: 'Morango', price: 400 },
              ],
              5,
            ),
          ],
        },
        {
          name: 'Açaí 500 ml',
          description: 'Açaí batido na hora. Escolha os complementos.',
          price: 2190,
          optionGroups: [
            extras(
              [
                { name: 'Leite em pó', price: 200 },
                { name: 'Granola', price: 200 },
                { name: 'Banana', price: 200 },
                { name: 'Leite condensado', price: 300 },
                { name: 'Morango', price: 400 },
              ],
              5,
            ),
          ],
        },
      ],
    },
    {
      name: 'Sorvetes',
      products: [
        { name: 'Casquinha', description: 'Uma bola, sabor à escolha.', price: 800 },
        { name: 'Milk-shake 400 ml', description: 'Chocolate, morango ou baunilha.', price: 1890 },
      ],
    },
  ],
  'marmitaria-e-restaurante': [
    {
      name: 'Marmitas',
      products: [
        {
          name: 'Marmita de frango grelhado',
          description: 'Arroz, feijão, frango grelhado, farofa e salada.',
          price: 2290,
          featured: true,
        },
        {
          name: 'Marmita de carne de panela',
          description: 'Arroz, feijão, carne de panela, purê e salada.',
          price: 2490,
        },
        {
          name: 'Marmita vegetariana',
          description: 'Arroz integral, feijão, legumes salteados e omelete.',
          price: 2190,
        },
      ],
    },
    {
      name: 'Sobremesas',
      products: [{ name: 'Pudim', description: 'Fatia de pudim de leite.', price: 900 }],
    },
    drinks,
  ],
  'lanchonete-e-padaria': [
    {
      name: 'Lanches',
      products: [
        {
          name: 'Misto quente',
          description: 'Pão de forma, presunto e queijo na chapa.',
          price: 1090,
          featured: true,
        },
        {
          name: 'Pão na chapa',
          description: 'Pão francês com manteiga na chapa.',
          price: 590,
        },
        {
          name: 'Coxinha',
          description: 'Coxinha de frango com catupiry.',
          price: 800,
        },
      ],
    },
    {
      name: 'Cafés e sucos',
      products: [
        { name: 'Café com leite', description: 'Copo de 200 ml.', price: 690 },
        { name: 'Suco de laranja', description: 'Natural, 400 ml.', price: 990 },
      ],
    },
  ],
  'bar-e-petiscaria': [
    {
      name: 'Petiscos',
      products: [
        {
          name: 'Batata frita com cheddar e bacon',
          description: 'Porção de 400 g.',
          price: 3490,
          featured: true,
        },
        {
          name: 'Calabresa acebolada',
          description: 'Porção de 400 g com pão.',
          price: 3290,
        },
        {
          name: 'Frango a passarinho',
          description: 'Porção de 500 g com alho frito.',
          price: 3990,
        },
      ],
    },
    {
      name: 'Bebidas',
      products: [
        {
          name: 'Cerveja long neck',
          description: '355 ml. Venda proibida para menores de 18 anos.',
          price: 1000,
        },
        ...drinks.products,
      ],
    },
  ],
};

export function starterMenuFor(segment: string | null | undefined): StarterCategory[] {
  if (!segment || segment === 'outro') return [];
  return STARTER_MENUS[segment as Exclude<StarterSegment, 'outro'>] ?? [];
}

/** Horário sugerido para a loja nova: terça a domingo, das 18h às 23h. */
export const STARTER_OPENING_HOURS = [
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
].map((dayOfWeek) => ({ dayOfWeek, openTime: '18:00', closeTime: '23:00' })) as {
  dayOfWeek: 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';
  openTime: string;
  closeTime: string;
}[];
