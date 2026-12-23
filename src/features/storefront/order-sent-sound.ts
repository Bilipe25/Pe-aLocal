import { withTimeout } from '@/lib/with-timeout';

/** Marimba subindo com um sininho de balcão no fim: acompanha o visto se desenhando. */
const soundUrl = () => new URL('./order-sent.mp3', import.meta.url).href;

/** Passou disso, o visto já se desenhou: melhor o silêncio do que um som atrasado. */
const MAX_DELAY_MS = 700;

interface ReadySound {
  context: AudioContext;
  buffer: AudioBuffer;
}

let ready: Promise<ReadySound | null> | null = null;
let lastPlayedAt = Number.NEGATIVE_INFINITY;

async function unlock(): Promise<ReadySound | null> {
  try {
    // No iPhone: respeita o modo silencioso e não interrompe a música do cliente.
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    if (audioSession) audioSession.type = 'ambient';
    const context = new AudioContext();
    // Precisa acontecer dentro do toque; depois fica em pausa até o pedido sair.
    const resumed = context.resume();
    const response = await fetch(soundUrl());
    if (!response.ok) throw new Error('Som indisponível.');
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    await resumed;
    await context.suspend();
    return { context, buffer };
  } catch {
    // O som é um detalhe: o próximo toque tenta de novo.
    ready = null;
    return null;
  }
}

/**
 * O navegador só libera som depois de um toque, e a confirmação chega segundos depois
 * dele. Use nas telas de onde o pedido sai; nada é baixado antes do primeiro toque.
 */
export function prepareOrderSentSound() {
  const onClick = () => {
    if (typeof AudioContext !== 'undefined') ready ??= unlock();
  };
  window.addEventListener('click', onClick, true);
  return () => window.removeEventListener('click', onClick, true);
}

/** Toca uma vez. Sem toque antes, com a tela escondida ou se atrasar, fica em silêncio. */
export async function playOrderSentSound() {
  const askedAt = performance.now();
  if (!ready || document.hidden || askedAt - lastPlayedAt < 3_000) return;
  lastPlayedAt = askedAt;
  try {
    const sound = await ready;
    if (!sound) return;
    const { context, buffer } = sound;
    if (performance.now() - askedAt > MAX_DELAY_MS) return;
    await withTimeout(context.resume(), MAX_DELAY_MS);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => void context.suspend().catch(() => undefined);
    source.start();
  } catch {
    // Sem som, a tela e a vibração já confirmam o pedido.
  }
}

export function resetOrderSentSoundForTests() {
  ready = null;
  lastPlayedAt = Number.NEGATIVE_INFINITY;
}
