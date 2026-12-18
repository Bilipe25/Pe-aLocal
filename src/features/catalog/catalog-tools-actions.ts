'use server';

import { updateTag } from 'next/cache';
import type { DayOfWeek, Prisma } from '@prisma/client';
import { z } from 'zod';

import { Permission } from '@/server/permissions';
import { CACHE_TAGS } from '@/server/cache';
import {
  actionError,
  actionSuccess,
  NotFoundError,
  ValidationError,
  type ActionResult,
} from '@/server/errors';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import * as categoryRepo from '@/server/repositories/category.repository';
import * as productRepo from '@/server/repositories/product.repository';
import { getDb } from '@/server/database/client';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import { adjustPriceCents } from '@/domain/catalog/price-adjust';
import { CATALOG_IMPORT_MAX_ROWS } from '@/domain/catalog/csv-import';
import { findCatalogTemplate, type CatalogTemplateGroup } from '@/domain/catalog/templates';
import { findCategoryPreset } from '@/domain/catalog/category-presets';
import { createCategorySchema } from '@/schemas/catalog';

type Tx = Prisma.TransactionClient;

function fail(message: string) {
  return actionError(new ValidationError(message));
}

async function nextSortOrder(
  tx: Tx,
  kind: 'category' | 'product',
  where: { tenantId: string; storeId?: string; categoryId?: string },
) {
  const last =
    kind === 'category'
      ? await tx.category.findFirst({
          where: { tenantId: where.tenantId, storeId: where.storeId, archivedAt: null },
          orderBy: { sortOrder: 'desc' },
          select: { sortOrder: true },
        })
      : await tx.product.findFirst({
          where: { tenantId: where.tenantId, categoryId: where.categoryId, archivedAt: null },
          orderBy: { sortOrder: 'desc' },
          select: { sortOrder: true },
        });
  return (last?.sortOrder ?? 0) + 1000;
}

// =============================================================================
// Cópia de grupos de adicionais (duplicar produto e "usar grupo de outro produto")
// =============================================================================

const sourceGroupSelect = {
  id: true,
  title: true,
  description: true,
  isRequired: true,
  isMultiple: true,
  minSelections: true,
  maxSelections: true,
  pricingMode: true,
  kind: true,
  isActive: true,
  sortOrder: true,
  options: {
    where: { archivedAt: null },
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      name: true,
      price: true,
      description: true,
      imageAssetId: true,
      maxFlavors: true,
      isAvailable: true,
      sortOrder: true,
      sizePrices: { select: { sizeOptionId: true, price: true } },
    },
  },
} satisfies Prisma.ProductOptionGroupSelect;

type SourceGroup = Prisma.ProductOptionGroupGetPayload<{ select: typeof sourceGroupSelect }>;

/**
 * Copia grupos (com opções e preços por tamanho) para outro produto. Um grupo de
 * tamanho só entra se o destino ainda não tiver um. Preços por tamanho só são
 * copiados quando o tamanho de origem também foi copiado.
 */
