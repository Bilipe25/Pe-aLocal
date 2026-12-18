import 'server-only';

import {
  matchProduct,
  priceMentionedByOwner,
  type AssistantActionIntent,
  type AssistantActionProposal,
} from '@/domain/ai/assistant-actions';
import { getStoreLocalDate } from '@/lib/time/store-time';
import { formatCurrency } from '@/lib/utils';
import { getDb } from '@/server/database/client';
import { hasTenantPermission, Permission, type TenantRole } from '@/server/permissions';
import { readCachedAnswer } from '@/server/services/ai-answer-cache.service';
import type { AiTaskContext } from '@/server/services/ai-assistant.service';
import { getCachedStoreFacts } from '@/server/services/ai-store-facts.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

// Contexto do assistente da loja (ficha, permissões) e as propostas de ação
// que o dono confirma na tela. Usado pelo chat (streaming) e pelo resumo do dia.

/** Números da loja são do dono e do gerente: atendente não usa o assistente. */
export async function loadInsightContext() {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_BASIC_REPORTS);
  const task: AiTaskContext = {
    tenantId: session.tenantId,
    storeId: store.id,
    userId: session.userId,
    timeZone: store.timeZone,
    entitlement: store.entitlement,
  };
  const facts = await getCachedStoreFacts({
    tenantId: session.tenantId,
    storeId: store.id,
    timeZone: store.timeZone,
    storeName: store.name,
    operationalSlaEnabled: Boolean(store.entitlement?.operationalSlaEnabled),
    advanced: Boolean(
      store.entitlement?.advancedReportsEnabled &&
      hasTenantPermission(session.tenantRole, Permission.VIEW_REPORTS),
    ),
  });
  const allowed = actionPermissions(session.tenantRole, store.entitlement);
  return { task, facts, allowed };
}

export type ActionPermissions = {
  availability: boolean;
  catalog: boolean;
  promotions: boolean;
};

export function actionPermissions(
  role: TenantRole,
  entitlement: { combosPromotionsEnabled?: boolean | null } | null | undefined,
): ActionPermissions {
  return {
    availability: hasTenantPermission(role, Permission.MANAGE_PRODUCT_AVAILABILITY),
    catalog: hasTenantPermission(role, Permission.MANAGE_CATALOG),
    promotions: Boolean(
      entitlement?.combosPromotionsEnabled && hasTenantPermission(role, Permission.MANAGE_OFFERS),
    ),
  };
}

/**
 * Transforma a etiqueta da IA numa proposta real, ou explica por que não dá.
 * Nada é executado aqui: o dono confirma na tela.
 */
export async function resolveProposal(
  intent: AssistantActionIntent,
  question: string,
  scope: { tenantId: string; storeId: string },
  allowed: ActionPermissions,
): Promise<{ proposal: AssistantActionProposal | null; note: string | null }> {
  const needs =
    intent.kind === 'CHANGE_PRICE'
      ? allowed.catalog
      : intent.kind === 'CREATE_PROMOTION'
        ? allowed.promotions
        : allowed.availability;
  if (!needs) {
    return {
      proposal: null,
      note:
        intent.kind === 'CREATE_PROMOTION'
          ? 'Promoções não estão disponíveis para você neste plano ou perfil.'
          : 'Seu perfil não pode fazer essa alteração pelo painel.',
    };
  }

  const products = await getDb().product.findMany({
    where: { ...scope, archivedAt: null, category: { archivedAt: null } },
    select: { id: true, name: true, basePrice: true, isAvailable: true, isSoldOut: true },
    orderBy: { name: 'asc' },
  });
  const product = matchProduct(intent.productName, products);
  if (!product) {
    return {
      proposal: null,
      note: `Não achei um único produto chamado "${intent.productName}". Confira o nome no Catálogo.`,
    };
  }

  const base = {
    productId: product.id,
    productName: product.name,
    wasAvailable: product.isAvailable,
    wasSoldOut: product.isSoldOut,
  };
  switch (intent.kind) {
    case 'PAUSE_PRODUCT':
      if (product.isSoldOut || !product.isAvailable) {
        return { proposal: null, note: `${product.name} já está pausado.` };
      }
      return {
        proposal: {
          ...base,
          kind: intent.kind,
          summary: `Marcar ${product.name} como esgotado. Ele some do pedido até você reativar.`,
          confirmLabel: 'Pausar produto',
        },
        note: null,
      };
    case 'RESUME_PRODUCT':
      if (!product.isSoldOut && product.isAvailable) {
        return { proposal: null, note: `${product.name} já está à venda.` };
      }
      return {
        proposal: {
          ...base,
          kind: intent.kind,
          summary: `Voltar a vender ${product.name} no cardápio.`,
          confirmLabel: 'Voltar a vender',
        },
        note: null,
      };
    case 'CHANGE_PRICE': {
      const price = intent.priceCents;
      if (price === null || !priceMentionedByOwner(question, price)) {
        return {
          proposal: null,
          note: 'Para mudar o preço, diga o novo valor na mensagem (ex.: "X-Bacon para 32,90").',
        };
      }
      if (price === product.basePrice) {
        return { proposal: null, note: `${product.name} já custa ${formatCurrency(price)}.` };
      }
      return {
        proposal: {
          ...base,
          kind: intent.kind,
          summary: `Mudar o preço de ${product.name} de ${formatCurrency(product.basePrice)} para ${formatCurrency(price)}.`,
          confirmLabel: 'Mudar preço',
          currentPriceCents: product.basePrice,
          newPriceCents: price,
        },
        note: null,
      };
    }
    case 'CREATE_PROMOTION':
      return {
        proposal: {
          ...base,
          kind: intent.kind,
          summary: `Criar uma promoção para ${product.name}. O formulário abre com o produto escolhido para você definir o preço e os dias.`,
          confirmLabel: 'Abrir promoção',
          href: `/dashboard/offers/new/promotion?products=${product.id}`,
        },
        note: null,
      };
  }
}

/** O resumo do dia fica guardado com a data local da loja na chave. */
export function dailySummaryKey(localDate: string) {
  return `insights.daily-summary:${localDate}`;
}

/** Resumo já feito hoje (aparece sozinho no painel, sem gastar IA). */
export async function readSavedDailySummary(storeId: string, timeZone: string, now = new Date()) {
  const saved = await readCachedAnswer(
    storeId,
    dailySummaryKey(getStoreLocalDate(now, timeZone)),
    now,
  );
  return saved ? { text: saved.text, generatedAt: saved.createdAt.toISOString() } : null;
}
