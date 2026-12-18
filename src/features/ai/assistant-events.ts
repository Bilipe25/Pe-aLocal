// Abrir o assistente de qualquer lugar do painel já com uma pergunta.

export const ASK_ASSISTANT_EVENT = 'pedidolocal:ask-assistant';

export function requestAssistantQuestion(question: string) {
  window.dispatchEvent(new CustomEvent<string>(ASK_ASSISTANT_EVENT, { detail: question }));
}
