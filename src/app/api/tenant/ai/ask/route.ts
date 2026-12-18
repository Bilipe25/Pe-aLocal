import { z } from 'zod';

import { extractActionTags, type AssistantActionProposal } from '@/domain/ai/assistant-actions';
import { visibleStreamText } from '@/domain/ai/chat-format';
import { aiAskInputSchema, buildAskPrompt, cleanChatOutput } from '@/domain/ai/store-insights';
import { AuthorizationError, DomainError, errorToResponse, ValidationError } from '@/server/errors';
import { streamAiTextTask } from '@/server/services/ai-assistant.service';
import { loadInsightContext, resolveProposal } from '@/server/services/ai-insights.service';
import { STORE_FACTS_TTL_SECONDS } from '@/server/services/ai-store-facts.service';

/**
 * "Pergunte à sua loja" com a resposta aparecendo enquanto é escrita.
 *
 * Responde em NDJSON (uma linha JSON por evento):
 *  - { type: 'delta', text }  texto visível até agora (sem a etiqueta de ação);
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

    const parsed = aiAskInputSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Pergunta inválida.';
      throw new ValidationError(message, [{ issues: z.treeifyError(parsed.error) }]);
    }
    const input = parsed.data;

    const { task, facts, allowed } = await loadInsightContext();
    const canAct = allowed.availability || allowed.catalog || allowed.promotions;
    const prompt = buildAskPrompt(facts.text, input, { actions: canAct });
    const iterator = streamAiTextTask(
      task,
      'insights.ask',
      {
        messages: [{ role: 'system', content: prompt.system }, ...prompt.messages],
        maxTokens: prompt.maxTokens,
        temperature: prompt.temperature,
      },
      // A resposta vale enquanto a ficha da loja for a mesma.
      { cacheTtlSeconds: STORE_FACTS_TTL_SECONDS },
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
          send({
            type: 'done',
            text: text || 'A IA não trouxe uma resposta útil. Tente perguntar de outro jeito.',
            actions,
            quota: step.value.quota,
            cached: step.value.cached,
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