async function copyGroupsIntoProduct(tx: Tx, groups: SourceGroup[], targetProductId: string) {
  const targetHasSize =
    (await tx.productOptionGroup.count({
      where: { productId: targetProductId, archivedAt: null, kind: 'SIZE' },
    })) > 0;
  const last = await tx.productOptionGroup.findFirst({
    where: { productId: targetProductId, archivedAt: null },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  });
  let sortOrder = last?.sortOrder ?? 0;
  const optionIdMap = new Map<string, string>();
  const pendingSizePrices: { newOptionId: string; sizeOptionId: string; price: number }[] = [];
  let copied = 0;
  let skippedSize = false;

  const ordered = [...groups].sort((a, b) =>
    a.kind === b.kind ? a.sortOrder - b.sortOrder : a.kind === 'SIZE' ? -1 : 1,
  );
  for (const group of ordered) {
    if (group.kind === 'SIZE' && targetHasSize) {
      skippedSize = true;
      continue;
    }
    sortOrder += 1000;
    const created = await tx.productOptionGroup.create({
      data: {
        productId: targetProductId,
        title: group.title,
        description: group.description,
        isRequired: group.isRequired,
        isMultiple: group.isMultiple,
        minSelections: group.minSelections,
        maxSelections: group.maxSelections,
        pricingMode: group.pricingMode,
        kind: group.kind,
        isActive: group.isActive,
        sortOrder,
      },
      select: { id: true },
    });
    copied += 1;
    for (const option of group.options) {
      const newOption = await tx.productOption.create({
        data: {
          groupId: created.id,
          name: option.name,
          price: option.price,
          description: option.description,
          imageAssetId: option.imageAssetId,
          maxFlavors: option.maxFlavors,
          isAvailable: option.isAvailable,
          sortOrder: option.sortOrder,
        },
        select: { id: true },
      });
      optionIdMap.set(option.id, newOption.id);
      for (const sizePrice of option.sizePrices) {
        pendingSizePrices.push({
          newOptionId: newOption.id,
          sizeOptionId: sizePrice.sizeOptionId,
          price: sizePrice.price,
        });
      }
    }
  }

  const sizePrices = pendingSizePrices.flatMap((entry) => {
    const sizeOptionId = optionIdMap.get(entry.sizeOptionId);
    return sizeOptionId ? [{ optionId: entry.newOptionId, sizeOptionId, price: entry.price }] : [];
  });
  if (sizePrices.length > 0) await tx.productOptionSizePrice.createMany({ data: sizePrices });
  return { copied, skippedSize };
}

export async function duplicateProductAction(
  productId: string,
): Promise<ActionResult<{ id: string }>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    const source = await getDb().product.findFirst({
      where: { id: productId, tenantId: session.tenantId, storeId: store.id, archivedAt: null },
      select: {
        id: true,
        categoryId: true,
        name: true,
        description: true,
        imageUrl: true,
        imageAssetId: true,
        basePrice: true,
        allowNotes: true,
        tags: true,
        servesPeople: true,
        optionGroups: {
          where: { archivedAt: null },
          orderBy: { sortOrder: 'asc' },
          select: sourceGroupSelect,
        },
      },
    });
    if (!source) return actionError(new NotFoundError('Produto'));

    const copy = await getDb().$transaction(async (tx) => {
      const name = `${source.name} (cópia)`.slice(0, 120);
      const created = await tx.product.create({
        data: {
          tenantId: session.tenantId,
          storeId: store.id,
          categoryId: source.categoryId,
          name,
          description: source.description,
          imageUrl: source.imageUrl,
          imageAssetId: source.imageAssetId,
          basePrice: source.basePrice,
          allowNotes: source.allowNotes,
          tags: source.tags,
          servesPeople: source.servesPeople,
          // A cópia nasce oculta: o lojista ajusta nome e preço antes de mostrar.
          isAvailable: false,
          sortOrder: await nextSortOrder(tx, 'product', {
            tenantId: session.tenantId,
            categoryId: source.categoryId,
          }),
        },
        select: { id: true },
      });
      await copyGroupsIntoProduct(tx, source.optionGroups, created.id);
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'PRODUCT_DUPLICATED',
          entity: 'Product',
          entityId: created.id,
          metadata: { sourceProductId: source.id, name },
        },
        tx,
      );
      return created;
    });

    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ id: copy.id });
  } catch (error) {
    return actionError(error);
  }
}

/** Acima disso a cópia vira uma transação longa demais: melhor duplicar por partes. */
const DUPLICATE_CATEGORY_MAX_PRODUCTS = 60;

/**
 * Duplica a categoria com seus produtos (e adicionais). A cópia nasce oculta do
 * cardápio, no fim da lista, para o lojista renomear e revisar antes de mostrar.
 */
