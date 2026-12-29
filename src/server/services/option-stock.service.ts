import 'server-only';

import type { Prisma } from '@prisma/client';

import {
  isBlockedByStock,
  isOptionOnSale,
  isOptionOutToday,
  optionNameKey,
} from '@/domain/catalog/option-stock';
import { nextBusinessDayOpening } from '@/features/stores/next-business-day';
import { getDb } from '@/server/database/client';
import { NotFoundError, ValidationError } from '@/server/errors';
import * as auditRepo from '@/server/repositories/audit-log.repository';
import type {
  OptionStockListDto,
  OptionStockRowDto,
  PauseOptionsResultDto,
} from '@/types/option-stock';

interface Scope {
  tenantId: string;
  storeId: string;
}
interface Actor extends Scope {
  userId: string;
}
type Client = Pick<Prisma.TransactionClient, 'productOption'>;

/**
 * Só adicionais: grupos comuns que somam preço. Tamanhos e sabores de pizza
 * ficam fora. O que está desligado no cadastro também não entra.
 */
function sellableAddOns({ tenantId, storeId }: Scope) {
  return {
    archivedAt: null,
    isAvailable: true,
    group: {
      archivedAt: null,
      isActive: true,
      kind: 'STANDARD',
      pricingMode: 'SUM',
      product: { tenantId, storeId, archivedAt: null },
    },
  } satisfies Prisma.ProductOptionWhereInput;
}

function loadAddOns(client: Client, scope: Scope, ids?: string[]) {
  return client.productOption.findMany({
    where: { ...sellableAddOns(scope), ...(ids ? { id: { in: ids } } : {}) },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      price: true,
      unavailableUntil: true,
      group: { select: { title: true, product: { select: { id: true, name: true } } } },
    },
  });
}

