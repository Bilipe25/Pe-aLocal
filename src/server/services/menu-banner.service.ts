import 'server-only';
import type { Prisma } from '@prisma/client';
import {
  resolveBannerPositions,
  MAX_LIVE_BANNERS,
  sourceDeadline,
  sourceReason,
  type BannerTarget,
} from '@/domain/banners/eligibility';
import { menuBannerCommand } from '@/schemas/menu-banner';
import { menuBannerSchemaReady } from '@/server/banners/rollout';
import { getDb } from '@/server/database/client';
import { BusinessRuleError, ConflictError, ValidationError } from '@/server/errors';
import { bannerStoreContext } from '@/server/queries/public-banners';
import { Permission } from '@/server/permissions';
import {
  loadBannerSources,
  menuBanners,
  type BannerScope,
} from '@/server/repositories/menu-banner.repository';
import { lockStoreEntitlement } from '@/server/repositories/store-entitlement.repository';
import { getPublicStoreAvailabilityInputForTenant } from './store-availability.service';
import { requireActiveStoreContext } from './store-context.service';

function checkPlan(plan: { combosPromotionsEnabled: boolean } | null) {
  if (!menuBannerSchemaReady()) throw new BusinessRuleError('Banners ainda não estão disponíveis.');
  if (!plan?.combosPromotionsEnabled)
    throw new BusinessRuleError('Ofertas não estão habilitadas para esta loja.');
}

export async function listMenuBanners(storeId: string) {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_OFFERS, storeId);
  checkPlan(store.entitlement);
  const scope = { tenantId: session.tenantId, storeId: store.id };
  const db = getDb();
  const now = new Date();
  const rows = await menuBanners(db, scope);
  if (!rows.length) return [];
  const [input, sources] = await Promise.all([
    getPublicStoreAvailabilityInputForTenant(scope.tenantId, scope.storeId, { now }),
    loadBannerSources(db, scope, rows, now, store.timeZone),
  ]);
  return resolveBannerPositions(rows, sources, bannerStoreContext(input, now));
}

async function audit(
  tx: Prisma.TransactionClient,
  scope: BannerScope,
  userId: string,
  id: string,
  action: 'BANNER_CREATED' | 'BANNER_UPDATED' | 'BANNER_DELETED',
  operation: string,
) {
  await tx.auditLog.create({
    data: {
      ...scope,
      userId,
      action,
      entity: 'StoreBanner',
      entityId: id,
      metadata: { operation },
    },
    select: { id: true },
  });
}

const stale = () => new ConflictError('A lista de banners mudou. Atualize e tente novamente.');