export async function duplicateCategoryAction(
  categoryId: string,
): Promise<ActionResult<{ id: string; products: number }>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    const source = await getDb().category.findFirst({
      where: { id: categoryId, tenantId: session.tenantId, storeId: store.id, archivedAt: null },
      select: {
        id: true,
        name: true,
        description: true,
        imageAssetId: true,
        availableWeekdays: true,
        availableStartMinute: true,
        availableEndMinuteExclusive: true,
        products: {
          where: { archivedAt: null },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          select: {
            name: true,
            description: true,
            imageUrl: true,
            imageAssetId: true,
            basePrice: true,
            allowNotes: true,
            tags: true,
            servesPeople: true,
            isAvailable: true,
            isFeatured: true,
            sortOrder: true,
            optionGroups: {
              where: { archivedAt: null },
              orderBy: { sortOrder: 'asc' },
              select: sourceGroupSelect,
            },
          },
        },
      },
    });
    if (!source) return actionError(new NotFoundError('Categoria'));
    if (source.products.length > DUPLICATE_CATEGORY_MAX_PRODUCTS) {
      return actionError(
        new ValidationError(
          `Esta categoria tem ${source.products.length} produtos. Para duplicar, ela precisa ter até ${DUPLICATE_CATEGORY_MAX_PRODUCTS}.`,
        ),
      );
    }

    const copy = await getDb().$transaction(
      async (tx) => {
        const name = `${source.name} (cópia)`.slice(0, 120);
        const created = await tx.category.create({
          data: {
            tenantId: session.tenantId,
            storeId: store.id,
            name,
            description: source.description,
            imageAssetId: source.imageAssetId,
            availableWeekdays: source.availableWeekdays,
            availableStartMinute: source.availableStartMinute,
            availableEndMinuteExclusive: source.availableEndMinuteExclusive,
            isActive: false,
            sortOrder: await nextSortOrder(tx, 'category', {
              tenantId: session.tenantId,
              storeId: store.id,
            }),
          },
          select: { id: true },
        });
        for (const product of source.products) {
          const createdProduct = await tx.product.create({
            data: {
              tenantId: session.tenantId,
              storeId: store.id,
              categoryId: created.id,
              name: product.name,
              description: product.description,
              imageUrl: product.imageUrl,
              imageAssetId: product.imageAssetId,
              basePrice: product.basePrice,
              allowNotes: product.allowNotes,
              tags: product.tags,
              servesPeople: product.servesPeople,
              isAvailable: product.isAvailable,
              isFeatured: false,
              sortOrder: product.sortOrder,
            },
            select: { id: true },
          });
          await copyGroupsIntoProduct(tx, product.optionGroups, createdProduct.id);
        }
        await auditRepo.createAuditLog(
          {
            tenantId: session.tenantId,
            storeId: store.id,
            userId: session.userId,
            action: 'CATEGORY_CREATED',
            entity: 'Category',
            entityId: created.id,
            metadata: { duplicatedFrom: source.id, name, products: source.products.length },
          },
          tx,
        );
        return created;
      },
      { timeout: 60_000 },
    );

    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ id: copy.id, products: source.products.length });
  } catch (error) {
    return actionError(error);
  }
}

const copyGroupsSchema = z.object({
  targetProductId: z.guid(),
  groupIds: z.array(z.guid()).min(1, 'Escolha pelo menos um grupo.').max(20),
});

export async function copyOptionGroupsAction(
  targetProductId: string,
  groupIds: string[],
): Promise<ActionResult<{ copied: number; skippedSize: boolean }>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    const parsed = copyGroupsSchema.safeParse({ targetProductId, groupIds });
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Dados inválidos.');

    const target = await productRepo.findProductById(parsed.data.targetProductId, session.tenantId);
    if (!target || target.storeId !== store.id) return actionError(new NotFoundError('Produto'));

    const groups = await getDb().productOptionGroup.findMany({
      where: {
        id: { in: parsed.data.groupIds },
        archivedAt: null,
        product: { tenantId: session.tenantId, storeId: store.id },
      },
      select: sourceGroupSelect,
    });
    if (groups.length === 0) return fail('Nenhum grupo encontrado para copiar.');

    const result = await getDb().$transaction(async (tx) => {
      const outcome = await copyGroupsIntoProduct(tx, groups, target.id);
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'OPTION_GROUP_CREATED',
          entity: 'Product',
          entityId: target.id,
          metadata: { copiedFromGroupIds: groups.map((group) => group.id) },
        },
        tx,
      );
      return outcome;
    });

    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess(result);
  } catch (error) {
    return actionError(error);
  }
}

