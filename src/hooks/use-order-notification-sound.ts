'use client';

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';

import { withTimeout } from '@/lib/with-timeout';

const STORAGE_PREFIX = 'pedidolocal:order-sound:v1';
/** Sem um toque na tela, o navegador deixa `resume()` pendente para sempre, sem dar erro. */
const AUDIO_RESUME_TIMEOUT_MS = 1_500;
export const SOUND_BLOCKED_MESSAGE =
  'O som está bloqueado pelo navegador. Toque em qualquer lugar da tela para ligar.';
let audioContext: AudioContext | null = null;

function storageKey(scope: string) {
  return `${STORAGE_PREFIX}:${scope}`;
}

export function readOrderSoundPreference(storage: Pick<Storage, 'getItem'>, scope: string) {
  return storage.getItem(storageKey(scope)) === 'enabled';
}

export function writeOrderSoundPreference(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  scope: string,
  enabled: boolean,
) {
  if (enabled) storage.setItem(storageKey(scope), 'enabled');
  else storage.removeItem(storageKey(scope));
}

function getAudioContext() {
  if (audioContext) return audioContext;
  const AudioContextClass =
    window.AudioContext ??
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) throw new Error('Áudio não suportado.');
  audioContext = new AudioContextClass();
  return audioContext;
}

async function ensureAudioReady() {
  const context = getAudioContext();
  if (context.state !== 'running') await withTimeout(context.resume(), AUDIO_RESUME_TIMEOUT_MS);
  if (context.state !== 'running') throw new Error('Áudio bloqueado.');
  return context;
}

function tone(
  context: AudioContext,
  frequency: number,
  startsAt: number,
  duration: number,
  volume = 0.08,
) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(frequency, startsAt);
  gain.gain.setValueAtTime(0.0001, startsAt);
  gain.gain.exponentialRampToValueAtTime(volume, startsAt + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startsAt + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(startsAt);
  oscillator.stop(startsAt + duration + 0.02);
}

function playChime(context: AudioContext, strong: boolean) {
  const now = context.currentTime;
  if (strong) {
    // Duas chamadas de três notas, cerca de 1,2 s: precisa vencer exaustor e chapa.
    for (const start of [now, now + 0.6]) {
      tone(context, 659.25, start, 0.16, 0.6);
      tone(context, 880, start + 0.15, 0.16, 0.6);
      tone(context, 1174.66, start + 0.3, 0.26, 0.6);
    }
    return;
  }
  tone(context, 659.25, now, 0.12);
  tone(context, 880, now + 0.11, 0.17);
}

/**
 * `warnWhenBlocked`: confere o áudio ao abrir e ao voltar para a tela, em vez de só
 * descobrir o bloqueio quando chega um pedido (telas que ficam sozinhas, como a cozinha).
 * `strong`: aviso mais alto e longo, para ambiente barulhento.
 */
export function useOrderNotificationSound(
  scope: string,
  { warnWhenBlocked = false, strong = false }: { warnWhenBlocked?: boolean; strong?: boolean } = {},
) {
  const [memoryPreference, setMemoryPreference] = useState<{
    scope: string;
    enabled: boolean;
  } | null>(null);
  const [isActivating, setIsActivating] = useState(false);
  const [soundError, setSoundError] = useState<{ scope: string; message: string } | null>(null);
  const persistedEnabled = useSyncExternalStore(
    (onChange) => {
      const storageChanged = (event: StorageEvent) => {
        if (event.key === storageKey(scope)) onChange();
      };
      window.addEventListener('storage', storageChanged);
      window.addEventListener('pedidolocal-order-sound', onChange);
      return () => {
        window.removeEventListener('storage', storageChanged);
        window.removeEventListener('pedidolocal-order-sound', onChange);
      };
    },
    () => {
      try {
        return readOrderSoundPreference(window.localStorage, scope);
      } catch {
        return false;
      }
    },
    () => false,
  );
  const enabled = memoryPreference?.scope === scope ? memoryPreference.enabled : persistedEnabled;
  const error = soundError?.scope === scope ? soundError.message : null;
  const blocked = enabled && Boolean(error);
  const unlockedAtRef = useRef(Number.NEGATIVE_INFINITY);

  function persistPreference(nextEnabled: boolean) {
    try {
      writeOrderSoundPreference(window.localStorage, scope, nextEnabled);
      setMemoryPreference(null);
      window.dispatchEvent(new Event('pedidolocal-order-sound'));
    } catch {
      setMemoryPreference({ scope, enabled: nextEnabled });
    }
  }

  /** Toca uma vez por toque: o mesmo gesto chega como `pointerdown`, `pointerup` e clique. */
  function chimeOnUnlock(context: AudioContext) {
    if (performance.now() - unlockedAtRef.current < 1_000) return;
    unlockedAtRef.current = performance.now();
    playChime(context, strong);
  }

  const unlock = useEffectEvent(async () => {
    if (audioContext?.state === 'running' && !blocked) return;
    const wasBlocked = blocked;
    try {
      const context = await ensureAudioReady();
      setSoundError(null);
      // O aviso sonoro mostra a quem está na tela que o som voltou.
      if (wasBlocked) chimeOnUnlock(context);
    } catch {
      setSoundError({ scope, message: SOUND_BLOCKED_MESSAGE });
    }
  });

  useEffect(() => {
    if (!enabled) return;
    const onGesture = () => void unlock();
    // Em tela de toque, só o fim do toque libera o áudio; `pointerdown` não basta.
    const events = ['pointerdown', 'pointerup', 'keydown'] as const;
    for (const event of events) window.addEventListener(event, onGesture);
    return () => {
      for (const event of events) window.removeEventListener(event, onGesture);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !warnWhenBlocked) return;
    let active = true;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      ensureAudioReady().then(
        () => active && setSoundError(null),
        () => active && setSoundError({ scope, message: SOUND_BLOCKED_MESSAGE }),
      );
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', check);
    };
  }, [enabled, scope, warnWhenBlocked]);

  async function toggle() {
    // Este mesmo toque acabou de liberar o som bloqueado: não é um pedido para desligar.
    if (enabled && performance.now() - unlockedAtRef.current < 1_000) return;
    if (enabled && !error) {
      persistPreference(false);
      setSoundError(null);
      return;
    }

    setIsActivating(true);
    try {
      const context = await ensureAudioReady();
      if (enabled) chimeOnUnlock(context);
      else playChime(context, strong);
      persistPreference(true);
      setSoundError(null);
    } catch {
      persistPreference(false);
      setSoundError({ scope, message: 'Não foi possível ativar o som neste navegador.' });
    } finally {
      setIsActivating(false);
    }
  }

  async function play() {
    if (!enabled) return false;
    try {
      const context = await ensureAudioReady();
      playChime(context, strong);
      setSoundError(null);
      return true;
    } catch {
      setSoundError({ scope, message: SOUND_BLOCKED_MESSAGE });
      return false;
    }
  }

  return { enabled, blocked, isActivating, error, toggle, play };
}
