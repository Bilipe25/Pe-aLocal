import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InstallAppButton, isIosSafariLike } from '@/components/pwa/install-app-button';
import { useScreenWakeLock } from '@/hooks/use-screen-wake-lock';
import { buildPanelManifest } from '@/lib/pwa/manifest';

describe('recursos de app dos painéis', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('expõe atalhos do painel e do admin e reaproveita a janela aberta', () => {
    const painel = buildPanelManifest('painel');
    expect(painel.shortcuts?.map((shortcut) => shortcut.url)).toEqual([
      '/dashboard/orders',
      '/dashboard/pos',
      '/dashboard/catalog',
    ]);
    for (const shortcut of painel.shortcuts ?? []) {
      expect(shortcut.url.startsWith(painel.scope!)).toBe(true);
    }
    expect(painel.launch_handler).toEqual({ client_mode: ['navigate-existing', 'auto'] });
    expect(buildPanelManifest('cozinha').shortcuts).toBeUndefined();
    expect(buildPanelManifest('admin').shortcuts?.map((shortcut) => shortcut.url)).toEqual([
      '/admin/tenants',
      '/admin/audit',
    ]);
  });

  it('reconhece iPhone e iPad (inclusive iPadOS como Mac com toque)', () => {
    expect(isIosSafariLike('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true);
    expect(isIosSafariLike('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true);
    expect(isIosSafariLike('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false);
    expect(isIosSafariLike('Mozilla/5.0 (Linux; Android 15)', 5)).toBe(false);
  });

  it('usa o prompt nativo do navegador quando ele está disponível', async () => {
    render(<InstallAppButton appName="Painel" />);
    expect(screen.queryByRole('button', { name: /Instalar app/ })).toBeNull();

    const prompt = vi.fn(async () => undefined);
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Instalar app Painel' }));
    });
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /Instalar app/ })).toBeNull();
  });

  it('mantém a tela acesa e volta a travar quando a página reaparece', async () => {
    const release = vi.fn(async () => undefined);
    const request = vi.fn(async () => ({ release, released: false }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });

    const { unmount } = renderHook(() => useScreenWakeLock());
    await act(async () => undefined);
    expect(request).toHaveBeenCalledWith('screen');

    unmount();
    expect(release).toHaveBeenCalled();
  });
});
