'use client';

import { useAiScope } from './scope';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { VOICE_MAX_SECONDS, VOICE_SAMPLE_RATE } from '@/domain/ai/voice';
import { encodeWav } from '@/features/ai/wav';

export type VoiceState = 'idle' | 'recording' | 'transcribing';

const noopSubscribe = () => () => undefined;

function voiceSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

/**
 * Áudio gravado → WAV 16 kHz mono (formato que todo modelo de voz aceita e
 * pequeno: ~32 KB por segundo). A duração é limitada antes do envio.
 */
async function toWav(blob: Blob): Promise<Blob> {
  const AudioContextClass =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass || typeof OfflineAudioContext === 'undefined')
    throw new Error('Conversão de áudio indisponível.');
  const context = new AudioContextClass();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const length = Math.min(
      VOICE_MAX_SECONDS * VOICE_SAMPLE_RATE,
      Math.max(1, Math.ceil(decoded.duration * VOICE_SAMPLE_RATE)),
    );
    const offline = new OfflineAudioContext(1, length, VOICE_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return new Blob([encodeWav(rendered.getChannelData(0), VOICE_SAMPLE_RATE)], {
      type: 'audio/wav',
    });
  } catch {
    throw new Error('Não foi possível converter o áudio.');
  } finally {
    void context.close().catch(() => undefined);
  }
}

async function transcribe(storeId: string, audio: Blob, signal: AbortSignal) {
  const response = await fetch('/api/tenant/ai/transcribe', {
    method: 'POST',
    headers: { 'x-store-id': storeId, 'Content-Type': audio.type || 'audio/webm' },
    body: audio,
    signal,
  });
  const data = (await response.json().catch(() => null)) as {
    text?: string;
    message?: string;
  } | null;
  if (!response.ok) throw new Error(data?.message ?? 'Não deu para entender o áudio.');
  return data?.text ?? '';
}

/**
 * Ditado por voz: grava até 30 s, transforma em texto no servidor e entrega
 * em `onText`. Sem permissão de microfone ou sem fala, avisa em `onError`.
 */
export function useVoiceInput({
  onText,
  onError,
}: {
  onText: (text: string) => void;
  onError: (message: string) => void;
}) {
  const { storeId } = useAiScope();
  const generation = useRef(0);
  const supported = useSyncExternalStore(noopSubscribe, voiceSupported, () => false);
  const [state, setState] = useState<VoiceState>('idle');
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timersRef = useRef<number[]>([]);
  const cancelledRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const callbacksRef = useRef({ onText, onError });
  useEffect(() => {
    callbacksRef.current = { onText, onError };
  }, [onError, onText]);

  const release = useCallback(() => {
    for (const timer of timersRef.current) window.clearTimeout(timer);
    timersRef.current = [];
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    recorderRef.current = null;
  }, []);

  useEffect(
    () => () => {
      generation.current++;
      cancelledRef.current = true;
      abortRef.current?.abort();
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      release();
    },
    [release],
  );

  const stop = useCallback(() => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  const cancel = useCallback(() => {
    generation.current++;
    cancelledRef.current = true;
    abortRef.current?.abort();
    stop();
    release();
    setState('idle');
  }, [release, stop]);

  const start = useCallback(async () => {
    if (state !== 'idle' || !supported) return;
    const token = ++generation.current;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      callbacksRef.current.onError(
        'Permita o uso do microfone no navegador para ditar a pergunta.',
      );
      return;
    }
    if (token !== generation.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    streamRef.current = stream;
    chunksRef.current = [];
    cancelledRef.current = false;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch {
      release();
      callbacksRef.current.onError('Gravação indisponível.');
      return;
    }
    recorderRef.current = recorder;
    recorder.ondataavailable = (event) => {
      if (token === generation.current && event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = async () => {
      if (token !== generation.current) return;
      const type = recorder.mimeType || 'audio/webm';
      release();
      if (cancelledRef.current || token !== generation.current) return;
      setState('transcribing');
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const wav = await toWav(new Blob(chunksRef.current, { type }));
        const text = await transcribe(storeId, wav, controller.signal);
        if (cancelledRef.current || token !== generation.current) return;
        if (text.trim()) callbacksRef.current.onText(text.trim());
        else callbacksRef.current.onError('Não ouvi nada. Fale mais perto do celular.');
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          callbacksRef.current.onError(
            error instanceof Error ? error.message : 'Não deu para entender o áudio.',
          );
        }
      } finally {
        if (token === generation.current) abortRef.current = null;
        if (token === generation.current && !cancelledRef.current) setState('idle');
      }
    };
    try {
      recorder.start();
    } catch {
      release();
      callbacksRef.current.onError('Não foi possível iniciar o microfone.');
      return;
    }
    setSeconds(0);
    setState('recording');
    const startedAt = Date.now();
    const tick = () => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      setSeconds(elapsed);
      if (elapsed >= VOICE_MAX_SECONDS) {
        stop();
        return;
      }
      timersRef.current.push(window.setTimeout(tick, 250));
    };
    timersRef.current.push(window.setTimeout(tick, 250));
  }, [release, state, stop, supported, storeId]);

  return { supported, state, seconds, start, stop, cancel };
}
