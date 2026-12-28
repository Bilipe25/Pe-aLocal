import 'server-only';

import {
  composeWhatsappMessage,
  describeWhatsappMessage,
  originalWhatsappMessage,
  sameWhatsappParts,
  WHATSAPP_MESSAGE_KINDS,
  WHATSAPP_MESSAGE_MAX_LENGTH,
  whatsappMessageLength,
  type WhatsappMessageKind,
  type WhatsappMessageView,
} from '@/domain/store-whatsapp/messages';
import { getSiteUrl, getStorefrontUrl } from '@/lib/storefront/urls';
import {
  activateWhatsappMessageSchema,
  saveWhatsappMessageSchema,
  type ActivateWhatsappMessageInput,
  type SaveWhatsappMessageInput,
} from '@/schemas/store-whatsapp';
import { requireTenantStoreAccess } from '@/server/auth';
import { getDb } from '@/server/database/client';
import { ConflictError, NotFoundError, TenantAccessError, ValidationError } from '@/server/errors';
import { Permission } from '@/server/permissions';
import * as auditRepo from '@/server/repositories/audit-log.repository';

interface StoreScope {
  tenantId: string;
  storeId: string;
}

export interface StoreWhatsappSetup {
  storeId: string;
  storeName: string;
  menuUrl: string;
  /** Endereço desta página, para o QR Code. Não leva senha: a pessoa entra normalmente. */
  pageUrl: string;
  deliveryEnabled: boolean;
  messages: WhatsappMessageView[];
}

/** Desligado até o domínio oficial existir: o link é colado fora do sistema. */
export function isStoreWhatsappEnabled() {
  return String(process.env.STORE_WHATSAPP_ENABLED) === 'true';
}

function assertEnabled() {
  if (!isStoreWhatsappEnabled()) throw new NotFoundError('Página não encontrada.');
}

async function requireAccess(storeId: string) {
  assertEnabled();
  const { session, store } = await requireTenantStoreAccess(
    storeId,
    Permission.MANAGE_STORE_WHATSAPP,
  );
  return { tenantId: session.tenantId, storeId: store.id, userId: session.userId };
}

async function loadSetup({ tenantId, storeId }: StoreScope): Promise<StoreWhatsappSetup> {
  const store = await getDb().store.findFirst({
    where: { id: storeId, tenantId },
    select: {
      name: true,
      slug: true,
      settings: { select: { deliveryEnabled: true } },
      whatsappMessages: { where: { tenantId } },
    },
  });
  if (!store) throw new TenantAccessError('A loja não pertence ao estabelecimento autenticado.');

  const info = {
    name: store.name,
    menuUrl: getStorefrontUrl(store.slug),
    deliveryEnabled: store.settings?.deliveryEnabled ?? true,
  };
  return {
    storeId,
    storeName: info.name,
    menuUrl: info.menuUrl,
    pageUrl: new URL(
      `/dashboard/stores/${encodeURIComponent(storeId)}/whatsapp`,
      getSiteUrl(),
    ).toString(),
    deliveryEnabled: info.deliveryEnabled,
    messages: WHATSAPP_MESSAGE_KINDS.map((kind) =>
      describeWhatsappMessage(
        kind,
        store.whatsappMessages.find((message) => message.kind === kind) ?? null,
        info,
      ),
    ),
  };
}

function messageOf(setup: StoreWhatsappSetup, kind: WhatsappMessageKind) {
  return setup.messages.find((message) => message.kind === kind)!;
}

export async function getStoreWhatsappSetup(storeId: string): Promise<StoreWhatsappSetup> {
  return loadSetup(await requireAccess(storeId));
}

