/**
 * Em produção o Next esconde a mensagem do erro de servidor, mas preserva o
 * `digest`: é por ele que a tela de erro sabe que faltou permissão.
 */
export const ACCESS_DENIED_DIGEST = 'ACCESS_DENIED';

/** Disparado na janela quando as permissões mudam com o painel aberto. */
export const ACCESS_CHANGED_WINDOW_EVENT = 'pedidolocal:access-changed';

export function isAccessDenied(error: { digest?: string }) {
  return error.digest === ACCESS_DENIED_DIGEST;
}
