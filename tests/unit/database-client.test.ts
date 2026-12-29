import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCloudflareContext: vi.fn(),
  createDatabaseClient: vi.fn((connectionString: string) => ({ connectionString })),
}));

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: mocks.getCloudflareContext }));
vi.mock('@/server/database/factory', () => ({ createDatabaseClient: mocks.createDatabaseClient }));

import { getCachedDb, getDb, withDatabaseClient } from '@/server/database/client';

function callContext() {
  return {
    env: {
      HYPERDRIVE: { connectionString: 'cached' },
      HYPERDRIVE_FRESH: { connectionString: 'fresh' },
    },
  };
}

describe('cliente de banco por chamada', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    mocks.createDatabaseClient.mockClear();
    mocks.getCloudflareContext.mockReset();
  });

  it('usa um só cliente em toda a chamada, mesmo depois de esperas e em paralelo', async () => {
    mocks.getCloudflareContext.mockReturnValue(callContext());

    const first = getDb();
    await Promise.resolve();
    const others = await Promise.all([1, 2, 3].map(async () => getDb()));

    expect(others.every((client) => client === first)).toBe(true);
    expect(mocks.createDatabaseClient).toHaveBeenCalledTimes(1);
  });

  it('nunca reaproveita o cliente entre chamadas, nem quando elas se misturam', () => {
    const [callA, callB] = [callContext(), callContext()];
    mocks.getCloudflareContext.mockReturnValue(callA);
    const clientA = getDb();
    mocks.getCloudflareContext.mockReturnValue(callB);
    const clientB = getDb();
    mocks.getCloudflareContext.mockReturnValue(callA);

    expect(clientB).not.toBe(clientA);
    expect(getDb()).toBe(clientA);
    expect(mocks.createDatabaseClient).toHaveBeenCalledTimes(2);
  });

  it('mantém separadas a leitura fresca e a que aceita cache', () => {
    mocks.getCloudflareContext.mockReturnValue(callContext());

    expect(getDb()).toEqual({ connectionString: 'fresh' });
    expect(getCachedDb()).toEqual({ connectionString: 'cached' });
    expect(getDb()).not.toBe(getCachedDb());
    expect(mocks.createDatabaseClient).toHaveBeenCalledTimes(2);
  });

  it('respeita o cliente entregue pelo worker de eventos', () => {
    mocks.getCloudflareContext.mockReturnValue(callContext());
    const client = { connectionString: 'worker' } as unknown as ReturnType<typeof getDb>;

    withDatabaseClient(client, () => {
      expect(getDb()).toBe(client);
      expect(getCachedDb()).toBe(client);
    });
    expect(mocks.createDatabaseClient).not.toHaveBeenCalled();
  });

  it('usa DATABASE_URL quando não há contexto do Worker', () => {
    mocks.getCloudflareContext.mockImplementation(() => {
      throw new Error('sem contexto');
    });
    vi.stubEnv('DATABASE_URL', 'local');

    expect(getDb()).toEqual({ connectionString: 'local' });
  });
});
