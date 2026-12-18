'use server';

import { updateTag } from 'next/cache';
import type { DayOfWeek, Prisma } from '@prisma/client';
import { Permission } from '@/server/permissions';
import { CACHE_TAGS } from '@/server/cache';
import {
  actionSuccess,
  actionError,
  NotFoundError,
  ConcurrencyError,
  ValidationError,
  type ActionResult,
} from '@/server/errors';
import { catalogValidationError } from '@/features/catalog/catalog-validation';
import {
  createCategorySchema,
  createProductSchema,
  createOptionGroupSchema,
  createOptionSchema,
  productAvailabilitySchema,
  catalogMoveDirectionSchema,
  catalogOrderedIdsSchema,
  updateProductSchema,
  updateOptionGroupSchema,
  updateOptionSchema,
} from '@/schemas/catalog';
import * as categoryRepo from '@/server/repositories/category.repository';
import * as productRepo from '@/server/repositories/product.repository';
import * as optionGroupRepo from '@/server/repositories/option-group.repository';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import * as archivedRepo from '@/server/repositories/archived-catalog.repository';
import { getDb } from '@/server/database/client';
import { requireActiveStoreContext } from '@/server/services/store-context.service';
import { releaseOptionImageIfUnused } from '@/server/services/store-asset.service';

type MoveDirection = 'up' | 'down';

function normalizeOptionGroupFormData(raw: Record<string, FormDataEntryValue>) {
  // Tamanho: o cliente sempre escolhe exatamente um.
  if (raw.kind === 'SIZE') {
    raw.isRequired = 'true';
    raw.isMultiple = 'false';
    raw.pricingMode = 'SUM';
  }
  const isRequired = raw.isRequired === 'true';
  const isMultiple = raw.isMultiple === 'true';
  if (!isMultiple) {
    raw.minSelections = isRequired ? '1' : '0';
    raw.maxSelections = '1';
  } else if (isRequired && Number(raw.minSelections ?? 0) < 1) {
    raw.minSelections = '1';
  } else if (!isRequired) {
    raw.minSelections = '0';
  }
  return raw;
}

function sizePricesInCents(prices: readonly { sizeOptionId: string; price: number }[]) {
  return prices.map((entry) => ({
    sizeOptionId: entry.sizeOptionId,
    price: Math.round(entry.price * 100),
  }));
}

// =============================================================================
// Category Actions
// =============================================================================

export async function listCategoriesAction() {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_CATALOG);
  return categoryRepo.listCategories(session.tenantId, store.id);
}

export async function getCategoryAction(id: string) {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_CATALOG);
  const category = await categoryRepo.findCategoryById(id, session.tenantId);
  return category?.storeId === store.id ? category : null;
}

export async function createCategoryAction(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);

    const raw = Object.fromEntries(formData);
    const parsed = createCategorySchema.safeParse(raw);
    if (!parsed.success) {
      return actionError(new ValidationError(parsed.error.issues.map((i) => i.message).join('; ')));
    }

    const category = await getDb().$transaction(async (tx) => {
      const cat = await categoryRepo.createCategory(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          name: parsed.data.name,
          description: parsed.data.description,
          isActive: parsed.data.isActive,
          availableWeekdays: parsed.data.availableWeekdays as DayOfWeek[],
          availableStartMinute: parsed.data.availableStartMinute,
          availableEndMinuteExclusive: parsed.data.availableEndMinuteExclusive,
        },
        tx,
      );

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATEGORY_CREATED',
          entity: 'Category',
          entityId: cat.id,
          metadata: { name: cat.name, isActive: cat.isActive },
        },
        tx,
      );

      return cat;
    });

    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ id: category.id });
  } catch (error) {
    return actionError(error);
  }
}