// =============================================================================
// Preços: edição rápida na lista e reajuste em massa
// =============================================================================

const priceSchema = z.coerce
  .number()
  .min(0, 'Preço não pode ser negativo.')
  .max(999999.99, 'Preço excede o limite máximo.');

export async function updateProductPriceAction(
  productId: string,
  price: number,
  expectedVersion?: number,
): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    const parsed = priceSchema.safeParse(price);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Preço inválido.');
    const product = await productRepo.findProductById(productId, session.tenantId);
    if (!product || product.storeId !== store.id) return actionError(new NotFoundError('Produto'));
    const after = Math.round(parsed.data * 100);
    if (expectedVersion !== undefined && product.version !== expectedVersion)
      return fail('Preço alterado por outra pessoa. Peça uma nova proposta.');
    if (after === product.basePrice) return actionSuccess();

    await getDb().$transaction(async (tx) => {
      await tx.product.update({
        where: { id: product.id, version: expectedVersion, archivedAt: null },
        data: { basePrice: after, version: { increment: 1 } },
      });
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'PRODUCT_PRICE_CHANGED',
          entity: 'Product',
          entityId: product.id,
          metadata: { basePriceBefore: product.basePrice, basePriceAfter: after, quickEdit: true },
        },
        tx,
      );
    });
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

const bulkAdjustSchema = z.object({
  categoryId: z.guid().nullable(),
  percent: z.coerce
    .number()
    .min(-90, 'O desconto máximo é de 90%.')
    .max(200, 'O aumento máximo é de 200%.')
    .refine((value) => value !== 0, 'Informe um percentual diferente de zero.'),
  rounding: z.enum(['NONE', 'END_90']),
});

export async function bulkAdjustPricesAction(input: {
  categoryId: string | null;
  percent: number;
  rounding: 'NONE' | 'END_90';
}): Promise<ActionResult<{ updated: number }>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    const parsed = bulkAdjustSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Dados inválidos.');

    const products = await getDb().product.findMany({
      where: {
        tenantId: session.tenantId,
        storeId: store.id,
        archivedAt: null,
        basePrice: { gt: 0 },
        ...(parsed.data.categoryId ? { categoryId: parsed.data.categoryId } : {}),
      },
      select: { id: true, basePrice: true },
      take: 1000,
    });
    const changes = products
      .map((product) => ({
        id: product.id,
        before: product.basePrice,
        after: adjustPriceCents(product.basePrice, parsed.data.percent, parsed.data.rounding),
      }))
      .filter((change) => change.after !== change.before);
    if (changes.length === 0) return actionSuccess({ updated: 0 });

    await getDb().$transaction(
      async (tx) => {
        for (const change of changes) {
          await tx.product.update({
            where: { id: change.id },
            data: { basePrice: change.after, version: { increment: 1 } },
          });
        }
        await auditRepo.createAuditLog(
          {
            tenantId: session.tenantId,
            storeId: store.id,
            userId: session.userId,
            action: 'PRODUCT_PRICE_CHANGED',
            entity: 'Catalog',
            entityId: store.id,
            metadata: {
              bulk: true,
              percent: parsed.data.percent,
              rounding: parsed.data.rounding,
              categoryId: parsed.data.categoryId,
              changes: changes.slice(0, 500),
            },
          },
          tx,
        );
      },
      { timeout: 30_000 },
    );
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ updated: changes.length });
  } catch (error) {
    return actionError(error);
  }
}

// =============================================================================
// Disponibilidade: adicional (um ou em todos os produtos) e produtos da categoria
// =============================================================================

