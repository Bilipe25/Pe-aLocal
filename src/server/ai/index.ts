import 'server-only';

import { getAiBinding, readAiConfig, type AiConfig } from './config';
import { OpenAiCompatibleProvider } from './providers/openai-compatible';
import { WorkersAiProvider } from './providers/workers-ai';
import type { AiProvider } from './types';

export { readAiConfig, type AiConfig } from './config';
export {
  AiProviderError,
  type AiChatMessage,
  type AiProvider,
  type AiTextRequest,
  type AiTextResult,
  type AiToolCall,
  type AiToolDefinition,
  type AiTranscriptionResult,
} from './types';

/** Provedor configurado, ou `null` se a IA estiver desligada ou sem credenciais. */
export function getAiProvider(config: AiConfig = readAiConfig()): AiProvider | null {
  if (config.provider === 'workers-ai') {
    const binding = getAiBinding();
    return binding ? new WorkersAiProvider(binding, config.textModel, config.gatewayId) : null;
  }
  if (config.provider === 'openai-compatible' && config.openAiCompatible) {
    return new OpenAiCompatibleProvider(
      config.openAiCompatible.baseUrl,
      config.openAiCompatible.apiKey,
      config.textModel,
    );
  }
  return null;
}

/**
 * Reserva paga: só existe quando o principal é o Workers AI e há chave e
 * modelo de um provedor compatível com OpenAI (OpenAI, Gemini, Groq…).
 */
export function getAiFallbackProvider(config: AiConfig = readAiConfig()): AiProvider | null {
  if (config.provider !== 'workers-ai' || !config.fallbackModel || !config.openAiCompatible) {
    return null;
  }
  return new OpenAiCompatibleProvider(
    config.openAiCompatible.baseUrl,
    config.openAiCompatible.apiKey,
    config.fallbackModel,
  );
}

/**
 * Texto de um PDF pela conversão do Workers AI (sem gastar neurons em PDF com
 * texto). `null` quando o binding não existe neste ambiente.
 */
export async function extractPdfText(bytes: ArrayBuffer, name: string): Promise<string | null> {
  if (readAiConfig().provider !== 'workers-ai') return null;
  const binding = getAiBinding();
  if (!binding) return null;
  const toMarkdown = (
    binding as unknown as {
      toMarkdown?: (
        file: { name: string; blob: Blob },
        options?: unknown,
      ) => Promise<{ data?: string; format?: string } | Array<{ data?: string }>>;
    }
  ).toMarkdown;
  if (!toMarkdown) return null;
  const result = await toMarkdown.call(
    binding,
    { name, blob: new Blob([bytes], { type: 'application/pdf' }) },
    { conversionOptions: { output: { format: 'text' }, pdf: { metadata: false } } },
  );
  const item = Array.isArray(result) ? result[0] : result;
  return typeof item?.data === 'string' ? item.data : '';
}
