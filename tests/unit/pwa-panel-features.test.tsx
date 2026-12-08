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

  it('mostra capturas reais do Painel e da Cozinha na instalação, no tamanho declarado', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const webpSize = (src: string) => {
      // WebP com perdas (bloco VP8): largura e altura em 14 bits após o código 9d 01 2a.
      const bytes = readFileSync(join(process.cwd(), 'public', src));
      expect(bytes.toString('ascii', 12, 16)).toBe('VP8 ');
      return `${bytes.readUInt16LE(26) & 0x3fff}x${bytes.readUInt16LE(28) & 0x3fff}`;
    };

    for (const app of ['painel', 'cozinha'] as const) {
      const shots = buildPanelManifest(app).screenshots ?? [];
      expect(shots.map((shot) => shot.form_factor).sort()).toEqual(['narrow', 'wide']);
      for (const shot of shots) {
        expect(shot.label).toBeTruthy();
        expect(shot.type).toBe('image/webp');
        expect(webpSize(shot.src)).toBe(shot.sizes);
      }
    }
    expect(buildPanelManifest('admin').screenshots).toBeUndefined();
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