export async function setOptionAvailabilityAction(
  optionId: string,
  isAvailable: boolean,
): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(
      Permission.MANAGE_PRODUCT_AVAILABILITY,
    );
    const option = await getDb().productOption.findFirst({
      where: {
        id: optionId,
        archivedAt: null,
        group: { product: { tenantId: session.tenantId, storeId: store.id } },
      },
      select: { id: true, isAvailable: true },
    });
    if (!option) return actionError(new NotFoundError('Opção'));
    if (option.isAvailable === isAvailable) return actionSuccess();

    await getDb().$transaction(async (tx) => {
      await tx.productOption.update({
        where: { id: option.id },
        data: { isAvailable: Boolean(isAvailable), version: { increment: 1 } },
      });
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'OPTION_UPDATED',
          entity: 'ProductOption',
          entityId: option.id,
          metadata: { changedFields: ['isAvailable'], isAvailable: Boolean(isAvailable) },
        },
        tx,
      );
    });
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

export interface StoreOptionSummary {
  name: string;
  total: number;
  unavailable: number;
}

/** Adicionais da loja agrupados pelo nome (ex.: "Bacon" em 8 lanches). */
export async function listStoreOptionsByNameAction(): Promise<StoreOptionSummary[]> {
  const { session, store } = await requireActiveStoreContext(
    Permission.MANAGE_PRODUCT_AVAILABILITY,
  );
  const options = await getDb().productOption.findMany({
    where: {
      archivedAt: null,
      group: {
        archivedAt: null,
        kind: 'STANDARD',
        product: { tenantId: session.tenantId, storeId: store.id, archivedAt: null },
      },
    },
    select: { name: true, isAvailable: true },
    take: 5000,
  });
  const byName = new Map<string, StoreOptionSummary>();
  for (const option of options) {
    const key = option.name.trim().toLocaleLowerCase('pt-BR');
    const current = byName.get(key) ?? { name: option.name.trim(), total: 0, unavailable: 0 };
    current.total += 1;
    if (!option.isAvailable) current.unavailable += 1;
    byName.set(key, current);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function setOptionAvailabilityByNameAction(
  name: string,
  isAvailable: boolean,
): Promise<ActionResult<{ updated: number }>> {
  try {
    const { session, store } = await requireActiveStoreContext(
      Permission.MANAGE_PRODUCT_AVAILABILITY,
    );
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 120) return fail('Nome do adicional inválido.');

    const updated = await getDb().$transaction(async (tx) => {
      const result = await tx.productOption.updateMany({
        where: {
          archivedAt: null,
          name: { equals: trimmed, mode: 'insensitive' },
          isAvailable: !isAvailable,
          group: {
            archivedAt: null,
            kind: 'STANDARD',
            product: { tenantId: session.tenantId, storeId: store.id, archivedAt: null },
          },
        },
        data: { isAvailable: Boolean(isAvailable), version: { increment: 1 } },
      });
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'OPTION_UPDATED',
          entity: 'ProductOption',
          entityId: null,
          metadata: { byName: trimmed, isAvailable: Boolean(isAvailable), count: result.count },
        },
        tx,
      );
      return result.count;
    });
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ updated });
  } catch (error) {
    return actionError(error);
  }
}

export async function setCategoryProductsVisibilityAction(
  categoryId: string,
  isAvailable: boolean,
): Promise<ActionResult<{ updated: number }>> {
  try {
    const { session, store } = await requireActiveStoreContext(
      Permission.MANAGE_PRODUCT_AVAILABILITY,
    );
    const category = await categoryRepo.findCategoryById(categoryId, session.tenantId);
    if (!category || category.storeId !== store.id) {
      return actionError(new NotFoundError('Categoria'));
    }
    const updated = await getDb().$transaction(async (tx) => {
      const result = await tx.product.updateMany({
        where: {
          tenantId: session.tenantId,
          storeId: store.id,
          categoryId,
          archivedAt: null,
          isAvailable: !isAvailable,
        },
        data: { isAvailable: Boolean(isAvailable), version: { increment: 1 } },
      });
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'PRODUCT_AVAILABILITY_CHANGED',
          entity: 'Category',
          entityId: categoryId,
          metadata: { isAvailable: Boolean(isAvailable), count: result.count },
        },
        tx,
      );
      return result.count;
    });
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ updated });
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Marca todos os produtos da categoria como esgotados (ou volta a vender).
 * Diferente de ocultar: o cliente continua vendo os itens, com o aviso de esgotado.
 */
