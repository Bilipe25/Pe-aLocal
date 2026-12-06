import { describe, expect, it } from 'vitest';
import { resolveComboSelection } from '@/domain/offers/combo-selection';
import { checkoutComboItemSchema } from '@/schemas/checkout';
import {
  canonicalizeCheckoutForIdempotency,
  type CheckoutFingerprintInput,
} from '@/lib/orders/order-idempotency';

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const groups = [
  {
    id: id(1),
    quantity: 2,
    position: 0,
    choices: [
      { id: id(11), productId: id(21), priceDelta: 0 },
      { id: id(12), productId: id(22), priceDelta: 300 },
    ],
  },
  {
    id: id(2),
    quantity: 1,
    position: 1,
    choices: [{ id: id(13), productId: id(23), priceDelta: 0 }],
  },
];
const components = [
  { comboItemId: id(11), groupId: id(1), unitIndex: 0, notes: 'Sem cebola', optionIds: [id(31)] },
  { comboItemId: id(12), groupId: id(1), unitIndex: 1, notes: 'Ao ponto', optionIds: [] },
  { comboItemId: id(13), groupId: id(2), unitIndex: 0, notes: '', optionIds: [] },
];
const item = {
  kind: 'COMBO' as const,
  comboId: id(40),
  lineId: id(41),
  intentVersion: 2 as const,
  quantity: 1,
  components,
};

describe('intenção individual versionada do combo', () => {
  it('mantém escolhas, notas, extras e posições separados por unidade', () => {
    expect(checkoutComboItemSchema.safeParse(item).success).toBe(true);
    const resolved = resolveComboSelection(groups, components, 2)!;
    expect(
      resolved.map(({ quantity, productId, notes, optionIds, position }) => ({
        quantity,
        productId,
        notes,
        optionIds,
        position,
      })),
    ).toEqual([
      { quantity: 1, productId: id(21), notes: 'Sem cebola', optionIds: [id(31)], position: 0 },
      { quantity: 1, productId: id(22), notes: 'Ao ponto', optionIds: [], position: 1 },
      { quantity: 1, productId: id(23), notes: '', optionIds: [], position: 2 },
    ]);
    expect(new Set(resolved.map((entry) => entry.id)).size).toBe(3);
    expect(resolveComboSelection(groups, [...components].reverse(), 2)).toEqual(resolved);
  });
  it('expande V1 repetindo a configuração original do grupo', () => {
    const legacy = components
      .filter((component) => component.unitIndex === 0)
      .map(({ comboItemId, notes, optionIds }) => ({ comboItemId, notes, optionIds }));
    expect(
      checkoutComboItemSchema.safeParse({ ...item, intentVersion: undefined, components: legacy })
        .success,
    ).toBe(true);
    expect(resolveComboSelection(groups, legacy)?.map((component) => component.quantity)).toEqual([
      2, 1,
    ]);
  });
  it('rejeita falta, duplicação, índice ou escolha de outro grupo', () => {
    expect(resolveComboSelection(groups, components.slice(1), 2)).toBeNull();
    expect(resolveComboSelection(groups, [...components, components[0]], 2)).toBeNull();
    expect(
      resolveComboSelection(
        groups,
        [{ ...components[0], unitIndex: 2 }, ...components.slice(1)],
        2,
      ),
    ).toBeNull();
    expect(
      resolveComboSelection(
        groups,
        [{ ...components[0], comboItemId: id(13) }, ...components.slice(1)],
        2,
      ),
    ).toBeNull();
    expect(checkoutComboItemSchema.safeParse({ ...item, intentVersion: undefined }).success).toBe(
      false,
    );
  });
  it('inclui o índice na idempotência e preserva o hash V1 sem campos novos', () => {
    const input = {
      modality: 'PICKUP',
      identityMode: 'VISITOR',
      customerName: 'Teste',
      customerPhone: '85999999999',
      paymentMethod: 'CASH',
      items: [item],
    } as CheckoutFingerprintInput;
    const canonical = canonicalizeCheckoutForIdempotency(input);
    const changed = {
      ...item,
      components: components.map((component, index) =>
        index < 2 ? { ...component, unitIndex: 1 - component.unitIndex } : component,
      ),
    };
    expect(canonicalizeCheckoutForIdempotency({ ...input, items: [changed] })).not.toBe(canonical);
    expect(
      canonicalizeCheckoutForIdempotency({
        ...input,
        items: [{ ...item, components: [...components].reverse() }],
      }),
    ).toBe(canonical);
    const legacy = {
      ...item,
      intentVersion: undefined,
      components: components
        .filter((entry) => entry.unitIndex === 0)
        .map(({ comboItemId, notes, optionIds }) => ({ comboItemId, notes, optionIds })),
    };
    expect(canonicalizeCheckoutForIdempotency({ ...input, items: [legacy] })).not.toContain(
      'unitIndex',
    );
    expect(canonicalizeCheckoutForIdempotency({ ...input, items: [legacy] })).not.toContain(
      'intentVersion',
    );
  });
});
