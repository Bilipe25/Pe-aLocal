import fs from 'node:fs';
import path from 'node:path';

import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorefrontHero } from '@/components/storefront/storefront-hero';
import {
  toPublicStoreAvailabilityInput,
  type PublicStoreAvailabilityInput,
} from '@/features/stores/availability';
import {
  AVAILABILITY_SNAPSHOT_MAX_AGE_MS,
  useStoreAvailability,
} from '@/hooks/use-store-availability';
import { createDefaultCustomization } from '@/features/customization/domain/defaults';

const catalogPagePath = path.resolve(
  process.cwd(),
  'src/app/[storeSlug]/(tabs)/(catalog)/page.tsx',
);

// Segunda-feira, 19h em Fortaleza (UTC-3).
const MONDAY_EVENING = new Date('2026-07-20T22:00:00.000Z');

function publicInput(
  overrides: Partial<PublicStoreAvailabilityInput> = {},
): PublicStoreAvailabilityInput {
  return {
    tenantStatus: 'ACTIVE',
    storeStatus: 'OPEN',
    isActive: true,
    isReady: true,
    timeZone: 'America/Fortaleza',
    openingHours: [{ dayOfWeek: 'MONDAY', openTime: '18:00', closeTime: '23:00' }],
    scheduleExceptions: [],
    ...overrides,
  };
}

describe('página do catálogo estática', () => {
  // Ignora comentários: o que importa é o código executado.
  const source = fs
    .readFileSync(catalogPagePath, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  it('não depende de cookies, cabeçalhos nem searchParams', () => {
    expect(source).not.toMatch(/searchParams/);
    expect(source).not.toMatch(/next\/headers/);
    expect(source).not.toMatch(/cookies\(|headers\(/);
    expect(source).not.toMatch(/ConsumerRepurchaseLoader/);
    expect(source).not.toMatch(/getPublicStoreBySlug\b/);
  });

  it('declara ISR com geração sob demanda', () => {
    expect(source).toMatch(/export const revalidate = \d+;/);
    expect(source).toContain('export function generateStaticParams()');
    expect(source).toContain('getPublicStoreAvailabilityInput(store)');
  });
});

describe('entradas públicas de disponibilidade', () => {
  it('serializa datas como texto e limita as exceções a uma janela próxima', () => {
    const result = toPublicStoreAvailabilityInput(
      {
        ...publicInput(),
        scheduleExceptions: [
          {
            date: new Date('2026-01-01T00:00:00.000Z'),
            type: 'CLOSED',
            openTime: null,
            closeTime: null,
          },
          {
            date: new Date('2026-07-19T00:00:00.000Z'),
            type: 'CLOSED',
            openTime: null,
            closeTime: null,
          },
          { date: '2026-07-25', type: 'CUSTOM_HOURS', openTime: '10:00', closeTime: '14:00' },
          {
            date: new Date('2026-12-25T00:00:00.000Z'),
            type: 'CLOSED',
            openTime: null,
            closeTime: null,
          },
        ],
      },
      MONDAY_EVENING,
    );

    expect(result.scheduleExceptions).toEqual([
      { date: '2026-07-19', type: 'CLOSED', openTime: null, closeTime: null },
      { date: '2026-07-25', type: 'CUSTOM_HOURS', openTime: '10:00', closeTime: '14:00' },
    ]);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });
});

describe('useStoreAvailability', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(MONDAY_EVENING);
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('avalia o horário no navegador sem consultar o servidor quando o snapshot é recente', () => {
    const options = {
      storeSlug: 'burger-do-ze',
      input: publicInput(),
      generatedAt: Date.now() - 1_000,
    };
    const { result } = renderHook(() => useStoreAvailability(options));

    expect(result.current).toMatchObject({ acceptingOrders: true, state: 'OPEN' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reflete fechamento manual confirmado no servidor quando o snapshot é antigo', async () => {
    // waitFor depende de timers reais; o status manual independe do relógio.
    vi.useRealTimers();
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          input: publicInput({ storeStatus: 'CLOSED' }),
          generatedAt: Date.now(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const options = {
      storeSlug: 'burger-do-ze',
      input: publicInput(),
      generatedAt: Date.now() - AVAILABILITY_SNAPSHOT_MAX_AGE_MS - 1,
    };
    const { result } = renderHook(() => useStoreAvailability(options));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/storefront/burger-do-ze/availability',
      expect.objectContaining({ cache: 'no-store' }),
    );
    await waitFor(() => expect(result.current?.state).toBe('MANUALLY_CLOSED'));
  });

  it('fecha sozinho quando o horário de funcionamento termina', () => {
    const options = { storeSlug: 'burger-do-ze', input: publicInput(), generatedAt: Date.now() };
    const { result } = renderHook(() => useStoreAvailability(options));
    expect(result.current?.acceptingOrders).toBe(true);

    act(() => {
      vi.advanceTimersByTime(4 * 60 * 60 * 1_000 + 2_000); // passa das 23h locais
    });

    expect(result.current).toMatchObject({ acceptingOrders: false, state: 'CLOSED_BY_SCHEDULE' });
  });
});

describe('useStoreAvailability com objetos novos a cada renderização', () => {
  it('não entra em laço quando a entrada chega como objeto novo com o mesmo conteúdo', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(MONDAY_EVENING);
    const generatedAt = Date.now();
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useStoreAvailability({ storeSlug: 'burger-do-ze', input: publicInput(), generatedAt });
    });
    expect(result.current?.state).toBe('OPEN');
    expect(renders).toBeLessThan(10);
    vi.useRealTimers();
  });
});

describe('StorefrontHero sem disponibilidade conhecida', () => {
  it('mostra um estado neutro em vez de aberto ou fechado', () => {
    render(
      <StorefrontHero
        name="Burger do Zé"
        description={null}
        availability={null}
        estimatedTime="Pronto em 30 min"
        logoUrl={null}
        coverUrl={null}
        config={createDefaultCustomization()}
      />,
    );

    expect(screen.getByTestId('storefront-status-pending')).toBeInTheDocument();
    expect(screen.queryByText('Aberta agora')).not.toBeInTheDocument();
    expect(screen.queryByText('Fechada')).not.toBeInTheDocument();
    expect(screen.queryByText('Pronto em 30 min')).not.toBeInTheDocument();
  });
});