export async function setCategoryProductsSoldOutAction(
  categoryId: string,
  isSoldOut: boolean,
): Promise<ActionResult<{ updated: number }>> {
  try {
    const { session, store } = await requireActiveStoreContext(
      Permission.MANAGE_PRODUCT_AVAILABILITY,
    );
    const category = await categoryRepo.findCategoryById(categoryId, session.tenantId);
    if (!category || category.storeId !== store.id || category.archivedAt) {
      return actionError(new NotFoundError('Categoria'));
    }
    const updated = await getDb().$transaction(async (tx) => {
      const result = await tx.product.updateMany({
        where: {
          tenantId: session.tenantId,
          storeId: store.id,
          categoryId,
          archivedAt: null,
          isSoldOut: !isSoldOut,
        },
        data: { isSoldOut: Boolean(isSoldOut), version: { increment: 1 } },
      });
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'PRODUCT_AVAILABILITY_CHANGED',
          entity: 'Category',
          entityId: categoryId,
          metadata: { isSoldOut: Boolean(isSoldOut), count: result.count },
        },
        tx,
      );
      return result.count;
    });
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ updated });
  } catch (error) {
    return actionError(error);
  }
}

// =============================================================================
// Modelos por segmento e importação por planilha
// =============================================================================

async function findOrCreateCategory(
  tx: Tx,
  scope: { tenantId: string; storeId: string },
  name: string,
  cache: Map<string, string>,
) {
  const key = name.trim().toLocaleLowerCase('pt-BR');
  const cached = cache.get(key);
  if (cached) return { id: cached, created: false };
  const existing = await tx.category.findFirst({
    where: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      archivedAt: null,
      name: { equals: name.trim(), mode: 'insensitive' },
    },
    select: { id: true },
  });
  if (existing) {
    cache.set(key, existing.id);
    return { id: existing.id, created: false };
  }
  const created = await tx.category.create({
    data: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      name: name.trim(),
      sortOrder: await nextSortOrder(tx, 'category', scope),
    },
    select: { id: true },
  });
  cache.set(key, created.id);
  return { id: created.id, created: true };
}

async function createTemplateGroups(tx: Tx, productId: string, groups: CatalogTemplateGroup[]) {
  const sizeIdByName = new Map<string, string>();
  let sortOrder = 0;
  for (const group of [...groups].sort((a, b) => (a.kind === 'SIZE' ? -1 : b.kind ? 1 : 0))) {
    sortOrder += 1000;
    const created = await tx.productOptionGroup.create({
      data: {
        productId,
        title: group.title,
        description: group.description ?? null,
        isRequired: group.isRequired,
        isMultiple: group.isMultiple,
        minSelections: group.minSelections,
        maxSelections: group.maxSelections,
        pricingMode: group.pricingMode ?? 'SUM',
        kind: group.kind ?? 'STANDARD',
        sortOrder,
      },
      select: { id: true },
    });
    for (const [index, option] of group.options.entries()) {
      const newOption = await tx.productOption.create({
        data: {
          groupId: created.id,
          name: option.name,
          price: option.price,
          description: option.description ?? null,
          maxFlavors: option.maxFlavors ?? null,
          sortOrder: (index + 1) * 1000,
        },
        select: { id: true },
      });
      if (group.kind === 'SIZE') sizeIdByName.set(option.name, newOption.id);
      const sizePrices = Object.entries(option.sizePrices ?? {}).flatMap(([sizeName, price]) => {
        const sizeOptionId = sizeIdByName.get(sizeName);
        return sizeOptionId ? [{ optionId: newOption.id, sizeOptionId, price }] : [];
      });
      if (sizePrices.length > 0) await tx.productOptionSizePrice.createMany({ data: sizePrices });
    }
  }
}

