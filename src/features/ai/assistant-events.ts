// Abrir o assistente de qualquer lugar do painel já com uma pergunta.

export const ASK_ASSISTANT_EVENT = 'pedidolocal:ask-assistant';

export function requestAssistantQuestion(question: string) {
  window.dispatchEvent(new CustomEvent<string>(ASK_ASSISTANT_EVENT, { detail: question }));
}

// A memória da loja mudou pelo chat (anotou ou desfez): o quadro da tela
// Assistente atualiza sem recarregar.

export const STORE_MEMORY_EVENT = 'pedidolocal:store-memory';

export type StoreMemoryChange =
  | { type: 'added'; item: { id: string; text: string; createdAt: string } }
  | { type: 'removed'; id: string };

export function notifyStoreMemoryChange(change: StoreMemoryChange) {
  window.dispatchEvent(new CustomEvent<StoreMemoryChange>(STORE_MEMORY_EVENT, { detail: change }));
}
