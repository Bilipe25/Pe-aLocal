import 'server-only';

import { unstable_cache } from 'next/cache';

import {
  isBlockedByStock,
  isOptionOutToday,
  withoutOutOfStock,
} from '@/domain/catalog/option-stock';
import { CACHE_TAGS } from '@/server/cache';
import { getDb } from '@/server/database/client';

/** Produtos com algum adicional em falta. Quase sempre vazio, então a consulta é barata. */
function loadProductsWithOptionsOut(storeId: string, tenantId: string) {
  return unstable_cache(
    () =>
      getDb().product.findMany({
        where: {
          tenantId,
          storeId,
          archivedAt: null,
          isAvailable: true,
          optionGroups: {
            some: {
              isActive: true,
              archivedAt: null,
              options: { some: { archivedAt: null, unavailableUntil: { gt: new Date() } } },
            },
          },
        },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          optionGroups: {
            where: { isActive: true, archivedAt: null },
            select: {
              isRequired: true,
              minSelections: true,
              options: {
                where: { isAvailable: true, archivedAt: null },
                orderBy: { id: 'asc' },
                select: { id: true, unavailableUntil: true },
              },
            },
          },
        },
      }),
    ['store-options-out-v1', storeId, tenantId],
    { revalidate: 60, tags: [CACHE_TAGS.catalog(storeId)] },
  )();
}

export interface StoreStockEffect {
  /** Produto sem opções para um grupo obrigatório: aparece esgotado. */
  blocked: Set<string>;
  /** Produtos afetados: ainda há algo para escolher? */
  configurable: Map<string, boolean>;
  /** Muda quando um adicional sai ou volta, para o cardápio aberto se atualizar. */
  stamp: string;
}

/**
 * O que acabou hoje e o efeito nos produtos. O cache guarda a data de volta e a
 * comparação com o relógio é feita a cada leitura, para nada voltar atrasado.
 */
export async function getStoreStockEffect(
  storeId: string,
  tenantId: string,
  now = new Date(),
): Promise<StoreStockEffect> {
  const products = await loadProductsWithOptionsOut(storeId, tenantId);
  const blocked = new Set<string>();
  const configurable = new Map<string, boolean>();
  const out: string[] = [];
  for (const product of products) {
    const options = product.optionGroups.flatMap((group) => group.options);
    const missing = options.filter((option) => isOptionOutToday(option, now));
    if (missing.length === 0) continue;
    out.push(...missing.map((option) => option.id));
    if (isBlockedByStock(product.optionGroups, now)) blocked.add(product.id);
    configurable.set(
      product.id,
      withoutOutOfStock(product.optionGroups, now).some((group) => group.options.length > 0),
    );
  }
  return { blocked, configurable, stamp: stampOf(out) };
}

function stampOf(ids: string[]) {
  if (ids.length === 0) return '0';
  let hash = 5381;
  for (const char of ids.sort().join()) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  return `${ids.length}-${hash.toString(36)}`;
}