export async function saveStoreWhatsappMessage(
  storeId: string,
  rawInput: SaveWhatsappMessageInput,
): Promise<WhatsappMessageView> {
  const access = await requireAccess(storeId);
  const parsed = saveWhatsappMessageSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'O texto é inválido.');
  }
  const { kind, before, after } = parsed.data;
  if (!before && !after) throw new ValidationError('Escreva um texto junto do link.');

  const setup = await loadSetup(access);
  const length = whatsappMessageLength(composeWhatsappMessage({ before, after }, setup.menuUrl));
  if (length > WHATSAPP_MESSAGE_MAX_LENGTH) {
    throw new ValidationError(
      `A mensagem passou de ${WHATSAPP_MESSAGE_MAX_LENGTH} caracteres. Encurte um pouco.`,
    );
  }

  // Igual ao original volta a acompanhar o nome da loja e a entrega.
  const original = originalWhatsappMessage(kind, {
    name: setup.storeName,
    deliveryEnabled: setup.deliveryEnabled,
  });
  const restored = sameWhatsappParts({ before, after }, original);
  const data = {
    customBefore: restored ? null : before,
    customAfter: restored ? null : after,
    updatedById: access.userId,
  };
  const { tenantId, userId } = access;
  await getDb().$transaction(async (tx) => {
    await tx.storeWhatsappMessage.upsert({
      where: { storeId_kind: { storeId, kind }, tenantId },
      create: { storeId, tenantId, kind, ...data },
      update: data,
    });
    await auditRepo.createAuditLog(
      {
        tenantId,
        storeId,
        userId,
        action: 'UPDATE',
        entity: 'StoreWhatsappMessage',
        entityId: storeId,
        metadata: { kind, change: restored ? 'restored' : 'edited' },
      },
      tx,
    );
  });
  return messageOf(await loadSetup(access), kind);
}

export async function setStoreWhatsappMessageActivated(
  storeId: string,
  rawInput: ActivateWhatsappMessageInput,
): Promise<WhatsappMessageView> {
  const access = await requireAccess(storeId);
  const parsed = activateWhatsappMessageSchema.safeParse(rawInput);
  if (!parsed.success) throw new ValidationError('Mensagem inválida.');
  const input = parsed.data;
  const { tenantId, userId } = access;
  const { kind } = input;

  const setup = await loadSetup(access);
  const current = messageOf(setup, kind);
  if (input.activated && input.text !== current.text) {
    throw new ConflictError(
      'O texto mudou enquanto a página estava aberta. Atualize a página e copie de novo.',
    );
  }

  const now = new Date();
  await getDb().$transaction(async (tx) => {
    if (input.activated) {
      const activation = {
        activatedAt: now,
        activatedText: current.text,
        activatedStoreName: setup.storeName,
        updatedById: userId,
      };
      // A primeira ativação só é gravada uma vez.
      await tx.storeWhatsappMessage.updateMany({
        where: { storeId, tenantId, kind, firstActivatedAt: null },
        data: { firstActivatedAt: now },
      });
      await tx.storeWhatsappMessage.upsert({
        where: { storeId_kind: { storeId, kind }, tenantId },
        create: { storeId, tenantId, kind, ...activation, firstActivatedAt: now },
        update: activation,
      });
    } else {
      await tx.storeWhatsappMessage.updateMany({
        where: { storeId, tenantId, kind },
        data: {
          activatedAt: null,
          activatedText: null,
          activatedStoreName: null,
          updatedById: userId,
        },
      });
    }
    await auditRepo.createAuditLog(
      {
        tenantId,
        storeId,
        userId,
        action: 'UPDATE',
        entity: 'StoreWhatsappMessage',
        entityId: storeId,
        metadata: { kind, change: input.activated ? 'marked-active' : 'unmarked' },
      },
      tx,
    );
  });
  return messageOf(await loadSetup(access), kind);
}

/** Convite da Visão geral: some para quem dispensou e, para todos, na primeira ativação. */
export async function shouldInviteToStoreWhatsapp(scope: StoreScope & { userId: string }) {
  if (!isStoreWhatsappEnabled()) return false;
  const store = await getDb().store.findFirst({
    where: { id: scope.storeId, tenantId: scope.tenantId },
    select: {
      whatsappMessages: {
        where: { tenantId: scope.tenantId, firstActivatedAt: { not: null } },
        select: { kind: true },
        take: 1,
      },
      whatsappInviteDismissals: {
        where: { tenantId: scope.tenantId, userId: scope.userId },
        select: { userId: true },
        take: 1,
      },
    },
  });
  return Boolean(
    store && store.whatsappMessages.length === 0 && store.whatsappInviteDismissals.length === 0,
  );
}

export async function dismissStoreWhatsappInvite(storeId: string) {
  const { tenantId, userId } = await requireAccess(storeId);
  await getDb().storeWhatsappInviteDismissal.createMany({
    data: [{ storeId, tenantId, userId }],
    skipDuplicates: true,
  });
}
