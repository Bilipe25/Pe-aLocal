import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getTurnstileToken } from '@/lib/turnstile-client';

describe('Turnstile no navegador', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site-test');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    delete window.turnstile;
    document.head.querySelectorAll('script[src*="turnstile"]').forEach((script) => script.remove());
  });

  it('tenta carregar outro script se o primeiro não respondeu', async () => {
    const container = document.createElement('div');
    const first = getTurnstileToken(container, 'self-signup');
    const failure = expect(first).rejects.toThrow('carregar a verificação');
    const script = document.head.querySelector('script[src*="turnstile"]');
    expect(script).toBeTruthy();
    await vi.advanceTimersByTimeAsync(15_000);
    await failure;
    expect(script?.isConnected).toBe(false);
    const next = getTurnstileToken(container, 'self-signup');
    window.turnstile = {
      render: (_, options) => {
        setTimeout(() => options.callback('new-token'), 5);
        return 'widget-2';
      },
      remove: vi.fn(),
    };
    document.head.querySelector('script[src*="turnstile"]')!.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(10);
    await expect(next).resolves.toBe('new-token');
    expect(window.turnstile.remove).toHaveBeenCalledWith('widget-2');
  });

  it('remove um desafio sem resposta e não fornece token', async () => {
    window.turnstile = { render: () => 'widget-1', remove: vi.fn() };
    const first = getTurnstileToken(document.createElement('div'), 'self-signup');
    const failure = expect(first).rejects.toThrow('demorou demais');
    await vi.advanceTimersByTimeAsync(30_010);
    await failure;
    expect(window.turnstile.remove).toHaveBeenCalledWith('widget-1');
  });
});
