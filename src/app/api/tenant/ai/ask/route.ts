import { feedbackExcerpt } from '@/domain/ai/feedback';
import { aiRequestContext, boundedBody } from '@/server/services/ai-request';
import { Permission } from '@/server/permissions';
import { z } from 'zod';

import { extractActionTags, type AssistantActionProposal } from '@/domain/ai/assistant-actions';
import { visibleStreamText } from '@/domain/ai/chat-format';
import { aiAskInputSchema, buildAskPrompt, cleanChatOutput } from '@/domain/ai/store-insights';
import { isDuplicateMemory, normalizeMemoryText } from '@/domain/ai/store-memory';
import { toolPromptRules, toolStatusLabel } from '@/domain/ai/store-tools';
import { businessDate } from '@/features/stores/next-business-day';
import { AuthorizationError, DomainError, errorToResponse, ValidationError } from '@/server/errors';
import { saveCachedAnswer } from '@/server/services/ai-answer-cache.service';
import {
  sha256,
  checkAiRate,
  streamAiTextTask,
  TOOL_STATUS_PREFIX,
} from '@/server/services/ai-assistant.service';
import { loadInsightContext, resolveProposal } from '@/server/services/ai-insights.service';
import { listStoreMemories } from '@/server/services/ai-memory.service';
import { STORE_FACTS_TTL_SECONDS } from '@/server/services/ai-store-facts.service';
import { createStoreToolbox } from '@/server/services/ai-store-tools.service';

/**
 * "Pergunte à sua loja" com a resposta aparecendo enquanto é escrita.
 *
 * Responde em NDJSON (uma linha JSON por evento):
 *  - { type: 'delta', text }  texto visível até agora (sem a etiqueta de ação);
 *  - { type: 'status', text }  aviso enquanto uma consulta (ferramenta) roda;
 *  - { type: 'done', text, actions, quota, cached }  resposta final conferida;
 *  - { type: 'error', message }  falha depois que a resposta começou.
 * Erros antes de começar (login, cota, limite) voltam como JSON com status HTTP.
 */
export async function POST(request: Request) {
  try {
    // Só o próprio painel chama esta rota (proteção contra outro site postar).
    const origin = request.headers.get('origin');
    if (!origin || new URL(origin).host !== new URL(request.url).host) {
      throw new AuthorizationError('Origem não permitida.');
    }

    const context = await aiRequestContext(request, Permission.VIEW_BASIC_REPORTS);
    await checkAiRate(context.session.userId);
    const parsed = aiAskInputSchema.safeParse(
      await (await boundedBody(request, 104857)).json().catch(() => null),
    );
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Pergunta inválida.';
      throw new ValidationError(message, [{ issues: z.treeifyError(parsed.error) }]);
    }
    const input = parsed.data;

    const { task, facts, allowed, factsContext } = await loadInsightContext(context);
    const canAct = Object.values(allowed).some(Boolean);
    const memories = await listStoreMemories(task.tenantId, task.storeId);
    const today = businessDate(factsContext.schedule, new Date());
    const prompt = buildAskPrompt(facts.text, input, {
      actions: canAct,
      toolRules: toolPromptRules(today, factsContext.advanced),
      memories: memories.map((memory) => memory.text),
    });
    const iterator = streamAiTextTask(
      { ...task, rateChecked: true },
      'insights.ask',
      {
        messages: [{ role: 'system', content: prompt.system }, ...prompt.messages],
        maxTokens: prompt.maxTokens,
        temperature: prompt.temperature,
        // Prompt longo + ferramentas: o modelo demora mais para começar.
        timeoutMs: 30_000,
      },
      // A resposta vale enquanto a ficha da loja for a mesma.
      { cacheTtlSeconds: STORE_FACTS_TTL_SECONDS, tools: createStoreToolbox(factsContext) },
    );

    // O primeiro pedaço sai antes da resposta HTTP: cota, limite e falha total
    // do provedor viram erro normal (com status), não um stream quebrado.
    const first = await iterator.next();
    const encoder = new TextEncoder();
    let cancelled = false;

    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: Record<string, unknown>) => {
          if (cancelled) return;
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };
        try {
          let raw = '';
          let step = first;
          while (!step.done) {
            if (step.value.startsWith(TOOL_STATUS_PREFIX)) {
              send({
                type: 'status',
                text: toolStatusLabel(step.value.slice(TOOL_STATUS_PREFIX.length)),
              });
              step = await iterator.next();
              continue;
            }
            raw += step.value;
            send({ type: 'delta', text: visibleStreamText(raw) });
            // Se o lojista parar, a resposta termina aqui no servidor mesmo
            // assim: o uso fica registrado e a resposta, guardada.
            step = await iterator.next();
          }

          const { text: answer, intents } = extractActionTags(step.value.text);
          const actions: AssistantActionProposal[] = [];
          const notes: string[] = [];
          if (canAct) {
            for (const intent of intents) {
              // Já anotado: não propõe de novo (o modelo às vezes repete a etiqueta).
              if (
                intent.kind === 'REMEMBER' &&
                isDuplicateMemory(
                  normalizeMemoryText(intent.target),
                  memories.map((memory) => memory.text),
                )
              ) {
                continue;
              }
              const resolved = await resolveProposal(
                intent,
                input.question,
                { tenantId: task.tenantId, storeId: task.storeId },
                allowed,
              );
              if (resolved.proposal) actions.push(resolved.proposal);
              if (resolved.note && !notes.includes(resolved.note)) notes.push(resolved.note);
            }
          }
          const text = cleanChatOutput([answer, ...notes].filter(Boolean).join('\n\n'));
          const finalText =
            text || 'A IA não trouxe uma resposta útil. Tente perguntar de outro jeito.';
          const receipt =
            'feedback:' +
            (await sha256(
              JSON.stringify([
                task.userId,
                step.value.cacheKey,
                input.question.trim(),
                feedbackExcerpt(finalText),
              ]),
            ));
          await saveCachedAnswer({
            ...task,
            key: receipt,
            feature: 'feedback',
            text: step.value.cacheKey,
            ttlSeconds: 43200,
          });
          send({
            type: 'done',
            text: finalText,
            actions,
            quota: step.value.quota,
            cached: step.value.cached,
            answerKey: step.value.cacheKey,
          });
        } catch (error) {
          if (!(error instanceof DomainError)) console.error('[AI_ASK_STREAM_ERROR]', error);
          send({
            type: 'error',
            message:
              error instanceof DomainError
                ? error.message
                : 'O assistente de IA não respondeu agora. Tente de novo em alguns instantes.',
          });
        } finally {
          if (!cancelled) controller.close();
        }
      },
      cancel() {
        cancelled = true;
      },
    });

    return new Response(body, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return errorToResponse(error);
  }
}
