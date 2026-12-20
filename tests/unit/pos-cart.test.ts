import { describe, expect, it } from 'vitest';

import {
  addCartLine,
  describeCartLine,
  replaceCartLine,
  type PosCartLine,
} from '@/features/pos/pos-cart';

const COCA = '11111111-1111-4111-8111-111111111111';
const PIZZA = '22222222-2222-4222-8222-222222222222';
const BORDA = '33333333-3333-4333-8333-333333333333';
const CALABRESA = '44444444-4444-4444-8444-444444444444';
const COMBO = '55555555-5555-4555-8555-555555555555';
const COMBO_PIZZA = '66666666-6666-4666-8666-666666666666';
const COMBO_BEBIDA = '77777777-7777-4777-8777-777777777777';

const products = [
  { id: COCA, name: 'Coca 350ml', optionGroups: [] },
  {
    id: PIZZA,
    name: 'Pizza grande',
    optionGroups: [
      { options: [{ id: CALABRESA, name: 'Calabresa' }] },
      { options: [{ id: BORDA, name: 'Borda de catupiry' }] },
    ],
  },
];

function product(overrides: Partial<PosCartLine> = {}): PosCartLine {
  return {
    kind: 'PRODUCT',
    lineId: crypto.randomUUID(),
    productId: COCA,
    quantity: 1,
    notes: '',
    optionIds: [],
    label: 'Coca 350ml',
    displayPrice: 600,
    ...overrides,
  } as PosCartLine;
}

describe('carrinho do PDV', () => {
  it('soma produto simples na mesma linha', () => {
    const cart = addCartLine(addCartLine([], product()), product());
    expect(cart).toHaveLength(1);
    expect(cart[0]!.quantity).toBe(2);
  });

  it('não passa de 99 unidades por linha', () => {
    const cart = addCartLine([product({ quantity: 98 })], product({ quantity: 5 }));
    expect(cart[0]!.quantity).toBe(99);
  });

  it('mantém linhas separadas quando há opção ou observação', () => {
    let cart = addCartLine([], product());
    cart = addCartLine(cart, product({ notes: 'sem gelo' }));
    cart = addCartLine(
      cart,
      product({ productId: PIZZA, optionIds: [CALABRESA], label: 'Pizza grande' }),
    );
    cart = addCartLine(
      cart,
      product({ productId: PIZZA, optionIds: [CALABRESA], label: 'Pizza grande' }),
    );
    expect(cart).toHaveLength(4);
  });

  it('mostra adicionais e observação da linha', () => {
    const line = product({
      productId: PIZZA,
      optionIds: [CALABRESA, BORDA],
      notes: ' sem cebola ',
      label: 'Pizza grande',
    });
    expect(describeCartLine(line, products, [])).toEqual({
      details: ['Calabresa', 'Borda de catupiry'],
      notes: ['sem cebola'],
    });
  });

  it('mostra os itens do combo com opções e observações', () => {
    const line = {
      kind: 'COMBO',
      lineId: crypto.randomUUID(),
      comboId: COMBO,
      quantity: 1,
      components: [
        { comboItemId: COMBO_PIZZA, optionIds: [BORDA], notes: 'bem assada' },
        { comboItemId: COMBO_BEBIDA, optionIds: [], notes: '' },
      ],
      label: 'Combo família',
      displayPrice: 8900,
    } as PosCartLine;
    const offers = [
      {
        id: COMBO,
        kind: 'COMBO',
        components: [
          { comboItemId: COMBO_PIZZA, product: products[1]! },
          { comboItemId: COMBO_BEBIDA, product: products[0]! },
        ],
      },
    ];
    expect(describeCartLine(line, products, offers)).toEqual({
      details: ['Pizza grande (Borda de catupiry)', 'Coca 350ml'],
      notes: ['Pizza grande: bem assada'],
    });
  });

  it('editar troca a linha no mesmo lugar', () => {
    const first = product({ productId: PIZZA, optionIds: [CALABRESA], label: 'Pizza grande' });
    const second = product();
    const edited = { ...first, optionIds: [CALABRESA, BORDA], quantity: 2 };
    const cart = replaceCartLine([first, second], edited);
    expect(cart.map((line) => line.lineId)).toEqual([first.lineId, second.lineId]);
    expect(cart[0]).toMatchObject({ quantity: 2, optionIds: [CALABRESA, BORDA] });
  });

  it('editar e tirar a observação junta com a linha simples igual', () => {
    const plain = product({ quantity: 2 });
    const withNote = product({ notes: 'sem gelo' });
    const cart = replaceCartLine([plain, withNote], { ...withNote, notes: '' } as PosCartLine);
    expect(cart).toHaveLength(1);
    expect(cart[0]!.quantity).toBe(3);
  });
});
