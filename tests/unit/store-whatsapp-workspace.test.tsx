import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  describeWhatsappMessage,
  WHATSAPP_MESSAGE_KINDS,
  type WhatsappMessageKind,
} from '@/domain/store-whatsapp/messages';
import { StoreWhatsappInvite } from '@/features/store-whatsapp/components/store-whatsapp-invite';
import { StoreWhatsappWorkspace } from '@/features/store-whatsapp/components/store-whatsapp-workspace';

const mocks = vi.hoisted(() => ({
  params: new URLSearchParams(),
  save: vi.fn(),
  mark: vi.fn(),
  dismiss: vi.fn(),
  copy: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard/stores/loja-1/whatsapp',
  useSearchParams: () => mocks.params,
}));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock('@/lib/copy-text', () => ({ copyText: mocks.copy }));
vi.mock('@/features/store-whatsapp/actions', () => ({
  saveStoreWhatsappMessageAction: mocks.save,
  setStoreWhatsappMessageActivatedAction: mocks.mark,
  dismissStoreWhatsappInviteAction: mocks.dismiss,
}));

const store = { name: 'Burger do Zé', menuUrl: 'https://exemplo.test/ze', deliveryEnabled: true };
const view = (kind: WhatsappMessageKind) => describeWhatsappMessage(kind, null, store);

function setup(changes: Partial<Record<WhatsappMessageKind, object>> = {}) {
  return {
    storeId: 'loja-1',
    storeName: store.name,
    menuUrl: store.menuUrl,
    pageUrl: 'https://exemplo.test/dashboard/stores/loja-1/whatsapp',
    deliveryEnabled: true,
    messages: WHATSAPP_MESSAGE_KINDS.map((kind) => ({ ...view(kind), ...changes[kind] })),
  };
}
const card = (name: string) => within(screen.getByRole('article', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.params = new URLSearchParams();
  window.scrollTo = vi.fn() as never;
});

describe('WhatsApp da loja', () => {
  it('mostra o progresso e copia a mensagem inteira', async () => {
    render(<StoreWhatsappWorkspace setup={setup({ WELCOME: { activated: true } })} />);
    expect(screen.getByRole('status')).toHaveTextContent('1 de 3 ativada');
    fireEvent.click(card('Loja fechada').getAllByRole('button', { name: 'Copiar' })[0]!);
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith('Mensagem copiada'));
    expect(mocks.copy).toHaveBeenCalledWith(view('CLOSED').text);
  });

  it('sem permissão para copiar, mostra o texto já selecionado', async () => {
    mocks.copy.mockRejectedValueOnce(new Error('bloqueado'));
    render(<StoreWhatsappWorkspace setup={setup()} />);
    fireEvent.click(card('Boas-vindas').getAllByRole('button', { name: 'Copiar' })[0]!);
    const field = (await screen.findByLabelText('Mensagem para copiar')) as HTMLTextAreaElement;
    expect(field.value).toBe(view('WELCOME').text);
    expect(field.selectionEnd - field.selectionStart).toBe(field.value.length);
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it('edita com prévia ao vivo, sem deixar mexer no link, e volta ao original', async () => {
    mocks.params = new URLSearchParams('mensagem=loja-fechada&tela=editar');
    mocks.save.mockResolvedValue({ success: true, data: view('CLOSED') });
    render(<StoreWhatsappWorkspace setup={setup()} />);
    const before = screen.getByLabelText('Texto antes do link') as HTMLTextAreaElement;
    expect(before.value).not.toContain('https://');
    fireEvent.change(before, { target: { value: 'Fechamos agora <b>!' } });
    const preview = screen.getAllByRole('region', { name: 'Exemplo de conversa' }).at(-1);
    expect(preview).toHaveTextContent('Fechamos agora <b>! https://exemplo.test/ze');
    fireEvent.click(screen.getAllByRole('button', { name: 'Salvar mensagem' })[0]!);
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith('loja-1', {
        kind: 'CLOSED',
        before: 'Fechamos agora <b>!',
        after: 'Respondemos assim que abrir.',
      }),
    );
    await waitFor(() => expect(before).toBeEnabled());
    fireEvent.change(before, { target: { value: 'Outro' } });
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao texto original' }));
    expect(before.value).toBe(view('CLOSED').originalParts.before);
  });

  it('não salva acima de 500 caracteres contando o link', () => {
    mocks.params = new URLSearchParams('mensagem=loja-fechada&tela=editar');
    render(<StoreWhatsappWorkspace setup={setup()} />);
    fireEvent.change(screen.getByLabelText('Texto antes do link'), {
      target: { value: 'a'.repeat(490) },
    });
    expect(screen.getByRole('alert')).toHaveTextContent('passou do limite');
    expect(screen.getAllByRole('button', { name: 'Salvar mensagem' })[0]).toBeDisabled();
  });

  it('marca e desmarca sem dizer que o sistema confirmou', async () => {
    mocks.params = new URLSearchParams('mensagem=loja-fechada&tela=ativar');
    mocks.mark.mockResolvedValueOnce({
      success: true,
      data: { ...view('CLOSED'), activated: true },
    });
    render(<StoreWhatsappWorkspace setup={setup()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Já ativei' })[0]!);
    await waitFor(() =>
      expect(mocks.mark).toHaveBeenCalledWith('loja-1', {
        kind: 'CLOSED',
        activated: true,
        text: view('CLOSED').text,
      }),
    );
    mocks.mark.mockResolvedValueOnce({ success: true, data: view('CLOSED') });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Desmarcar ativação' }))[0]!);
    await waitFor(() =>
      expect(mocks.mark).toHaveBeenLastCalledWith('loja-1', { kind: 'CLOSED', activated: false }),
    );
    expect(document.body.textContent).not.toMatch(/confirmad|verificad/i);
  });

  it('avisa para copiar de novo e abre o QR Code sem acesso no endereço', async () => {
    render(
      <StoreWhatsappWorkspace
        setup={setup({ WELCOME: { activated: true, warning: 'COPY_AGAIN' } })}
      />,
    );
    expect(card('Boas-vindas').getByText(/Copie de novo e atualize/)).toBeInTheDocument();
    fireEvent.click(card('Loja fechada').getByRole('button', { name: 'Abrir no celular' }));
    expect(await screen.findByRole('img', { name: /QR Code/ })).toContainHTML('<svg');
  });

  it('troca o passo a passo entre Android e iPhone', () => {
    mocks.params = new URLSearchParams('mensagem=atalho-pedido&tela=ativar');
    render(<StoreWhatsappWorkspace setup={setup()} />);
    expect(screen.queryByText('Insira a mensagem')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'iPhone' }));
    expect(screen.getByText('Insira a mensagem')).toBeInTheDocument();
  });
});

describe('convite na Visão geral', () => {
  it('some ao dispensar e volta se não conseguiu gravar', async () => {
    mocks.dismiss.mockResolvedValueOnce({ success: false });
    render(<StoreWhatsappInvite storeId="loja-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Dispensar convite' }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    mocks.dismiss.mockResolvedValueOnce({ success: true });
    fireEvent.click(screen.getByRole('button', { name: 'Dispensar convite' }));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
