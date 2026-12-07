import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCartQuote } from '@/hooks/use-cart-quote';
import { useCheckoutQuote } from '@/hooks/use-checkout-quote';
import type { CheckoutQuoteDto } from '@/types/storefront';

const items = [
  {
    id: 'line',
    productId: 'product',
    productName: 'Produto',
    basePrice: 1000,
    unitPrice: 1000,
    quantity: 1,
    notes: '',
    selectedOptions: [],
  },
];
const input = {
  modality: 'PICKUP' as const,
  items: [{ lineId: 'line', productId: 'product', quantity: 1, notes: '', optionIds: [] }],
};
const hooks: Record<string, () => { quote: CheckoutQuoteDto | null }> = {
  sacola: function useSacola() {
    return useCartQuote({ storeSlug: 'loja', items, revision: 1, modality: 'PICKUP' });
  },
  checkout: function useCheckout() {
    return useCheckoutQuote({ storeSlug: 'loja', input, debounceMs: 0 });
  },
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async () => ({ ok: true, json: async () => ({ total: 1000 }) })),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(Object.entries(hooks))('revalidação da %s', (_name, useQuote) => {
  it('uma resposta antiga não substitui os valores obtidos na retomada', async () => {
    let resolveOld!: (reply: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveOld = resolve;
        }),
    );
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ total: 2000 }));
    const { result } = renderHook(useQuote);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.quote?.total).toBe(2000);
    await act(async () => {
      resolveOld(Response.json({ total: 1000 }));
    });
    expect(result.current.quote?.total).toBe(2000);
  });

  it('atualiza ao retomar e agrupa os eventos de foco/visibilidade', async () => {
    renderHook(useQuote);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  it('revalida a cada minuto somente enquanto a página está visível', async () => {
    renderHook(useQuote);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_001);
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_001);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('revalida no retorno pelo histórico e remove listeners ao desmontar', async () => {
    const { unmount } = renderHook(useQuote);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_001);
      window.dispatchEvent(new Event('focus'));
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('recarga de fundo da sacola', () => {
  function useSacolaComStatus() {
    return useCartQuote({ storeSlug: 'loja', items, revision: 1, modality: 'PICKUP' });
  }

  it('mantém valores e status enquanto recarrega ao voltar o foco', async () => {
    const { result } = renderHook(useSacolaComStatus);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.status).toBe('success');

    let resolveRefresh!: (reply: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    // O botão de checkout depende de status 'success': não pode piscar no toque.
    expect(result.current.status).toBe('success');
    expect(result.current.quote?.total).toBe(1000);

    await act(async () => {
      resolveRefresh(Response.json({ total: 1500 }));
    });
    expect(result.current.quote?.total).toBe(1500);
  });

  it('falha na recarga de fundo não apaga os valores', async () => {
    const { result } = renderHook(useSacolaComStatus);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.status).toBe('success');
    expect(result.current.quote?.total).toBe(1000);
  });

  it('tentar de novo após erro mostra o carregamento', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(useSacolaComStatus);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.status).toBe('error');
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.status).toBe('success');
  });
});
