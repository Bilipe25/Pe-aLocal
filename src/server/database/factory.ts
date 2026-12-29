import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

import { shareQueryCompiler } from './shared-query-compiler';

export function createDatabaseClient(connectionString: string) {
  const adapter = new PrismaPg({ connectionString, maxUses: 1 });
  // `__internal` existe no Prisma, mas fica fora dos tipos gerados.
  const options = { adapter, __internal: { configOverride: shareQueryCompiler } };
  return new PrismaClient(options as { adapter: PrismaPg });
}
