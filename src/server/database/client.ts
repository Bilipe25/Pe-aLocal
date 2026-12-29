import { cache } from 'react';
import { AsyncLocalStorage } from 'node:async_hooks';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { createDatabaseClient } from './factory';

interface HyperdriveBindingLike {
  connectionString?: string;
}

function readHyperdriveBinding(env: CloudflareEnv, binding: 'HYPERDRIVE' | 'HYPERDRIVE_FRESH') {
  const value = Reflect.get(env, binding) as HyperdriveBindingLike | undefined;
  return value?.connectionString;
}

function getConnectionString(preferFresh: boolean): string {
  try {
    const { env } = getCloudflareContext();
    const freshConnectionString = preferFresh
      ? readHyperdriveBinding(env, 'HYPERDRIVE_FRESH')
      : undefined;
    if (freshConnectionString) return freshConnectionString;

    const cachedConnectionString = readHyperdriveBinding(env, 'HYPERDRIVE');
    if (cachedConnectionString) return cachedConnectionString;
  } catch {
    // `next dev`, Prisma CLI e testes Node não possuem contexto Workers.
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      'Binding HYPERDRIVE indisponível e DATABASE_URL não definida para o runtime local.',
    );
  }

  return connectionString;
}

export type DatabaseClient = ReturnType<typeof createDatabaseClient>;
type DatabaseKind = 'fresh' | 'cached';

function createRequestClient(kind: DatabaseKind) {
  return createDatabaseClient(getConnectionString(kind === 'fresh'));
}

/**
 * Clientes de cada chamada ao Worker. O OpenNext cria um contexto novo por
 * chamada, então ele serve de chave: nada é reaproveitado entre chamadas, e os
 * clientes somem da memória junto com o contexto. O cliente não guarda usuário
 * nem loja; o isolamento continua nos filtros de cada consulta.
 * No `next dev` o contexto é um só, e o cliente também.
 */
const databasesByCall = new WeakMap<object, Partial<Record<DatabaseKind, DatabaseClient>>>();

function getCallContext(): object | undefined {
  try {
    return getCloudflareContext();
  } catch {
    // Build, `next start` e testes Node não possuem contexto Workers.
    return undefined;
  }
}

/** Fora do Workers: vale por renderização. O cache do React não age em rotas nem Server Actions. */
const renderDatabase = cache(createRequestClient);
const databaseScope = new AsyncLocalStorage<DatabaseClient>();

function getRequestDatabase(kind: DatabaseKind): DatabaseClient {
  const context = getCallContext();
  if (!context) return renderDatabase(kind);

  let databases = databasesByCall.get(context);
  if (!databases) {
    databases = {};
    databasesByCall.set(context, databases);
  }
  return (databases[kind] ??= createRequestClient(kind));
}

/**
 * Retorna o Prisma Client da chamada atual: um só por chamada ao Worker, em
 * telas, rotas e Server Actions. Cada cliente ocupa dezenas de MB, e o Worker
 * tem 128 MB; por isso não se cria um a cada consulta.
 */
export function getDb(): DatabaseClient {
  return databaseScope.getStore() ?? getRequestDatabase('fresh');
}

/**
 * Cliente opt-in para leituras públicas que toleram o TTL do Hyperdrive.
 * Mutações, auth, permissões e read-after-write devem continuar em `getDb()`.
 */
export function getCachedDb(): DatabaseClient {
  return databaseScope.getStore() ?? getRequestDatabase('cached');
}

/** Reutiliza o cliente explicitamente gerenciado por Workers fora do ciclo React. */
export function withDatabaseClient<T>(client: DatabaseClient, operation: () => T): T {
  return databaseScope.run(client, operation);
}
