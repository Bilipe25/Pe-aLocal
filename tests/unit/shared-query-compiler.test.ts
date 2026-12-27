import { PrismaClient } from '@prisma/client';
import type { GetPrismaClientConfig } from '@prisma/client/runtime/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Query = { sql: string; args: unknown[] };
type Override = (config: GetPrismaClientConfig) => GetPrismaClientConfig;

/** Adaptador sem banco: anota o SQL e responde sem linhas. */
function recordingAdapter(queries: Query[]) {
  return {
    provider: 'postgres',
    adapterName: 'teste',
    connect: async () => ({
      provider: 'postgres',
      adapterName: 'teste',
      getConnectionInfo: () => ({
        schemaName: 'public',
        maxBindValues: 65535,
        supportsRelationJoins: true,
      }),
      queryRaw: async ({ sql, args }: Query) => {
        queries.push({ sql, args });
        return { columnNames: ['id'], columnTypes: [7], rows: [] };
      },
      dispose: async () => undefined,
    }),
  };
}

function createClient(queries: Query[], configOverride: Override) {
  const options = { adapter: recordingAdapter(queries), __internal: { configOverride } };
  return new PrismaClient(options as never);
}

function fakeConfig(QueryCompiler: unknown) {
  return {
    inlineSchema: 'schema',
    parameterizationSchema: { strings: ['a'], graph: 'original' },
    compilerWasm: {
      importName: './compiler.js',
      getQueryCompilerWasmModule: async () => ({}),
      getRuntime: async () => ({ __wbg_set_wasm: () => undefined, QueryCompiler }),
    },
  } as unknown as GetPrismaClientConfig;
}

const options = (schemaName = 'public') =>
  ({ datamodel: 'schema', provider: 'postgres', connectionInfo: { schemaName } }) as never;

describe('compilador de consultas compartilhado', () => {
  let shareQueryCompiler: Override;

  beforeEach(async () => {
    vi.resetModules();
    ({ shareQueryCompiler } = await import('@/server/database/shared-query-compiler'));
  });

  async function sharedConstructor(QueryCompiler: unknown) {
    const config = shareQueryCompiler(fakeConfig(QueryCompiler));
    return (await config.compilerWasm!.getRuntime()).QueryCompiler;
  }

  it('lê o schema uma vez e separa conexões de tipos diferentes', async () => {
    const created = vi.fn();
    const Shared = await sharedConstructor(
      class {
        constructor() {
          created();
        }
      },
    );

    const first = new Shared(options());
    expect(new Shared(options())).toBe(first);
    expect(created).toHaveBeenCalledTimes(1);
    expect(new Shared(options('outro'))).not.toBe(first);
    expect(created).toHaveBeenCalledTimes(2);
  });

  it('continua funcionando depois que um cliente se desconecta', async () => {
    const free = vi.fn();
    const Shared = await sharedConstructor(
      class {
        free = free;
        compile = (request: string) => `plano ${request}`;
      },
    );

    new Shared(options()).free();

    expect(free).not.toHaveBeenCalled();
    expect(new Shared(options()).compile('a')).toBe('plano a');
  });

  it('descarta o compilador quando o WASM falha, mas não quando a consulta é inválida', async () => {
    let failure: Error = new Error('consulta inválida');
    const Shared = await sharedConstructor(
      class {
        compile = () => {
          throw failure;
        };
      },
    );

    const first = new Shared(options());
    expect(() => first.compile('a')).toThrow('consulta inválida');
    expect(new Shared(options())).toBe(first);

    failure = new WebAssembly.RuntimeError('unreachable');
    expect(() => first.compile('a')).toThrow(WebAssembly.RuntimeError);
    expect(new Shared(options())).not.toBe(first);
  });

  it('devolve a mesma configuração ao Prisma e não a embrulha de novo', () => {
    const config = shareQueryCompiler(fakeConfig(class {}));

    expect(shareQueryCompiler(config)).toBe(config);
  });

  it('não muda nada se o Prisma deixar de expor o compilador', () => {
    const config = { inlineSchema: 'schema' } as GetPrismaClientConfig;

    expect(shareQueryCompiler(config)).toBe(config);
  });

  // Se este teste falhar ao atualizar o Prisma, o ajuste interno deixou de valer.
  it('é usado de verdade pelo Prisma instalado, com um só compilador entre clientes', async () => {
    const compilerCreated = vi.fn();
    let received: GetPrismaClientConfig | undefined;
    const override: Override = (config) => {
      if (!received) {
        const getRuntime = config.compilerWasm!.getRuntime;
        received = {
          ...config,
          compilerWasm: {
            ...config.compilerWasm!,
            getRuntime: async () => {
              const runtime = await getRuntime();
              const Original = runtime.QueryCompiler;
              return {
                ...runtime,
                QueryCompiler: function (args: ConstructorParameters<typeof Original>[0]) {
                  compilerCreated();
                  return new Original(args);
                } as unknown as typeof Original,
              };
            },
          },
        };
      }
      return shareQueryCompiler(received);
    };

    const queries: Query[] = [];
    const clients = [createClient(queries, override), createClient(queries, override)];
    await Promise.all(
      clients.map((client, index) => client.store.findFirst({ where: { slug: `loja-${index}` } })),
    );
    await clients[0].$disconnect();
    await clients[1].store.findFirst({ where: { slug: 'loja-2' } });

    expect(compilerCreated).toHaveBeenCalledTimes(1);
    expect(queries.map(({ args }) => args[0]).sort()).toEqual(['loja-0', 'loja-1', 'loja-2']);
    expect(queries[0].sql).toContain('"public"."stores"');
  });
});
