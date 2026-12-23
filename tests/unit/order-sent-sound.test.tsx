import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OrderSentCheck } from '@/components/storefront/order-sent-check';
import {
  prepareOrderSentSound,
  resetOrderSentSoundForTests,
} from '@/features/storefront/order-sent-sound';

const start = vi.fn();
const contexts: FakeAudioContext[] = [];

class FakeAudioContext {
  destination = {};
  resume = vi.fn(async () => undefined);
  suspend = vi.fn(async () => undefined);
  decodeAudioData = vi.fn(async () => ({ duration: 1.4 }));
  createBufferSource = () => ({ connect: vi.fn(), start, buffer: null, onended: null });
  constructor() {
    contexts.push(this);
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
let stop: () => void;

beforeEach(() => {
  vi.clearAllMocks();
  contexts.length = 0;
  resetOrderSentSoundForTests();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(new ArrayBuffer(8))),
  );
  stop = prepareOrderSentSound();
});

afterEach(() => {
  stop();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('som de pedido enviado', () => {
  it('só baixa depois de um toque e espera em pausa', async () => {
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(document.body);
    fireEvent.click(document.body);
    await settle();
    expect(fetch).toHaveBeenCalledOnce();
    expect(contexts).toHaveLength(1);
    expect(contexts[0]!.suspend).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });

  it('toca uma vez quando o visto aparece', async () => {
    fireEvent.click(document.body);
    await settle();
    render(<OrderSentCheck />);
    render(<OrderSentCheck />);
    await settle();
    expect(start).toHaveBeenCalledOnce();
  });

  it('fica em silêncio sem toque antes ou com a tela escondida', async () => {
    render(<OrderSentCheck />);
    await settle();
    fireEvent.click(document.body);
    await settle();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    render(<OrderSentCheck />);
    await settle();
    expect(start).not.toHaveBeenCalled();
  });

  it('se o som falhar, a confirmação segue e o próximo toque tenta de novo', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(document.body);
    await settle();
    const { container } = render(<OrderSentCheck />);
    await settle();
    expect(container.querySelector('svg')).toBeInTheDocument();
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(document.body);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
