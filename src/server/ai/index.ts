import 'server-only';

import { getAiBinding, readAiConfig, type AiConfig } from './config';
import { OpenAiCompatibleProvider } from './providers/openai-compatible';
import { WorkersAiProvider } from './providers/workers-ai';
import type { AiProvider } from './types';

export { readAiConfig, type AiConfig } from './config';
export { AiProviderError, type AiProvider, type AiTextRequest, type AiTextResult } from './types';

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
