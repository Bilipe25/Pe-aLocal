// =============================================================================
// Ditado por voz para o assistente: o lojista fala ("pausa a batata") e o
// texto vira a pergunta do chat. Regras puras (sem servidor nem navegador).
// =============================================================================

/** Fala mais longa que isso é cortada na gravação. */
export const VOICE_MAX_SECONDS = 30;
/** WAV 16 kHz mono 16 bits = 32 KB/s; folga para o cabeçalho. */
export const VOICE_SAMPLE_RATE = 16_000;
export const VOICE_MAX_BYTES = VOICE_MAX_SECONDS * VOICE_SAMPLE_RATE * 2 + 4096;
/** Menos que isso não tem fala que valha mandar. */
export const VOICE_MIN_BYTES = 4_000;

/** Whisper turbo cobra ~46,63 neurons por minuto de áudio. */
export function estimateVoiceNeurons(bytes: number) {
  const seconds = Math.max(1, bytes / (VOICE_SAMPLE_RATE * 2));
  return Math.ceil((seconds / 60) * 46.63);
}

/**
 * Frases que o Whisper inventa em silêncio ou ruído (vêm das legendas com que
 * ele foi treinado). Se o texto for só isso, não houve fala.
 */
const HALLUCINATIONS = [
  /legendas? (pela|por) comunidade amara\.org/gi,
  /legendado por .*/gi,
  /obrigad[oa] por assistir!?/gi,
  /inscreva-se no canal!?/gi,
  /tchau,? tchau!?/gi,
  /^\s*\[.*?\]\s*$/g,
  /♪+/g,
];

export function cleanTranscript(raw: string) {
  let text = raw.replace(/\s+/g, ' ').trim();
  for (const pattern of HALLUCINATIONS) text = text.replace(pattern, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  // Sobra de pontuação solta não é fala.
  if (!/[\p{L}\p{N}]/u.test(text)) return '';
  return text.slice(0, 500);
}

/**
 * Contexto que ajuda o Whisper a acertar nomes de produtos ("X-Bacon", "açaí
 * 500 ml") e o tipo de pedido feito ao assistente.
 */
export function buildVoicePrompt(productNames: string[]) {
  const names = [...new Set(productNames.map((name) => name.trim()).filter(Boolean))]
    .slice(0, 25)
    .join(', ');
  const base =
    'Pergunta ou pedido ao assistente de um restaurante: vendas, pedidos, cardápio, pausar ou voltar produto, preço.';
  return (names ? `${base} Produtos: ${names}.` : base).slice(0, 600);
}