export async function applyCatalogTemplateAction(
  templateKey: string,
): Promise<ActionResult<{ products: number }>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    const template = findCatalogTemplate(templateKey);
    if (!template) return fail('Modelo não encontrado.');
    const scope = { tenantId: session.tenantId, storeId: store.id };

    const products = await getDb().$transaction(
      async (tx) => {
        const categoryCache = new Map<string, string>();
        let count = 0;
        for (const category of template.categories) {
          const { id: categoryId } = await findOrCreateCategory(
            tx,
            scope,
            category.name,
            categoryCache,
          );
          for (const product of category.products) {
            const created = await tx.product.create({
              data: {
                ...scope,
                categoryId,
                name: product.name,
                description: product.description,
                basePrice: product.price,
                isAvailable: false,
                sortOrder: await nextSortOrder(tx, 'product', {
                  tenantId: session.tenantId,
                  categoryId,
                }),
              },
              select: { id: true },
            });
            if (product.groups?.length) await createTemplateGroups(tx, created.id, product.groups);
            count += 1;
          }
        }
        await auditRepo.createAuditLog(
          {
            ...scope,
            userId: session.userId,
            action: 'PRODUCT_CREATED',
            entity: 'Catalog',
            entityId: store.id,
            metadata: { template: template.key, products: count },
          },
          tx,
        );
        return count;
      },
      { timeout: 30_000 },
    );
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ products });
  } catch (error) {
    return actionError(error);
  }
}

/**
 * Cria uma categoria a partir de um modelo, já com os produtos de exemplo dele.
 * Tudo numa transação: se um produto falhar, nem a categoria fica. Os produtos
 * entram ocultos, com preço de referência, para o lojista revisar antes de mostrar.
 */
export async function createCategoryFromPresetAction(
  formData: FormData,
): Promise<ActionResult<{ id: string; products: number }>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    const preset = findCategoryPreset(String(formData.get('presetKey') ?? ''));
    if (!preset) return fail('Modelo de categoria não encontrado.');
    const includeSamples = formData.get('includeSamples') === 'true';

    const parsed = createCategorySchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return fail(parsed.error.issues.map((i) => i.message).join('; '));
    const scope = { tenantId: session.tenantId, storeId: store.id };
    const samples = includeSamples ? preset.products : [];

    const created = await getDb().$transaction(
      async (tx) => {
        const category = await tx.category.create({
          data: {
            ...scope,
            name: parsed.data.name,
            description: parsed.data.description,
            isActive: parsed.data.isActive,
            availableWeekdays: parsed.data.availableWeekdays as DayOfWeek[],
            availableStartMinute: parsed.data.availableStartMinute,
            availableEndMinuteExclusive: parsed.data.availableEndMinuteExclusive,
            sortOrder: await nextSortOrder(tx, 'category', scope),
          },
          select: { id: true, name: true, isActive: true },
        });
        for (const [index, product] of samples.entries()) {
          const createdProduct = await tx.product.create({
            data: {
              ...scope,
              categoryId: category.id,
              name: product.name,
              description: product.description,
              basePrice: product.price,
              isAvailable: false,
              sortOrder: (index + 1) * 1000,
            },
            select: { id: true },
          });
          if (product.groups?.length) {
            await createTemplateGroups(tx, createdProduct.id, product.groups);
          }
        }
        await auditRepo.createAuditLog(
          {
            ...scope,
            userId: session.userId,
            action: 'CATEGORY_CREATED',
            entity: 'Category',
            entityId: category.id,
            metadata: {
              name: category.name,
              isActive: category.isActive,
              preset: preset.key,
              sampleProducts: samples.length,
            },
          },
          tx,
        );
        return category;
      },
      { timeout: 30_000 },
    );

    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ id: created.id, products: samples.length });
  } catch (error) {
    return actionError(error);
  }
}

