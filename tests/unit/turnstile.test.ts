import { afterEach, describe, expect, it, vi } from 'vitest';

import { isTurnstileEnabled, verifyTurnstileToken } from '@/server/security/turnstile';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Cloudflare Turnstile no envio de código', () => {
  it('fica desligado e não bloqueia sem a chave secreta', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(isTurnstileEnabled()).toBe(false);
    await expect(verifyTurnstileToken({ token: undefined })).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('com a chave, exige token e confere a ação na Cloudflare', async () => {
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret-test');
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ success: true, action: 'consumer-verification' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(verifyTurnstileToken({ token: undefined })).resolves.toBe(false);
    await expect(
      verifyTurnstileToken({
        token: 'token-a',
        remoteIp: '203.0.113.7',
        expectedAction: 'consumer-verification',
      }),
    ).resolves.toBe(true);
    const body = fetchMock.mock.calls[0]![1].body as FormData;
    expect(body.get('secret')).toBe('secret-test');
    expect(body.get('response')).toBe('token-a');
    expect(body.get('remoteip')).toBe('203.0.113.7');

    fetchMock.mockResolvedValueOnce(Response.json({ success: true, action: 'other' }));
    await expect(
      verifyTurnstileToken({ token: 'token-b', expectedAction: 'consumer-verification' }),
    ).resolves.toBe(false);
  });
});
