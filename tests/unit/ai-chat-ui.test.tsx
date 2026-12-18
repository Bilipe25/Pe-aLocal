import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AiStoreChat } from '@/features/ai/components/ai-store-chat';
import { askAssistantStream } from '@/features/ai/ask-stream';
vi.mock('@/features/ai/ask-stream', () => ({
  askAssistantStream: vi.fn(),
  AskStreamError: class extends Error {},
}));
vi.mock('@/features/ai/components/ai-action-card', () => ({ AiActionCard: () => null }));
vi.mock('@/features/ai/components/ai-answer-feedback', () => ({ AiAnswerFeedback: () => null }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
describe('Assistente no painel e na página', () => {
  it.each(['panel', 'page'] as const)(
    'isola a conversa e identifica loja em %s',
    async (variant) => {
      vi.mocked(askAssistantStream).mockResolvedValueOnce({
        text: 'Recebemos 2 pedidos.',
        quota: { limit: 10, used: 1, remaining: 9 },
        actions: [],
        cached: false,
      });
      const chat = <AiStoreChat storeId="lojaA" initialRemaining={10} variant={variant} />;
      const view = render(chat);
      fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Quantos pedidos?' } });
      fireEvent.click(screen.getByLabelText('Enviar pergunta'));
      await screen.findByText('Recebemos 2 pedidos.');
      expect(vi.mocked(askAssistantStream).mock.calls[0][0].storeId).toBe('lojaA');
      view.unmount();
      render(chat);
      expect(screen.queryByText('Recebemos 2 pedidos.')).toBeNull();
    },
  );
  it('devolve a pergunta em erro de rede', async () => {
    vi.mocked(askAssistantStream).mockRejectedValueOnce(new Error('offline'));
    render(<AiStoreChat storeId="lojaB" initialRemaining={10} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'E hoje?' } });
    fireEvent.click(screen.getByLabelText('Enviar pergunta'));
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('E hoje?'));
  });
});