const importRowsSchema = z
  .array(
    z.object({
      category: z.string().trim().min(2).max(80),
      name: z.string().trim().min(2).max(120),
      description: z.string().trim().max(500),
      priceCents: z.number().int().min(0).max(99_999_999),
    }),
  )
  .min(1, 'A planilha não tem produtos válidos.')
  .max(CATALOG_IMPORT_MAX_ROWS);

export async function importCatalogAction(
  rows: { category: string; name: string; description: string; priceCents: number }[],
  options: { visible: boolean; storeId?: string },
): Promise<ActionResult<{ created: number; skipped: number; categories: number }>> {
  try {
    const { session, store } = await requireActiveStoreContext(
      Permission.MANAGE_CATALOG,
      options.storeId,
    );
    const parsed = importRowsSchema.safeParse(rows);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Planilha inválida.');
    const scope = { tenantId: session.tenantId, storeId: store.id };

    const result = await getDb().$transaction(
      async (tx) => {
        const categoryCache = new Map<string, string>();
        let created = 0;
        let skipped = 0;
        let categories = 0;
        for (const row of parsed.data) {
          const category = await findOrCreateCategory(tx, scope, row.category, categoryCache);
          if (category.created) categories += 1;
          // Produto com o mesmo nome na mesma categoria não é duplicado.
          const exists = await tx.product.findFirst({
            where: {
              ...scope,
              categoryId: category.id,
              archivedAt: null,
              name: { equals: row.name, mode: 'insensitive' },
            },
            select: { id: true },
          });
          if (exists) {
            skipped += 1;
            continue;
          }
          await tx.product.create({
            data: {
              ...scope,
              categoryId: category.id,
              name: row.name,
              description: row.description || null,
              basePrice: row.priceCents,
              isAvailable: Boolean(options.visible),
              sortOrder: await nextSortOrder(tx, 'product', {
                tenantId: session.tenantId,
                categoryId: category.id,
              }),
            },
          });
          created += 1;
        }
        await auditRepo.createAuditLog(
          {
            ...scope,
            userId: session.userId,
            action: 'PRODUCT_CREATED',
            entity: 'Catalog',
            entityId: store.id,
            metadata: { import: true, created, skipped, categories },
          },
          tx,
        );
        return { created, skipped, categories };
      },
      { timeout: 60_000 },
    );
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess(result);
  } catch (error) {
    return actionError(error);
  }
}

// =============================================================================
// Foto da categoria
// =============================================================================

export async function removeCategoryImageAction(categoryId: string): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    const category = await categoryRepo.findCategoryById(categoryId, session.tenantId);
    if (!category || category.storeId !== store.id) {
      return actionError(new NotFoundError('Categoria'));
    }
    if (!category.imageAssetId) return actionSuccess();
    await getDb().$transaction(async (tx) => {
      await tx.category.update({
        where: { id: category.id },
        data: { imageAssetId: null, version: { increment: 1 } },
      });
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATEGORY_UPDATED',
          entity: 'Category',
          entityId: category.id,
          metadata: { changedFields: ['imageAssetId'], removedAssetId: category.imageAssetId },
        },
        tx,
      );
    });
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

export async function setAiCategoryVisibilityAction(
  id: string,
  isActive: boolean,
  version: number,
): Promise<ActionResult> {
  try {
    const { store, session } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    if (!Number.isInteger(version) || typeof isActive !== 'boolean' || typeof id !== 'string')
      return fail('Proposta inválida.');
    const scope = { tenantId: session.tenantId, storeId: store.id };
    const changed = await getDb().$transaction(async (tx) => {
      const result = await tx.category.updateMany({
        where: { ...scope, id, version, archivedAt: null },
        data: { isActive, version: { increment: 1 } },
      });
      if (!result.count) return false;
      await auditRepo.createAuditLog(
        {
          ...scope,
          userId: session.userId,
          action: 'CATEGORY_UPDATED',
          entity: 'Category',
          entityId: id,
          metadata: { isActive, assistant: true },
        },
        tx,
      );
      return true;
    });
    if (!changed) return fail('Categoria alterada. Peça uma nova proposta.');
    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}
