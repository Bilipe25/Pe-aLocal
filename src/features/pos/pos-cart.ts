import type { PosQuoteInput } from '@/schemas/pos';

export type PosCartInput = PosQuoteInput['items'][number];
export type PosCartLine = PosCartInput & { label: string; displayPrice: number };

interface OptionSource {
  optionGroups: ReadonlyArray<{
    options: ReadonlyArray<{ id: string; name: string }>;
  }>;
}

interface ProductSource extends OptionSource {
  id: string;
  name: string;
}

interface OfferSource {
  id: string;
  kind: string;
  components?: ReadonlyArray<{ comboItemId: string; product: ProductSource }>;
  groups?: ReadonlyArray<{
    choices: ReadonlyArray<{ choiceId: string; product: ProductSource }>;
  }>;
}

const MAX_LINE_QUANTITY = 99;

function optionNames(source: OptionSource | undefined, optionIds: readonly string[]) {
  if (!source || optionIds.length === 0) return [];
  const names = new Map(
    source.optionGroups.flatMap((group) =>
      group.options.map((option) => [option.id, option.name] as const),
    ),
  );
  return optionIds.flatMap((id) => {
    const name = names.get(id);
    return name ? [name] : [];
  });
}

/**
 * O que o operador confere com o cliente antes de mandar para a cozinha:
 * adicionais, sabores, tamanho, itens do combo e observações.
 */
export function describeCartLine(
  line: PosCartLine,
  products: readonly ProductSource[],
  offers: readonly OfferSource[],
): { details: string[]; notes: string[] } {
  if (line.kind !== 'COMBO') {
    const product = products.find((candidate) => candidate.id === line.productId);
    return {
      details: optionNames(product, line.optionIds),
      notes: line.notes.trim() ? [line.notes.trim()] : [],
    };
  }
  const offer = offers.find((candidate) => candidate.id === line.comboId);
  const componentProducts = new Map<string, ProductSource>();
  for (const component of offer?.components ?? []) {
    componentProducts.set(component.comboItemId, component.product);
  }
  for (const group of offer?.groups ?? []) {
    for (const choice of group.choices) componentProducts.set(choice.choiceId, choice.product);
  }
  const details = line.components.map((component) => {
    const product = componentProducts.get(component.comboItemId);
    const options = optionNames(product, component.optionIds);
    const name = product?.name ?? 'Item do combo';
    return options.length > 0 ? `${name} (${options.join(', ')})` : name;
  });
  const notes = line.components.flatMap((component) => {
    const note = component.notes?.trim();
    if (!note) return [];
    const name = componentProducts.get(component.comboItemId)?.name;
    return [name ? `${name}: ${note}` : note];
  });
  return { details, notes };
}

function isPlainProductLine(line: PosCartLine) {
  return line.kind !== 'COMBO' && line.optionIds.length === 0 && !line.notes.trim();
}

function sameProduct(left: PosCartLine, right: PosCartLine) {
  return left.kind !== 'COMBO' && right.kind !== 'COMBO' && left.productId === right.productId;
}

/**
 * Produto sem opções nem observação soma na linha que já existe: três toques
 * em "Coca" viram "3× Coca", não três linhas.
 */
export function addCartLine(cart: readonly PosCartLine[], line: PosCartLine): PosCartLine[] {
  if (isPlainProductLine(line)) {
    const index = cart.findIndex(
      (current) => sameProduct(current, line) && isPlainProductLine(current),
    );
    if (index >= 0) {
      return cart.map((current, position) =>
        position === index
          ? {
              ...current,
              quantity: Math.min(MAX_LINE_QUANTITY, current.quantity + line.quantity),
            }
          : current,
      );
    }
  }
  return [...cart, line];
}

/** Troca a linha editada mantendo a posição; se ficou igual a outra simples, junta. */
export function replaceCartLine(cart: readonly PosCartLine[], line: PosCartLine): PosCartLine[] {
  const index = cart.findIndex((current) => current.lineId === line.lineId);
  if (index < 0) return addCartLine(cart, line);
  const without = cart.filter((current) => current.lineId !== line.lineId);
  if (isPlainProductLine(line)) {
    const twin = without.findIndex(
      (current) => sameProduct(current, line) && isPlainProductLine(current),
    );
    if (twin >= 0) return addCartLine(without, line);
  }
  return [...cart.slice(0, index), line, ...cart.slice(index + 1)];
}
