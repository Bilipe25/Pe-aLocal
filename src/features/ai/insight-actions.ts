'use server';

import { z } from 'zod';

import {
  aiAskInputSchema,
  buildAskPrompt,
  buildDailySummaryPrompt,
  cleanChatOutput,
  hasActivityToSummarize,
  type StoreInsightPrompt,
} from '@/domain/ai/store-insights';
import { actionError, actionSuccess, ValidationError, type ActionResult } from '@/server/errors';
import { hasTenantPermission, Permission } from '@/server/permissions';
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
  return { task, facts };
}

async function run(task: AiTaskContext, feature: string, prompt: StoreInsightPrompt) {
  const result = await runAiTextTask(task, feature, {
    messages: [{ role: 'system', content: prompt.system }, ...prompt.messages],
    maxTokens: prompt.maxTokens,
    temperature: prompt.temperature,
  });
  const text = cleanChatOutput(result.text);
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

export async function askStoreAction(rawInput: unknown): Promise<ActionResult<AiInsightResult>> {
  try {
    const parsed = aiAskInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Pergunta inválida.';
      throw new ValidationError(message, [{ issues: z.treeifyError(parsed.error) }]);
    }
    const { task, facts } = await insightContext();
    return actionSuccess(await run(task, 'insights.ask', buildAskPrompt(facts.text, parsed.data)));
  } catch (error) {
    return actionError(error);
  }
}