function toRows(options: Awaited<ReturnType<typeof loadAddOns>>): OptionStockRowDto[] {
  const rows = new Map<string, OptionStockRowDto>();
  for (const option of options) {
    const key = optionNameKey(option.name);
    const row = rows.get(key) ?? {
      key,
      name: option.name.trim(),
      optionIds: [],
      products: [],
      groups: [],
      minPrice: option.price,
      maxPrice: option.price,
      until: null,
    };
    row.optionIds.push(option.id);
    const { title, product } = option.group;
    if (!row.products.some((item) => item.id === product.id)) row.products.push(product);
    if (!row.groups.includes(title)) row.groups.push(title);
    row.minPrice = Math.min(row.minPrice, option.price);
    row.maxPrice = Math.max(row.maxPrice, option.price);
    const until = option.unavailableUntil?.toISOString() ?? null;
    if (until && (!row.until || until > row.until)) row.until = until;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function listOptionStock(scope: Scope, now = new Date()): Promise<OptionStockListDto> {
  const [options, store] = await Promise.all([
    loadAddOns(getDb(), scope),
    getDb().store.findFirst({
      where: { id: scope.storeId, tenantId: scope.tenantId },
      select: { timeZone: true },
    }),
  ]);
  if (!store) throw new NotFoundError('Loja');
  // Um "Bacon" criado depois da pausa continua à venda: aparece nas duas listas.
  const out = options.filter((option) => isOptionOutToday(option, now));
  const available = options
    .filter((option) => !isOptionOutToday(option, now))
    .map((option) => ({ ...option, unavailableUntil: null }));
  return { timeZone: store.timeZone, out: toRows(out), available: toRows(available) };
}

/** Resumo para o painel: quantos adicionais, pelo nome, estão em falta agora. */
export async function getOptionStockSummary({ tenantId, storeId }: Scope, now = new Date()) {
  const options = await getDb().productOption.findMany({
    where: { ...sellableAddOns({ tenantId, storeId }), unavailableUntil: { gt: now } },
    select: { name: true, unavailableUntil: true },
  });
  const until = options.reduce<Date | null>(
    (first, option) =>
      option.unavailableUntil && (!first || option.unavailableUntil < first)
        ? option.unavailableUntil
        : first,
    null,
  );
  const names = new Map(options.map((option) => [optionNameKey(option.name), option.name.trim()]));
  return {
    names: [...names.values()].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    until: until?.toISOString() ?? null,
  };
}

/** Produtos que ficariam sem opções suficientes em um grupo obrigatório. */
async function productsLeftWithoutOptions(
  tx: Prisma.TransactionClient,
  scope: Scope,
  optionIds: string[],
  until: Date,
  now: Date,
) {
  const paused = new Set(optionIds);
  const products = await tx.product.findMany({
    where: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      archivedAt: null,
      isAvailable: true,
      optionGroups: {
        some: {
          isRequired: true,
          isActive: true,
          archivedAt: null,
          options: { some: { id: { in: optionIds } } },
        },
      },
    },
    orderBy: { name: 'asc' },
    select: {
      name: true,
      optionGroups: {
        where: { isRequired: true, isActive: true, archivedAt: null },
        select: {
          isRequired: true,
          minSelections: true,
          options: {
            where: { archivedAt: null, isAvailable: true },
            select: { id: true, unavailableUntil: true },
          },
        },
      },
    },
  });
  return products
    .filter(
      (product) =>
        !isBlockedByStock(product.optionGroups, now) &&
        isBlockedByStock(
          product.optionGroups.map((group) => ({
            ...group,
            options: group.options.map((option) =>
              paused.has(option.id) ? { ...option, unavailableUntil: until } : option,
            ),
          })),
          now,
        ),
    )
    .map((product) => product.name);
}

/** Confere no servidor que tudo é desta loja e que é o mesmo adicional. */
async function requireSameAddOn(client: Client, scope: Scope, optionIds: string[]) {
  const ids = [...new Set(optionIds)];
  const options = await loadAddOns(client, scope, ids);
  if (options.length !== ids.length) throw new NotFoundError('Adicional');
  if (new Set(options.map((option) => optionNameKey(option.name))).size !== 1) {
    throw new ValidationError('Escolha um adicional por vez.');
  }
  return options;
}

export async function pauseOptionsToday(
  actor: Actor,
  input: { optionIds: string[]; confirmed: boolean },
  now = new Date(),
): Promise<PauseOptionsResultDto> {
  return getDb().$transaction(async (tx) => {
    const options = await requireSameAddOn(tx, actor, input.optionIds);
    const pausing = options.filter((option) => isOptionOnSale(option, now)).map(({ id }) => id);
    const store = await tx.store.findFirst({
      where: { id: actor.storeId, tenantId: actor.tenantId },
      select: {
        timeZone: true,
        openingHours: { select: { dayOfWeek: true, openTime: true, closeTime: true } },
        scheduleExceptions: {
          where: { date: { gte: new Date(now.getTime() - 2 * 86_400_000) } },
          select: { date: true, type: true, openTime: true, closeTime: true },
        },
      },
    });
    if (!store) throw new NotFoundError('Loja');
    const until = nextBusinessDayOpening(store, now);
    const name = options[0]!.name.trim();

    if (!input.confirmed) {
      const products = await productsLeftWithoutOptions(tx, actor, pausing, until, now);
      if (products.length > 0) return { status: 'NEEDS_CONFIRMATION', name, products };
    }

    // Quem outra pessoa já pausou neste instante fica como está.
    const result = await tx.productOption.updateMany({
      where: {
        id: { in: pausing },
        OR: [{ unavailableUntil: null }, { unavailableUntil: { lte: now } }],
      },
      data: { unavailableUntil: until },
    });
    if (result.count > 0) {
      await audit(tx, actor, {
        change: 'OUT_TODAY',
        name,
        optionIds: pausing,
        until: until.toISOString(),
      });
    }
    return { status: 'PAUSED', name, optionIds: pausing, until: until.toISOString() };
  });
}

export async function resumeOptions(
  actor: Actor,
  input: { optionIds: string[]; reason: 'ARRIVED' | 'UNDO' },
  now = new Date(),
) {
  return getDb().$transaction(async (tx) => {
    const options = await requireSameAddOn(tx, actor, input.optionIds);
    const ids = options.filter((option) => isOptionOutToday(option, now)).map(({ id }) => id);
    const name = options[0]!.name.trim();
    if (ids.length > 0) {
      await tx.productOption.updateMany({
        where: { id: { in: ids } },
        data: { unavailableUntil: null },
      });
      await audit(tx, actor, { change: input.reason, name, optionIds: ids });
    }
    return { name };
  });
}

function audit(
  tx: Prisma.TransactionClient,
  actor: Actor,
  metadata: { change: string; name: string; optionIds: string[]; until?: string },
) {
  return auditRepo.createAuditLog(
    {
      tenantId: actor.tenantId,
      storeId: actor.storeId,
      userId: actor.userId,
      action: 'OPTION_UPDATED',
      entity: 'ProductOption',
      entityId: metadata.optionIds.length === 1 ? metadata.optionIds[0]! : null,
      metadata,
    },
    tx,
  );
}
