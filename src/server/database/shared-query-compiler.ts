import type { GetPrismaClientConfig } from '@prisma/client/runtime/client';

type CompilerRuntime = Awaited<
  ReturnType<NonNullable<GetPrismaClientConfig['compilerWasm']>['getRuntime']>
>;
type QueryCompilerConstructor = CompilerRuntime['QueryCompiler'];
type QueryCompiler = InstanceType<QueryCompilerConstructor>;

/** Mapa de parâmetros sem nenhuma entrada, no formato binário do Prisma. */
const EMPTY_PARAMETERIZATION: GetPrismaClientConfig['parameterizationSchema'] = {
  strings: [],
  graph: 'AAAA',
};

/**
 * Entrega sempre o mesmo compilador para o mesmo tipo de conexão. Ele só traduz
 * a consulta do Prisma em SQL, de forma síncrona: não guarda conexão, usuário,
 * loja nem resultado.
 */
function shareCompiler(QueryCompiler: QueryCompilerConstructor): QueryCompilerConstructor {
  const compilers = new Map<string, QueryCompiler>();

  function SharedQueryCompiler(options: ConstructorParameters<QueryCompilerConstructor>[0]) {
    const key = JSON.stringify([options.provider, options.connectionInfo]);
    const existing = compilers.get(key);
    if (existing) return existing;

    const compiler = new QueryCompiler(options);
    const run = <T>(compile: () => T): T => {
      try {
        return compile();
      } catch (error) {
        // Falha do próprio WASM, e não consulta inválida: o próximo cliente cria outro.
        if (error instanceof WebAssembly.RuntimeError) compilers.delete(key);
        throw error;
      }
    };
    const shared = {
      compile: (request: string) => run(() => compiler.compile(request)),
      compileBatch: (request: string) => run(() => compiler.compileBatch(request)),
      // Um cliente que se desconecta não pode derrubar o compilador dos outros.
      free: () => undefined,
    } as QueryCompiler;
    compilers.set(key, shared);
    return shared;
  }

  return SharedQueryCompiler as unknown as QueryCompilerConstructor;
}

let sharedConfig: GetPrismaClientConfig | undefined;

/**
 * Evita que cada PrismaClient releia o schema inteiro (centenas de ms de CPU e
 * ~29 MB no Worker, a cada chamada):
 * - o compilador de consultas passa a ser um só por servidor;
 * - o mapa de parâmetros fica vazio. Ele só serve para reaproveitar planos
 *   dentro de um mesmo cliente, e aqui o cliente dura uma chamada. Sem ele, o
 *   Prisma compila a consulta com os valores que recebeu.
 *
 * Cliente e conexão continuam separados por chamada. `configOverride` é interno
 * do Prisma: ao atualizar a versão, rode `shared-query-compiler.test.ts`.
 */
export function shareQueryCompiler(config: GetPrismaClientConfig): GetPrismaClientConfig {
  // O Prisma guarda o que devolvemos e o entrega de volta ao próximo cliente.
  if (sharedConfig) return sharedConfig;

  const { compilerWasm } = config;
  if (!compilerWasm) return config;

  sharedConfig = {
    ...config,
    parameterizationSchema: EMPTY_PARAMETERIZATION,
    compilerWasm: {
      ...compilerWasm,
      getRuntime: async () => {
        const runtime = await compilerWasm.getRuntime();
        return { ...runtime, QueryCompiler: shareCompiler(runtime.QueryCompiler) };
      },
    },
  };
  return sharedConfig;
}