export async function changeMenuBanner(storeId: string, raw: unknown) {
  const { session, store } = await requireActiveStoreContext(Permission.MANAGE_OFFERS, storeId);
  checkPlan(store.entitlement);
  const parsed = menuBannerCommand.safeParse(raw);
  if (!parsed.success) throw new ValidationError('Confira o conteúdo e o prazo do banner.');
  const command = parsed.data;
  const scope = { tenantId: session.tenantId, storeId: store.id };
  const id = await getDb().$transaction(async (tx) => {
    // A mesma trava por loja serializa criação, substituição e alterações de limite.
    const plan = await lockStoreEntitlement(tx, scope.tenantId, scope.storeId);
    if (!plan) throw stale();
    checkPlan(plan);
    const now = new Date();
    const rows = await menuBanners(tx, scope);
    const current = rows.find((row) => row.id === command.current?.id);
    if (command.current && (!current || current.version !== command.current.version)) throw stale();
    async function disable(
      ref: { id: string; version: number },
      archive: boolean,
      operation: string,
    ) {
      const result = await tx.storeBanner.updateMany({
        where: { ...scope, ...ref, kind: { not: null }, archivedAt: null },
        data: { isActive: false, version: { increment: 1 }, ...(archive && { archivedAt: now }) },
      });
      if (result.count !== 1) throw stale();
      await audit(
        tx,
        scope,
        session.userId,
        ref.id,
        archive ? 'BANNER_DELETED' : 'BANNER_UPDATED',
        operation,
      );
    }
    if (command.action === 'MOVE') {
      const index = rows.findIndex((row) => row.id === command.current.id);
      const other = index + (command.direction === 'UP' ? -1 : 1);
      const neighbor = rows[other];
      if (
        !current ||
        !neighbor ||
        neighbor.id !== command.neighbor.id ||
        neighbor.version !== command.neighbor.version
      )
        throw stale();
      rows[index] = neighbor;
      rows[other] = current;
      // Prioridades antigas podem empatar. Normalizar sob a mesma trava da substituição.
      for (const [position, row] of rows.entries()) {
        const priority = rows.length - position;
        if (priority === row.priority && position !== index && position !== other) continue;
        const result = await tx.storeBanner.updateMany({
          where: {
            ...scope,
            id: row.id,
            version: row.version,
            archivedAt: null,
            kind: { not: null },
          },
          data: { priority, version: { increment: 1 } },
        });
        if (result.count !== 1) throw stale();
      }
      await audit(tx, scope, session.userId, current.id, 'BANNER_UPDATED', 'MOVE');
      return current.id;
    }
    if (command.action !== 'SAVE') {
      await disable(command.current, command.action === 'ARCHIVE', command.action);
      return command.current.id;
    }
    if (!current && rows.length >= plan.maxBanners)
      throw new ConflictError('Limite de banners cadastrados atingido.');
    if (command.endsAt <= now) throw new ValidationError('Escolha uma data futura.');
    const target = command.target;
    const link: BannerTarget = {
      kind: target.kind,
      productId: target.kind === 'PRODUCT' ? target.productId : null,
      offerId: target.kind === 'OFFER' ? target.offerId : null,
      couponId: target.kind === 'COUPON' ? target.couponId : null,
    };
    const sources = await loadBannerSources(tx, scope, [link, ...rows], now, store.timeZone);
    const context = { now, timeZone: store.timeZone, acceptingOrders: true };
    const deadline = sourceDeadline(link, sources, store.timeZone);
    if (deadline && command.endsAt > deadline)
      throw new ValidationError('O banner não pode ultrapassar a validade da oferta ou do cupom.');
    const reason = sourceReason(link, sources, context, true);
    if (reason) throw new ValidationError(reason);
    const reserved = resolveBannerPositions(rows, sources, context).filter(
      (row) => row.id !== current?.id && row.status.reserved,
    );
    if (command.replace) {
      const replaced = reserved.find((row) => row.id === command.replace?.id);
      if (
        !command.isActive ||
        reserved.length !== MAX_LIVE_BANNERS ||
        !replaced ||
        replaced.version !== command.replace.version
      )
        throw stale();
      await disable(command.replace, false, 'REPLACE');
    } else if (command.isActive && reserved.length >= MAX_LIVE_BANNERS) {
      throw new ConflictError('As três posições estão ocupadas. Escolha qual banner desligar.');
    }
    const data = {
      ...link,
      targetTenantId: target.kind === 'NOTICE' ? null : scope.tenantId,
      targetStoreId: target.kind === 'NOTICE' ? null : scope.storeId,
      // O título legado é obrigatório. Textos comerciais serão obtidos da origem.
      title: target.kind === 'NOTICE' ? target.title : target.kind,
      subtitle: target.kind === 'NOTICE' ? target.subtitle : null,
      badgeText: target.kind === 'PRODUCT' ? target.badgeText : null,
      endsAt: command.endsAt,
      isActive: command.isActive,
    };
    const saved = current
      ? await tx.storeBanner.update({
          where: {
            ...scope,
            id: current.id,
            version: current.version,
            archivedAt: null,
            kind: { not: null },
          },
          data: { ...data, version: { increment: 1 } },
          select: { id: true },
        })
      : await tx.storeBanner.create({ data: { ...scope, ...data }, select: { id: true } });
    await audit(
      tx,
      scope,
      session.userId,
      saved.id,
      current ? 'BANNER_UPDATED' : 'BANNER_CREATED',
      'SAVE',
    );
    return saved.id;
  });
  return { id, slug: store.slug };
}