export async function updateCategoryAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);

    const raw = Object.fromEntries(formData);
    const parsed = createCategorySchema.safeParse(raw);
    if (!parsed.success) {
      return actionError(new ValidationError(parsed.error.issues.map((i) => i.message).join('; ')));
    }

    const category = await categoryRepo.findCategoryById(id, session.tenantId);
    if (!category || category.storeId !== store.id)
      return actionError(new NotFoundError('Categoria'));

    // Concorrência otimista — o form passa a versão atual
    const expectedVersion = Number(raw.version ?? -1);
    const useVersion = expectedVersion >= 0;

    await getDb().$transaction(async (tx) => {
      if (useVersion) {
        const updated = await categoryRepo.updateCategoryWithVersion(
          id,
          session.tenantId,
          expectedVersion,
          {
            name: parsed.data.name,
            description: parsed.data.description,
            isActive: parsed.data.isActive,
            availableWeekdays: parsed.data.availableWeekdays as DayOfWeek[],
            availableStartMinute: parsed.data.availableStartMinute,
            availableEndMinuteExclusive: parsed.data.availableEndMinuteExclusive,
          },
          tx,
        );
        if (updated === 0) throw new ConcurrencyError('Categoria');
      } else {
        await categoryRepo.updateCategory(
          id,
          session.tenantId,
          {
            name: parsed.data.name,
            description: parsed.data.description,
            isActive: parsed.data.isActive,
            availableWeekdays: parsed.data.availableWeekdays as DayOfWeek[],
            availableStartMinute: parsed.data.availableStartMinute,
            availableEndMinuteExclusive: parsed.data.availableEndMinuteExclusive,
          },
          tx,
        );
      }

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATEGORY_UPDATED',
          entity: 'Category',
          entityId: id,
          metadata: {
            changedFields: Object.keys(parsed.data),
            isActiveBefore: category.isActive,
            isActiveAfter: parsed.data.isActive,
          },
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(category.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

/** Mostra ou oculta a categoria no cardápio sem abrir a edição. */
export async function setCategoryActiveAction(
  id: string,
  isActive: boolean,
): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);
    const category = await categoryRepo.findCategoryById(id, session.tenantId);
    if (!category || category.storeId !== store.id || category.archivedAt)
      return actionError(new NotFoundError('Categoria'));
    if (category.isActive === isActive) return actionSuccess();

    await getDb().$transaction(async (tx) => {
      await categoryRepo.updateCategory(id, session.tenantId, { isActive }, tx);
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATEGORY_UPDATED',
          entity: 'Category',
          entityId: id,
          metadata: {
            changedFields: ['isActive'],
            isActiveBefore: category.isActive,
            isActiveAfter: isActive,
          },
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

export async function archiveCategoryAction(
  id: string,
  archiveReason?: string,
): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.ARCHIVE_CATALOG_ITEMS);
    const category = await categoryRepo.findCategoryById(id, session.tenantId);
    if (!category || category.storeId !== store.id)
      return actionError(new NotFoundError('Categoria'));

    if (category.archivedAt) {
      return actionError(new ValidationError('Categoria já está arquivada.'));
    }

    await getDb().$transaction(async (tx) => {
      await categoryRepo.archiveCategory(id, session.tenantId, session.userId, archiveReason, tx);

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATEGORY_ARCHIVED',
          entity: 'Category',
          entityId: id,
          metadata: { reason: archiveReason ?? null },
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(category.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

export async function restoreCategoryAction(id: string): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.ARCHIVE_CATALOG_ITEMS);
    const category = await categoryRepo.findCategoryById(id, session.tenantId);
    if (!category || category.storeId !== store.id)
      return actionError(new NotFoundError('Categoria'));

    await getDb().$transaction(async (tx) => {
      await categoryRepo.restoreCategory(id, session.tenantId, store.id, tx);

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATEGORY_RESTORED',
          entity: 'Category',
          entityId: id,
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(category.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

/** @deprecated Use archiveCategoryAction */
export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  return archiveCategoryAction(id, 'Excluído pelo usuário (legado)');
}

export async function moveCategoryAction(
  id: string,
  direction: MoveDirection,
): Promise<ActionResult> {
  try {
    const parsedDirection = catalogMoveDirectionSchema.safeParse(direction);
    if (!parsedDirection.success)
      return actionError(new ValidationError('Direção de ordenação inválida.'));
    const { session, store } = await requireActiveStoreContext(Permission.REORDER_CATALOG);
    const category = await categoryRepo.findCategoryById(id, session.tenantId);
    if (!category || category.storeId !== store.id)
      return actionError(new NotFoundError('Categoria'));

    const categories = await getDb().category.findMany({
      where: { tenantId: session.tenantId, storeId: store.id, archivedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true },
    });

    const index = categories.findIndex((item) => item.id === id);
    const targetIndex = parsedDirection.data === 'up' ? index - 1 : index + 1;
    if (index < 0 || targetIndex < 0 || targetIndex >= categories.length) return actionSuccess();

    const reordered = [...categories];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];

    await getDb().$transaction(async (tx) => {
      await Promise.all(
        reordered.map((item, sortOrder) =>
          tx.category.update({
            where: { id: item.id },
            data: { sortOrder: (sortOrder + 1) * 1000 },
          }),
        ),
      );
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATALOG_REORDERED',
          entity: 'Category',
          entityId: id,
          metadata: { direction: parsedDirection.data, fromIndex: index, toIndex: targetIndex },
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(category.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

// =============================================================================
// Product Actions
// =============================================================================

export async function listProductsAction() {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_CATALOG);
  return productRepo.listProducts(session.tenantId, store.id);
}

export async function getProductAction(id: string) {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_CATALOG);
  const product = await productRepo.findProductById(id, session.tenantId);
  return product?.storeId === store.id ? product : null;
}

export async function createProductAction(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);

    const raw = Object.fromEntries(formData);
    const parsed = createProductSchema.safeParse(raw);
    if (!parsed.success) {
      return actionError(catalogValidationError(parsed.error));
    }

    // Verificar que a categoria pertence à mesma loja
    const category = await categoryRepo.findCategoryById(parsed.data.categoryId, session.tenantId);
    if (!category || category.storeId !== store.id) {
      return actionError(new NotFoundError('Categoria'));
    }

    const product = await getDb().$transaction(async (tx) => {
      const prod = await productRepo.createProduct(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          categoryId: parsed.data.categoryId,
          name: parsed.data.name,
          description: parsed.data.description,
          basePrice: Math.round(parsed.data.basePrice * 100),
          isAvailable: parsed.data.isAvailable,
          isFeatured: parsed.data.isFeatured,
          allowNotes: parsed.data.allowNotes,
          tags: parsed.data.tags,
          servesPeople: parsed.data.servesPeople,
        },
        tx,
      );

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'PRODUCT_CREATED',
          entity: 'Product',
          entityId: prod.id,
          metadata: {
            name: prod.name,
            basePrice: prod.basePrice,
            categoryId: prod.categoryId,
          },
        },
        tx,
      );

      return prod;
    });

    updateTag(CACHE_TAGS.catalog(store.id));
    return actionSuccess({ id: product.id });
  } catch (error) {
    return actionError(error);
  }
}

export async function updateProductAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);

    const raw = Object.fromEntries(formData);
    const parsed = updateProductSchema.safeParse(raw);
    if (!parsed.success) {
      return actionError(catalogValidationError(parsed.error));
    }

    const product = await productRepo.findProductById(id, session.tenantId);
    if (!product || product.storeId !== store.id) return actionError(new NotFoundError('Produto'));

    // Verificar que a nova categoria pertence à mesma loja
    const category = await categoryRepo.findCategoryById(parsed.data.categoryId, session.tenantId);
    if (!category || category.storeId !== store.id) {
      return actionError(new NotFoundError('Categoria'));
    }

    const basePriceBefore = product.basePrice;
    const basePriceAfter = Math.round(parsed.data.basePrice * 100);
    const expectedVersion = Number(raw.version ?? -1);
    const useVersion = expectedVersion >= 0;

    await getDb().$transaction(async (tx) => {
      if (useVersion) {
        const updated = await productRepo.updateProductWithVersion(
          id,
          session.tenantId,
          expectedVersion,
          {
            categoryId: parsed.data.categoryId,
            name: parsed.data.name,
            description: parsed.data.description,
            basePrice: basePriceAfter,
            isAvailable: parsed.data.isAvailable,
            isFeatured: parsed.data.isFeatured,
            allowNotes: parsed.data.allowNotes,
            tags: parsed.data.tags,
            servesPeople: parsed.data.servesPeople,
          },
          tx,
        );
        if (updated === 0) throw new ConcurrencyError('Produto');
      } else {
        await productRepo.updateProduct(
          id,
          session.tenantId,
          {
            categoryId: parsed.data.categoryId,
            name: parsed.data.name,
            description: parsed.data.description,
            basePrice: basePriceAfter,
            isAvailable: parsed.data.isAvailable,
            isFeatured: parsed.data.isFeatured,
            allowNotes: parsed.data.allowNotes,
            tags: parsed.data.tags,
            servesPeople: parsed.data.servesPeople,
          },
          tx,
        );
      }

      const auditMetadata: Prisma.InputJsonValue = {
        changedFields: Object.keys(parsed.data),
      } as Prisma.InputJsonValue;

      if (basePriceBefore !== basePriceAfter) {
        (auditMetadata as Record<string, unknown>).basePriceBefore = basePriceBefore;
        (auditMetadata as Record<string, unknown>).basePriceAfter = basePriceAfter;
      }

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: basePriceBefore !== basePriceAfter ? 'PRODUCT_PRICE_CHANGED' : 'PRODUCT_UPDATED',
          entity: 'Product',
          entityId: id,
          metadata: auditMetadata,
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

/** Atualiza disponibilidade — permitido para ATTENDANT. */
export async function setProductAvailabilityAction(
  id: string,
  data: { isAvailable?: boolean; isSoldOut?: boolean },
  expectedVersion?: number,
): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(
      Permission.MANAGE_PRODUCT_AVAILABILITY,
    );
    const parsed = productAvailabilitySchema.safeParse(data);
    if (!parsed.success) {
      return actionError(
        new ValidationError(parsed.error.issues.map((issue) => issue.message).join('; ')),
      );
    }

    const product = await productRepo.findProductById(id, session.tenantId);
    if (!product || product.storeId !== store.id) return actionError(new NotFoundError('Produto'));

    await getDb().$transaction(async (tx) => {
      if (expectedVersion === undefined)
        await productRepo.setProductAvailability(id, session.tenantId, parsed.data, tx);
      else {
        const changed = await tx.product.updateMany({
          where: {
            id,
            storeId: store.id,
            tenantId: session.tenantId,
            archivedAt: null,
            version: expectedVersion,
          },
          data: { ...parsed.data, version: { increment: 1 } },
        });
        if (!changed.count) throw new ValidationError('Produto alterado. Peça uma nova proposta.');
      }

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'PRODUCT_AVAILABILITY_CHANGED',
          entity: 'Product',
          entityId: id,
          metadata: {
            isAvailableBefore: product.isAvailable,
            isAvailableAfter: parsed.data.isAvailable ?? product.isAvailable,
            isSoldOutBefore: product.isSoldOut,
            isSoldOutAfter: parsed.data.isSoldOut ?? product.isSoldOut,
          },
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

export async function archiveProductAction(
  id: string,
  archiveReason?: string,
): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.ARCHIVE_CATALOG_ITEMS);
    const product = await productRepo.findProductById(id, session.tenantId);
    if (!product || product.storeId !== store.id) return actionError(new NotFoundError('Produto'));

    if (product.archivedAt) {
      return actionError(new ValidationError('Produto já está arquivado.'));
    }

    await getDb().$transaction(async (tx) => {
      await productRepo.archiveProduct(id, session.tenantId, session.userId, archiveReason, tx);

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'PRODUCT_ARCHIVED',
          entity: 'Product',
          entityId: id,
          metadata: { reason: archiveReason ?? null },
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

export async function restoreProductAction(id: string): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.ARCHIVE_CATALOG_ITEMS);
    const product = await productRepo.findProductById(id, session.tenantId);
    if (!product || product.storeId !== store.id) return actionError(new NotFoundError('Produto'));

    await getDb().$transaction(async (tx) => {
      await productRepo.restoreProduct(id, session.tenantId, product.categoryId, tx);

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'PRODUCT_RESTORED',
          entity: 'Product',
          entityId: id,
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

/** @deprecated Use archiveProductAction */
export async function deleteProductAction(id: string): Promise<ActionResult> {
  return archiveProductAction(id, 'Excluído pelo usuário (legado)');
}

export async function moveProductAction(
  id: string,
  direction: MoveDirection,
): Promise<ActionResult> {
  try {
    const parsedDirection = catalogMoveDirectionSchema.safeParse(direction);
    if (!parsedDirection.success)
      return actionError(new ValidationError('Direção de ordenação inválida.'));
    const { session, store } = await requireActiveStoreContext(Permission.REORDER_CATALOG);
    const product = await productRepo.findProductById(id, session.tenantId);
    if (!product || product.storeId !== store.id) return actionError(new NotFoundError('Produto'));

    const products = await getDb().product.findMany({
      where: { tenantId: session.tenantId, categoryId: product.categoryId, archivedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true },
    });

    const index = products.findIndex((item) => item.id === id);
    const targetIndex = parsedDirection.data === 'up' ? index - 1 : index + 1;
    if (index < 0 || targetIndex < 0 || targetIndex >= products.length) return actionSuccess();

    const reordered = [...products];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];

    await getDb().$transaction(async (tx) => {
      await Promise.all(
        reordered.map((item, sortOrder) =>
          tx.product.update({
            where: { id: item.id },
            data: { sortOrder: (sortOrder + 1) * 1000 },
          }),
        ),
      );
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATALOG_REORDERED',
          entity: 'Product',
          entityId: id,
          metadata: { direction: parsedDirection.data, fromIndex: index, toIndex: targetIndex },
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

// =============================================================================
// Option Group & Option Actions
// =============================================================================

export async function createOptionGroupAction(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);

    const raw = normalizeOptionGroupFormData(Object.fromEntries(formData));

    const parsed = createOptionGroupSchema.safeParse(raw);
    if (!parsed.success) {
      return actionError(new ValidationError(parsed.error.issues.map((i) => i.message).join('; ')));
    }
    if (parsed.data.minSelections > parsed.data.maxSelections) {
      return actionError(
        new ValidationError('O mínimo de escolhas não pode ser maior que o máximo.'),
      );
    }

    const product = await productRepo.findProductById(parsed.data.productId, session.tenantId);
    if (!product || product.storeId !== store.id) return actionError(new NotFoundError('Produto'));
    if (parsed.data.kind === 'SIZE' && product.optionGroups.some((g) => g.kind === 'SIZE')) {
      return actionError(new ValidationError('Este produto já tem um grupo de tamanhos.'));
    }

    const group = await getDb().$transaction(async (tx) => {
      const g = await optionGroupRepo.createOptionGroup(
        {
          productId: parsed.data.productId,
          title: parsed.data.title,
          description: parsed.data.description,
          isRequired: parsed.data.isRequired,
          isMultiple: parsed.data.isMultiple,
          minSelections: parsed.data.minSelections,
          maxSelections: parsed.data.maxSelections,
          pricingMode: parsed.data.pricingMode,
          kind: parsed.data.kind,
          isActive: parsed.data.isActive,
        },
        tx,
      );

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'OPTION_GROUP_CREATED',
          entity: 'ProductOptionGroup',
          entityId: g.id,
          metadata: { title: g.title, productId: g.productId },
        },
        tx,
      );

      return g;
    });

    updateTag(CACHE_TAGS.catalog(product.storeId));
    return actionSuccess({ id: group.id });
  } catch (error) {
    return actionError(error);
  }
}

export async function updateOptionGroupAction(
  id: string,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);

    const raw = normalizeOptionGroupFormData(Object.fromEntries(formData));

    const parsed = updateOptionGroupSchema.safeParse(raw);
    if (!parsed.success) {
      return actionError(new ValidationError(parsed.error.issues.map((i) => i.message).join('; ')));
    }
    if (parsed.data.minSelections > parsed.data.maxSelections) {
      return actionError(
        new ValidationError('O mínimo de escolhas não pode ser maior que o máximo.'),
      );
    }

    const group = await optionGroupRepo.findOptionGroupById(id);
    if (
      !group ||
      group.product.tenantId !== session.tenantId ||
      group.product.storeId !== store.id
    ) {
      return actionError(new NotFoundError('Grupo de opções'));
    }
    if (parsed.data.kind === 'SIZE' && group.kind !== 'SIZE') {
      const otherSizeGroup = await getDb().productOptionGroup.count({
        where: { productId: group.productId, kind: 'SIZE', archivedAt: null, NOT: { id } },
      });
      if (otherSizeGroup > 0) {
        return actionError(new ValidationError('Este produto já tem um grupo de tamanhos.'));
      }
    }

    await getDb().$transaction(async (tx) => {
      await optionGroupRepo.updateOptionGroup(id, parsed.data, tx);
      // Deixou de ser tamanho: os preços de sabores por este tamanho saem.
      if (group.kind === 'SIZE' && parsed.data.kind !== 'SIZE') {
        await tx.productOptionSizePrice.deleteMany({
          where: { sizeOptionId: { in: group.options.map((option) => option.id) } },
        });
        await tx.productOption.updateMany({ where: { groupId: id }, data: { maxFlavors: null } });
      }

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'OPTION_GROUP_UPDATED',
          entity: 'ProductOptionGroup',
          entityId: id,
          metadata: { changedFields: Object.keys(parsed.data) },
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(group.product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

export async function archiveOptionGroupAction(id: string): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.ARCHIVE_CATALOG_ITEMS);
    const group = await optionGroupRepo.findOptionGroupById(id);
    if (
      !group ||
      group.product.tenantId !== session.tenantId ||
      group.product.storeId !== store.id
    ) {
      return actionError(new NotFoundError('Grupo de opções'));
    }

    await getDb().$transaction(async (tx) => {
      await optionGroupRepo.archiveOptionGroup(id, session.userId, tx);

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'OPTION_GROUP_ARCHIVED',
          entity: 'ProductOptionGroup',
          entityId: id,
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(group.product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

/** @deprecated Use archiveOptionGroupAction */
export async function deleteOptionGroupAction(id: string): Promise<ActionResult> {
  return archiveOptionGroupAction(id);
}

export async function moveOptionGroupAction(
  id: string,
  direction: MoveDirection,
): Promise<ActionResult> {
  try {
    const parsedDirection = catalogMoveDirectionSchema.safeParse(direction);
    if (!parsedDirection.success)
      return actionError(new ValidationError('Direção de ordenação inválida.'));
    const { session, store } = await requireActiveStoreContext(Permission.REORDER_CATALOG);
    const group = await optionGroupRepo.findOptionGroupById(id);
    if (!group || group.product.tenantId !== session.tenantId || group.product.storeId !== store.id)
      return actionError(new NotFoundError('Grupo de opções'));

    const groups = await getDb().productOptionGroup.findMany({
      where: { productId: group.productId, archivedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true },
    });

    const index = groups.findIndex((item) => item.id === id);
    const targetIndex = parsedDirection.data === 'up' ? index - 1 : index + 1;
    if (index < 0 || targetIndex < 0 || targetIndex >= groups.length) return actionSuccess();

    const reordered = [...groups];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];

    await getDb().$transaction(async (tx) => {
      await Promise.all(
        reordered.map((item, sortOrder) =>
          tx.productOptionGroup.update({
            where: { id: item.id },
            data: { sortOrder: (sortOrder + 1) * 1000 },
          }),
        ),
      );
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATALOG_REORDERED',
          entity: 'ProductOptionGroup',
          entityId: id,
          metadata: { direction: parsedDirection.data, fromIndex: index, toIndex: targetIndex },
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(group.product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

export async function createOptionAction(
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);

    const raw = Object.fromEntries(formData);
    const parsed = createOptionSchema.safeParse(raw);
    if (!parsed.success) {
      return actionError(new ValidationError(parsed.error.issues.map((i) => i.message).join('; ')));
    }

    const group = await optionGroupRepo.findOptionGroupById(parsed.data.groupId);
    if (
      !group ||
      group.product.tenantId !== session.tenantId ||
      group.product.storeId !== store.id
    ) {
      return actionError(new NotFoundError('Grupo de opções'));
    }

    const isSize = group.kind === 'SIZE';
    const option = await getDb().$transaction(async (tx) => {
      const opt = await optionGroupRepo.createOption(
        {
          groupId: parsed.data.groupId,
          name: parsed.data.name,
          price: Math.round(parsed.data.price * 100),
          description: parsed.data.description,
          maxFlavors: isSize ? parsed.data.maxFlavors : null,
          isAvailable: parsed.data.isAvailable,
        },
        tx,
      );
      if (!isSize) {
        await optionGroupRepo.replaceOptionSizePrices(
          opt.id,
          group.productId,
          sizePricesInCents(parsed.data.sizePrices),
          tx,
        );
      }

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'OPTION_CREATED',
          entity: 'ProductOption',
          entityId: opt.id,
          metadata: { name: opt.name, price: opt.price, groupId: opt.groupId },
        },
        tx,
      );

      return opt;
    });

    updateTag(CACHE_TAGS.catalog(group.product.storeId));
    return actionSuccess({ id: option.id });
  } catch (error) {
    return actionError(error);
  }
}

export async function updateOptionAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_CATALOG);

    const raw = Object.fromEntries(formData);
    const parsed = updateOptionSchema.safeParse(raw);
    if (!parsed.success) {
      return actionError(new ValidationError(parsed.error.issues.map((i) => i.message).join('; ')));
    }

    const option = await optionGroupRepo.findOptionById(id);
    if (
      !option ||
      option.group.product.tenantId !== session.tenantId ||
      option.group.product.storeId !== store.id
    ) {
      return actionError(new NotFoundError('Opção'));
    }

    const isSize = option.group.kind === 'SIZE';
    await getDb().$transaction(async (tx) => {
      await optionGroupRepo.updateOption(
        id,
        {
          name: parsed.data.name,
          price: Math.round(parsed.data.price * 100),
          description: parsed.data.description,
          maxFlavors: isSize ? parsed.data.maxFlavors : null,
          isAvailable: parsed.data.isAvailable,
        },
        tx,
      );
      if (!isSize) {
        await optionGroupRepo.replaceOptionSizePrices(
          id,
          option.group.productId,
          sizePricesInCents(parsed.data.sizePrices),
          tx,
        );
      }

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'OPTION_UPDATED',
          entity: 'ProductOption',
          entityId: id,
          metadata: { changedFields: Object.keys(parsed.data) },
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(option.group.product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

export async function archiveOptionAction(id: string): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.ARCHIVE_CATALOG_ITEMS);
    const option = await optionGroupRepo.findOptionById(id);
    if (
      !option ||
      option.group.product.tenantId !== session.tenantId ||
      option.group.product.storeId !== store.id
    ) {
      return actionError(new NotFoundError('Opção'));
    }

    await getDb().$transaction(async (tx) => {
      await optionGroupRepo.archiveOption(id, session.userId, tx);

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'OPTION_ARCHIVED',
          entity: 'ProductOption',
          entityId: id,
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(option.group.product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

/** @deprecated Use archiveOptionAction */
export async function deleteOptionAction(id: string): Promise<ActionResult> {
  return archiveOptionAction(id);
}

export async function moveOptionAction(
  id: string,
  direction: MoveDirection,
): Promise<ActionResult> {
  try {
    const parsedDirection = catalogMoveDirectionSchema.safeParse(direction);
    if (!parsedDirection.success)
      return actionError(new ValidationError('Direção de ordenação inválida.'));
    const { session, store } = await requireActiveStoreContext(Permission.REORDER_CATALOG);
    const option = await optionGroupRepo.findOptionById(id);
    if (
      !option ||
      option.group.product.tenantId !== session.tenantId ||
      option.group.product.storeId !== store.id
    )
      return actionError(new NotFoundError('Opção'));

    const options = await getDb().productOption.findMany({
      where: { groupId: option.groupId, archivedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true },
    });

    const index = options.findIndex((item) => item.id === id);
    const targetIndex = parsedDirection.data === 'up' ? index - 1 : index + 1;
    if (index < 0 || targetIndex < 0 || targetIndex >= options.length) return actionSuccess();

    const reordered = [...options];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];

    await getDb().$transaction(async (tx) => {
      await Promise.all(
        reordered.map((item, sortOrder) =>
          tx.productOption.update({
            where: { id: item.id },
            data: { sortOrder: (sortOrder + 1) * 1000 },
          }),
        ),
      );
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATALOG_REORDERED',
          entity: 'ProductOption',
          entityId: id,
          metadata: { direction: parsedDirection.data, fromIndex: index, toIndex: targetIndex },
        },
        tx,
      );
    });

    updateTag(CACHE_TAGS.catalog(option.group.product.storeId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

// =============================================================================
// Archived Catalog Actions (Fase 4)
// =============================================================================

/** Lista categorias e produtos arquivados da loja ativa. */
export async function listArchivedCatalogAction() {
  const { session, store } = await requireActiveStoreContext(Permission.ARCHIVE_CATALOG_ITEMS);
  const [categories, products] = await Promise.all([
    archivedRepo.listArchivedCategories(session.tenantId, store.id),
    archivedRepo.listArchivedProducts(session.tenantId, store.id),
  ]);
  return { categories, products };
}

// =============================================================================
// Batch Reorder Actions (Fase 5)
// =============================================================================

/**
 * Reordena categorias recebendo uma lista de IDs na nova ordem desejada.
 * Valida que todos os IDs pertencem ao tenant+store antes de gravar.
 */
export async function reorderCategoriesAction(orderedIds: string[]): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.REORDER_CATALOG);

    if (orderedIds.length === 0) return actionSuccess();
    const parsedIds = catalogOrderedIdsSchema.safeParse(orderedIds);
    if (!parsedIds.success)
      return actionError(new ValidationError(parsedIds.error.issues[0].message));

    // Verifica propriedade de todos os IDs
    const owned = await getDb().category.findMany({
      where: { id: { in: parsedIds.data }, tenantId: session.tenantId, storeId: store.id },
      select: { id: true },
    });

    if (owned.length !== parsedIds.data.length) {
      return actionError(new NotFoundError('Uma ou mais categorias'));
    }

    await getDb().$transaction(async (tx) => {
      await Promise.all(
        parsedIds.data.map((categoryId, index) =>
          tx.category.update({
            where: { id: categoryId },
            data: { sortOrder: (index + 1) * 1000 },
          }),
        ),
      );
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATALOG_REORDERED',
          entity: 'Category',
          entityId: parsedIds.data[0],
          metadata: { orderedIds: parsedIds.data },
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

/**
 * Reordena produtos dentro de uma categoria.
 * Valida que todos os IDs pertencem ao tenant+store antes de gravar.
 */
export async function reorderProductsAction(orderedIds: string[]): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.REORDER_CATALOG);

    if (orderedIds.length === 0) return actionSuccess();
    const parsedIds = catalogOrderedIdsSchema.safeParse(orderedIds);
    if (!parsedIds.success)
      return actionError(new ValidationError(parsedIds.error.issues[0].message));

    const owned = await getDb().product.findMany({
      where: { id: { in: parsedIds.data }, tenantId: session.tenantId, storeId: store.id },
      select: { id: true, categoryId: true },
    });

    if (
      owned.length !== parsedIds.data.length ||
      new Set(owned.map((product) => product.categoryId)).size !== 1
    ) {
      return actionError(new NotFoundError('Um ou mais produtos'));
    }

    await getDb().$transaction(async (tx) => {
      await Promise.all(
        parsedIds.data.map((productId, index) =>
          tx.product.update({
            where: { id: productId },
            data: { sortOrder: (index + 1) * 1000 },
          }),
        ),
      );
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATALOG_REORDERED',
          entity: 'Product',
          entityId: parsedIds.data[0],
          metadata: { orderedIds: parsedIds.data },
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

/**
 * Reordena grupos de adicionais de um produto.
 */
export async function reorderOptionGroupsAction(
  productId: string,
  orderedIds: string[],
): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.REORDER_CATALOG);

    if (orderedIds.length === 0) return actionSuccess();
    const parsedIds = catalogOrderedIdsSchema.safeParse(orderedIds);
    if (!parsedIds.success)
      return actionError(new ValidationError(parsedIds.error.issues[0].message));

    const product = await productRepo.findProductById(productId, session.tenantId);
    if (!product || product.storeId !== store.id) return actionError(new NotFoundError('Produto'));

    const ownedGroups = await getDb().productOptionGroup.findMany({
      where: { id: { in: parsedIds.data }, productId, archivedAt: null },
      select: { id: true },
    });
    if (ownedGroups.length !== parsedIds.data.length) {
      return actionError(new NotFoundError('Um ou mais grupos de opções'));
    }

    await getDb().$transaction(async (tx) => {
      await Promise.all(
        parsedIds.data.map((groupId, index) =>
          tx.productOptionGroup.update({
            where: { id: groupId },
            data: { sortOrder: (index + 1) * 1000 },
          }),
        ),
      );
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'CATALOG_REORDERED',
          entity: 'ProductOptionGroup',
          entityId: parsedIds.data[0],
          metadata: { productId, orderedIds: parsedIds.data },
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

/** Desassocia a imagem e agenda o asset órfão para coleta segura. */
export async function removeProductImageAction(productId: string): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_PRODUCT_IMAGES);

    const product = await productRepo.findProductById(productId, session.tenantId);
    if (!product || product.storeId !== store.id) return actionError(new NotFoundError('Produto'));
    if (!product.imageAssetId && !product.imageUrl) return actionSuccess();

    await getDb().$transaction(async (tx) => {
      const updated = await tx.product.updateMany({
        where: {
          id: productId,
          tenantId: session.tenantId,
          storeId: store.id,
          imageAssetId: product.imageAssetId,
        },
        data: { imageAssetId: null, imageUrl: null, version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new ConcurrencyError('Imagem do produto');

      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'PRODUCT_UPDATED',
          entity: 'Product',
          entityId: productId,
          metadata: {
            changedFields: ['imageAssetId'],
            assetId: null,
            removedAssetId: product.imageAssetId,
          },
        },
        tx,
      );

      if (product.imageAssetId) {
        const [remainingProductReferences, historicalReferences] = await Promise.all([
          tx.product.count({ where: { imageAssetId: product.imageAssetId } }),
          tx.orderItem.count({ where: { imageAssetId: product.imageAssetId } }),
        ]);
        if (remainingProductReferences === 0 && historicalReferences === 0) {
          await tx.storeAsset.updateMany({
            where: {
              id: product.imageAssetId,
              tenantId: session.tenantId,
              storeId: store.id,
              assetType: 'PRODUCT_IMAGE',
              status: 'ACTIVE',
              deletedAt: null,
            },
            data: { status: 'DELETED', deletedAt: new Date() },
          });
        }
      }
    });

    updateTag(CACHE_TAGS.catalog(product.storeId));
    updateTag(CACHE_TAGS.assets(product.storeId));
    if (product.imageAssetId) updateTag(CACHE_TAGS.asset(product.imageAssetId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}

/** Remove a foto de um sabor. */
export async function removeOptionImageAction(optionId: string): Promise<ActionResult> {
  try {
    const { session, store } = await requireActiveStoreContext(Permission.MANAGE_PRODUCT_IMAGES);
    const option = await optionGroupRepo.findOptionById(optionId);
    if (
      !option ||
      option.group.product.tenantId !== session.tenantId ||
      option.group.product.storeId !== store.id
    ) {
      return actionError(new NotFoundError('Opção'));
    }
    const assetId = option.imageAssetId;
    if (!assetId) return actionSuccess();

    await getDb().$transaction(async (tx) => {
      const updated = await tx.productOption.updateMany({
        where: { id: optionId, imageAssetId: assetId },
        data: { imageAssetId: null, version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new ConcurrencyError('Foto do sabor');
      await auditRepo.createAuditLog(
        {
          tenantId: session.tenantId,
          storeId: store.id,
          userId: session.userId,
          action: 'OPTION_UPDATED',
          entity: 'ProductOption',
          entityId: optionId,
          metadata: { changedFields: ['imageAssetId'], removedAssetId: assetId },
        },
        tx,
      );
      await releaseOptionImageIfUnused(
        tx,
        { tenantId: session.tenantId, storeId: store.id },
        assetId,
      );
    });

    updateTag(CACHE_TAGS.catalog(store.id));
    updateTag(CACHE_TAGS.assets(store.id));
    updateTag(CACHE_TAGS.asset(assetId));
    return actionSuccess();
  } catch (error) {
    return actionError(error);
  }
}
