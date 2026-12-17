'use server';

import { z } from 'zod';

import {
  extractActionTag,
  matchProduct,
  priceMentionedByOwner,
  type AssistantActionIntent,
  type AssistantActionProposal,
} from '@/domain/ai/assistant-actions';
import {
  aiAskInputSchema,
  buildAskPrompt,
  buildDailySummaryPrompt,
  cleanChatOutput,
  hasActivityToSummarize,
  type StoreInsightPrompt,
} from '@/domain/ai/store-insights';
import { actionError, actionSuccess, ValidationError, type ActionResult } from '@/server/errors';
import { getDb } from '@/server/database/client';
import { formatCurrency } from '@/lib/utils';
import { hasTenantPermission, Permission, type TenantRole } from '@/server/permissions';
import {
  getAiQuotaStatus,
  runAiTextTask,
  type AiQuotaStatus,
  type AiTaskContext,
} from '@/server/services/ai-assistant.service';
import { getStoreFacts } from '@/server/services/ai-store-facts.service';
import { requireActiveStoreContext } from '@/server/services/store-context.service';

export interface AiInsightResult {
  text: string;
  cached: boolean;
  quota: AiQuotaStatus;
}

export interface AiAskResult extends AiInsightResult {
  /** Ação conferida pelo servidor, que o dono confirma num botão. */
  action: AssistantActionProposal | null;
}

/** Números da loja são do dono e do gerente: atendente não usa o assistente. */
async function insightContext() {
  const { session, store } = await requireActiveStoreContext(Permission.VIEW_BASIC_REPORTS);
  const task: AiTaskContext = {
    tenantId: session.tenantId,
    storeId: store.id,
    userId: session.userId,
    timeZone: store.timeZone,
    entitlement: store.entitlement,
  };
  const facts = await getStoreFacts({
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
  return { task, facts, session, store };
}

async function run(task: AiTaskContext, feature: string, prompt: StoreInsightPrompt) {
  const result = await runAiTextTask(task, feature, {
    messages: [{ role: 'system', content: prompt.system }, ...prompt.messages],
    maxTokens: prompt.maxTokens,
    temperature: prompt.temperature,
  });
  return finish(result, result.text);
}

function finish<T extends { text: string }>(result: T, raw: string) {
  const text = cleanChatOutput(raw);
  if (!text) throw new ValidationError('A IA não trouxe uma resposta útil. Tente de novo.');
  return { ...result, text };
}

export async function generateDailySummaryAction(): Promise<ActionResult<AiInsightResult>> {
  try {
    const { task, facts } = await insightContext();
    // Sem pedidos na semana não há o que analisar: responde sem gastar IA.
    if (!hasActivityToSummarize(facts.input)) {
      return actionSuccess({
        text: 'Ainda não há pedidos nos últimos 7 dias para resumir. Assim que os pedidos chegarem, o resumo mostra como está o movimento e o que merece atenção.',
        cached: true,
        quota: await getAiQuotaStatus(task),
      });
    }
    return actionSuccess(
      await run(task, 'insights.daily-summary', buildDailySummaryPrompt(facts.text)),
    );
  } catch (error) {
    return actionError(error);
  }
}

type ActionPermissions = {
  availability: boolean;
  catalog: boolean;
  promotions: boolean;
};

function actionPermissions(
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
async function resolveProposal(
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
  });
  const product = matchProduct(intent.productName, products);
  if (!product) {
    return {
      proposal: null,
      note: `Não achei um único produto chamado "${intent.productName}". Confira o nome no Catálogo.`,
    };
  }

  const base = { productId: product.id, productName: product.name };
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

export async function askStoreAction(rawInput: unknown): Promise<ActionResult<AiAskResult>> {
  try {
    const parsed = aiAskInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Pergunta inválida.';
      throw new ValidationError(message, [{ issues: z.treeifyError(parsed.error) }]);
    }
    const { task, facts, session, store } = await insightContext();
    const allowed = actionPermissions(session.tenantRole, store.entitlement);
    const canAct = allowed.availability || allowed.catalog || allowed.promotions;
    const prompt = buildAskPrompt(facts.text, parsed.data, { actions: canAct });
    const result = await runAiTextTask(task, 'insights.ask', {
      messages: [{ role: 'system', content: prompt.system }, ...prompt.messages],
      maxTokens: prompt.maxTokens,
      temperature: prompt.temperature,
    });

    const { text: raw, intent } = extractActionTag(result.text);
    const resolved =
      intent && canAct
        ? await resolveProposal(
            intent,
            parsed.data.question,
            { tenantId: session.tenantId, storeId: store.id },
            allowed,
          )
        : { proposal: null, note: null };
    const answer = finish(result, resolved.note ? `${raw}\n\n${resolved.note}` : raw);
    return actionSuccess({ ...answer, action: resolved.proposal });
  } catch (error) {
    return actionError(error);
  }
}
