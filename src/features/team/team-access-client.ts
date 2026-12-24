type TeamAccessResult<T> = { ok: true; data: T } | { ok: false; message: string };

/** Chamada às rotas de convite e PIN, com a mensagem pronta para mostrar quando falha. */
export async function sendTeamAccess<T>(
  url: string,
  method: 'POST' | 'PUT',
  body: Record<string, unknown>,
): Promise<TeamAccessResult<T>> {
  try {
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await response.json()) as T & { message?: string };
    return response.ok
      ? { ok: true, data }
      : { ok: false, message: data.message ?? 'Não foi possível continuar. Tente de novo.' };
  } catch {
    return { ok: false, message: 'Sem conexão. Verifique a internet e tente de novo.' };
  }
}
