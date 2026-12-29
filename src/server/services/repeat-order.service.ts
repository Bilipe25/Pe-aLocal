import 'server-only';

import { priceSelectedOptions } from '@/domain/catalog/option-pricing';
import { isBlockedByStock, isOptionOutToday } from '@/domain/catalog/option-stock';
import { applySelectedPizzaSize } from '@/domain/catalog/pizza-sizes';
import { storeAssetUrl } from '@/features/assets/urls';
import { getDb } from '@/server/database/client';
import {
  hashStorefrontDeviceToken,
  isStorefrontDeviceToken,
} from '@/server/services/customer-device-recognition.service';
import type {
  PublicRepeatOrderIssueDto,
  PublicRepeatOrderReadyItemDto,
  PublicRepeatOrderResponseDto,
} from '@/types/storefront';

interface RepeatOrderScope {
  tenantId: string;
  storeId: string;
  orderId?: string;
  trackingToken?: string;
  deviceToken?: string | null;
  authorizedCustomerId?: string | null;
  now?: Date;
}

function issue(
  productId: string,
  productName: string,
  reason: PublicRepeatOrderIssueDto['reason'],
  message: string,
): PublicRepeatOrderIssueDto {
  return { productId, productName, reason, message };
}

type HistoricRepeatItem = {
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  notes: string | null;
  offerGroupId: string | null;
  offerGroup: { nameSnapshot: string } | null;
  options: Array<{ optionId: string }>;
};

async function rebuildHistoricItems(
  tenantId: string,
  storeId: string,
  historicItems: HistoricRepeatItem[],
  now: Date,
): Promise<PublicRepeatOrderResponseDto> {
  const productIds = [...new Set(historicItems.map((item) => item.productId))];
  const products = await getDb().product.findMany({
    where: {
      tenantId,
      storeId,
      id: { in: productIds },
      archivedAt: null,
      isAvailable: true,
      category: { tenantId, storeId, archivedAt: null, isActive: true },
    },
    select: {
      id: true,
      name: true,
      isSoldOut: true,
      basePrice: true,
      allowNotes: true,
      imageUrl: true,
      imageAssetId: true,
      optionGroups: {
        where: { archivedAt: null, isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          isRequired: true,
          isMultiple: true,
          minSelections: true,
          maxSelections: true,
          pricingMode: true,
          kind: true,
          options: {
            where: { archivedAt: null, isAvailable: true },
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              name: true,
              price: true,
              maxFlavors: true,
              unavailableUntil: true,
              sizePrices: { select: { sizeOptionId: true, price: true } },
            },
          },
        },
      },
    },
  });
  const productMap = new Map(products.map((product) => [product.id, product]));
  const readyItems: PublicRepeatOrderReadyItemDto[] = [];
  const issues: PublicRepeatOrderIssueDto[] = [];
  const reviewedOfferGroups = new Set<string>();
  for (const historicItem of historicItems) {
    if (historicItem.offerGroupId) {
      if (!reviewedOfferGroups.has(historicItem.offerGroupId)) {
        reviewedOfferGroups.add(historicItem.offerGroupId);
        issues.push(
          issue(
            historicItem.productId,
            historicItem.offerGroup?.nameSnapshot ?? historicItem.productName,
            'REVIEW_REQUIRED',
            `${historicItem.offerGroup?.nameSnapshot ?? 'Esta oferta'} mudou. Monte de novo no cardápio.`,
          ),
        );
      }
      continue;
    }
    const storedProduct = productMap.get(historicItem.productId);
    if (!storedProduct) {
      issues.push(
        issue(
          historicItem.productId,
          historicItem.productName,
          'UNAVAILABLE',
          `${historicItem.productName} saiu do cardápio.`,
        ),
      );
      continue;
    }
    if (storedProduct.isSoldOut || isBlockedByStock(storedProduct.optionGroups, now)) {
      issues.push(
        issue(
          storedProduct.id,
          storedProduct.name,
          'SOLD_OUT',
          `${storedProduct.name} está esgotado hoje.`,
        ),
      );
      continue;
    }
    const selectedIds = new Set(historicItem.options.map((option) => option.optionId));
    // O que acabou hoje fica de fora e o cliente é avisado; o resto do item volta.
    const missingOptions = storedProduct.optionGroups
      .flatMap((group) => group.options)
      .filter((option) => selectedIds.has(option.id) && isOptionOutToday(option, now));
    missingOptions.forEach((option) => selectedIds.delete(option.id));
    // Preço e limite de sabores do tamanho escolhido no pedido anterior.
    const product = {
      ...storedProduct,
      optionGroups: applySelectedPizzaSize(storedProduct.optionGroups, selectedIds),
    };
    const currentOptions = product.optionGroups.flatMap((group) =>
      group.options.map((option) => ({ ...option, groupId: group.id })),
    );
    const optionMap = new Map(currentOptions.map((option) => [option.id, option]));
    const hasRemovedOption = [...selectedIds].some((optionId) => !optionMap.has(optionId));
    const hasInvalidGroup = product.optionGroups.some((group) => {
      const selectedCount = group.options.filter((option) => selectedIds.has(option.id)).length;
      const minimum = group.isRequired ? Math.max(1, group.minSelections) : group.minSelections;
      return selectedCount < minimum || selectedCount > group.maxSelections;
    });
    if (hasRemovedOption || hasInvalidGroup || Boolean(historicItem.notes && !product.allowNotes)) {
      issues.push(
        issue(
          product.id,
          product.name,
          'REVIEW_REQUIRED',
          missingOptions.length > 0
            ? `${product.name}: ${missingOptions.map((option) => option.name).join(', ')} acabou hoje. Escolha de novo no cardápio.`
            : `As opções de ${product.name} mudaram. Escolha de novo no cardápio.`,
        ),
      );
      continue;
    }
    const selectedOptions = [...selectedIds]
      .map((optionId) => optionMap.get(optionId))
      .filter((option): option is NonNullable<typeof option> => Boolean(option))
      .map((option) => ({
        id: option.id,
        name: option.name,
        price: option.price,
        groupId: option.groupId,
      }));
    const pricingModes = new Map(
      product.optionGroups.map((group) => [group.id, group.pricingMode] as const),
    );
    const effectivePrices = priceSelectedOptions(
      selectedOptions,
      (groupId) => pricingModes.get(groupId) ?? 'SUM',
    ).prices;
    const pricedOptions = selectedOptions.map((option, index) => ({
      id: option.id,
      name: option.name,
      price: effectivePrices[index],
    }));
    const unitPrice = pricedOptions.reduce((sum, option) => sum + option.price, product.basePrice);
    readyItems.push({
      productId: product.id,
      productName: product.name,
      basePrice: product.basePrice,
      unitPrice,
      quantity: Math.min(99, historicItem.quantity),
      notes: product.allowNotes ? (historicItem.notes ?? '') : '',
      imageUrl: product.imageAssetId ? storeAssetUrl(product.imageAssetId, 384) : product.imageUrl,
      imageAssetId: product.imageAssetId,
      selectedOptions: pricedOptions,
      priceChanged: unitPrice !== historicItem.unitPrice,
      previousUnitPrice: historicItem.unitPrice,
      ...(missingOptions.length > 0
        ? { missingOptions: missingOptions.map((option) => option.name) }
        : {}),
    });
  }
  return { readyItems, issues };
}

