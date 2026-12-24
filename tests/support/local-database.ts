/** Só aceita um banco nesta máquina: um teste nunca pode gravar no staging ou na produção. */
export function resolveTestDatabaseUrl(value: string | undefined): string | null {
  if (!value) return null;
  const { hostname } = new URL(value);
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
    throw new Error('O banco de teste precisa ser local.');
  }
  return value;
}