export async function rebuildOrderIntentFromHistory(input: {
  tenantId: string;
  storeId: string;
  orderId: string;
}): Promise<PublicRepeatOrderResponseDto | null> {
  const order = await getDb().order.findFirst({
    where: { id: input.orderId, tenantId: input.tenantId, storeId: input.storeId },
    select: {
      items: {
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: {
          productId: true,
          productName: true,
          unitPrice: true,
          quantity: true,
          notes: true,
          offerGroupId: true,
          offerGroup: { select: { nameSnapshot: true } },
          options: {
            orderBy: [{ groupPosition: 'asc' }, { position: 'asc' }, { id: 'asc' }],
            select: { optionId: true },
          },
        },
      },
    },
  });
  return order
    ? rebuildHistoricItems(input.tenantId, input.storeId, order.items, new Date())
    : null;
}

export async function prepareOrderRepeat({
  tenantId,
  storeId,
  orderId,
  trackingToken,
  deviceToken,
  authorizedCustomerId,
  now = new Date(),
}: RepeatOrderScope): Promise<PublicRepeatOrderResponseDto | null> {
  if (Boolean(orderId) === Boolean(trackingToken)) return null;

  let recognizedCustomerId: string | null = null;
  if (orderId) {
    recognizedCustomerId = authorizedCustomerId ?? null;
    if (!recognizedCustomerId) {
      if (!isStorefrontDeviceToken(deviceToken)) return null;
      const tokenHash = await hashStorefrontDeviceToken(deviceToken);
      const device = await getDb().storefrontDevice.findUnique({
        where: { tokenHash },
        select: {
          expiresAt: true,
          recognitions: {
            where: {
              tenantId,
              storeId,
              revokedAt: null,
              expiresAt: { gt: now },
              customer: { tenantId, recognitionEnabled: true },
            },
            take: 1,
            select: { customerId: true },
          },
        },
      });
      if (!device || device.expiresAt <= now) return null;
      recognizedCustomerId = device.recognitions[0]?.customerId ?? null;
      if (!recognizedCustomerId) return null;
    }
  }

  const order = await getDb().order.findFirst({
    where: {
      tenantId,
      storeId,
      ...(orderId
        ? { id: orderId, customerId: recognizedCustomerId }
        : { publicToken: trackingToken, publicTokenExpiresAt: { gt: now } }),
    },
    select: {
      items: {
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: {
          productId: true,
          productName: true,
          unitPrice: true,
          quantity: true,
          notes: true,
          offerGroupId: true,
          offerGroup: { select: { nameSnapshot: true } },
          options: {
            orderBy: [{ groupPosition: 'asc' }, { position: 'asc' }, { id: 'asc' }],
            select: { optionId: true },
          },
        },
      },
    },
  });
  if (!order) return null;

  return rebuildHistoricItems(tenantId, storeId, order.items, now);
}
